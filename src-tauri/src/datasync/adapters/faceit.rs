//! FACEIT Data API v4 (oficial): histórico e estatísticas das suas partidas de CS2.
//! Requer chave de aplicação do próprio usuário (developers.faceit.com) e o nickname FACEIT.

use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION};
use rusqlite::{params, OptionalExtension};
use serde_json::Value;

use super::super::{BoxFuture, SourceAdapter, SyncContext, SyncReport};
use crate::db::{settings, Database};
use crate::error::{AppError, AppResult};
use crate::secrets;
use crate::util::now_iso;

const API: &str = "https://open.faceit.com/data/v4";

pub struct Faceit;

fn auth() -> AppResult<HeaderMap> {
    let key = secrets::get("faceit_api_key")?.ok_or_else(|| AppError::Invalid("chave FACEIT ausente".into()))?;
    let mut h = HeaderMap::new();
    h.insert(AUTHORIZATION, HeaderValue::from_str(&format!("Bearer {key}")).map_err(|_| AppError::Invalid("chave FACEIT inválida".into()))?);
    Ok(h)
}

fn num(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
}

/// Extrai a linha do jogador nas estatísticas de uma partida FACEIT.
pub fn player_line(stats: &Value, player_id: &str) -> Option<(String, i64, Value)> {
    let round = stats["rounds"].get(0)?;
    let map = round["round_stats"]["Map"].as_str().unwrap_or("").to_string();
    let rounds = num(&round["round_stats"]["Rounds"]).map(|r| r as i64).unwrap_or(0);
    for team in round["teams"].as_array()? {
        for p in team["players"].as_array()? {
            if p["player_id"].as_str() == Some(player_id) {
                return Some((map, rounds, p["player_stats"].clone()));
            }
        }
    }
    None
}

impl SourceAdapter for Faceit {
    fn id(&self) -> &'static str {
        "faceit"
    }

    fn ready(&self, db: &Database) -> Result<(), String> {
        if !secrets::is_set("faceit_api_key") {
            return Err("Informe sua chave da FACEIT Data API na Central Data Sync.".into());
        }
        if settings::get_str(db, "faceit.nickname").ok().flatten().is_none() {
            return Err("Informe seu nickname FACEIT no Perfil.".into());
        }
        Ok(())
    }

    fn sync<'a>(&'a self, ctx: &'a SyncContext) -> BoxFuture<'a, AppResult<SyncReport>> {
        Box::pin(async move {
            let h = auth()?;
            let nick = settings::get_str(&ctx.db, "faceit.nickname")?.unwrap_or_default();
            let player = ctx.http.get_json(&format!("{API}/players?nickname={}&game=cs2", urlenc(&nick)), h.clone()).await?;
            let pid = player["player_id"].as_str().ok_or_else(|| AppError::External("jogador FACEIT não encontrado".into()))?.to_string();
            ctx.db.with(|c| {
                c.execute("UPDATE user_profile SET faceit_id = ?1 WHERE id = 1", [&pid])?;
                Ok(())
            })?;
            let hist = ctx.http.get_json(&format!("{API}/players/{pid}/history?game=cs2&limit=30"), h.clone()).await?;
            let mut rep = SyncReport::default();
            for item in hist["items"].as_array().into_iter().flatten() {
                let Some(mid) = item["match_id"].as_str() else { continue };
                rep.items_checked += 1;
                let exists: Option<i64> = ctx.db.with(|c| {
                    Ok(c.query_row("SELECT id FROM matches WHERE source_id = 'faceit' AND source_ref = ?1", [mid], |r| r.get(0)).optional()?)
                })?;
                if exists.is_some() {
                    rep.items_unchanged += 1;
                    continue;
                }
                if item["status"].as_str().is_some_and(|s| s != "finished") {
                    continue;
                }
                let stats = ctx.http.get_json(&format!("{API}/matches/{mid}/stats"), h.clone()).await?;
                let Some((map, rounds, ps)) = player_line(&stats, &pid) else { continue };
                let kills = num(&ps["Kills"]).map(|x| x as i64);
                let adr = num(&ps["ADR"]);
                let result = match ps["Result"].as_str() {
                    Some("1") => Some("win"),
                    Some("0") => Some("loss"),
                    _ => None,
                };
                let played = item["started_at"].as_i64().and_then(|t| chrono::DateTime::from_timestamp(t, 0)).map(|d| d.to_rfc3339()).unwrap_or_else(now_iso);
                let score = stats["rounds"][0]["round_stats"]["Score"].as_str().unwrap_or("");
                let (a, b) = score.split_once('/').map(|(a, b)| (a.trim().parse::<i64>().ok(), b.trim().parse::<i64>().ok())).unwrap_or((None, None));
                let (own, enemy) = match (result, a, b) {
                    (Some("win"), Some(a), Some(b)) => (Some(a.max(b)), Some(a.min(b))),
                    (Some("loss"), Some(a), Some(b)) => (Some(a.min(b)), Some(a.max(b))),
                    _ => (a, b),
                };
                let now = now_iso();
                ctx.db.with(|c| {
                    c.execute(
                        "INSERT INTO matches (source_id, source_ref, source_url, fetched_at, verified_at, reliability, map_name, game_mode, played_at,
                           result, score_own, score_enemy, kills, deaths, assists, damage, rounds, headshot_kills, mvps, raw)
                         VALUES ('faceit', ?1, ?2, ?3, ?3, 'verified', ?4, 'faceit', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
                         ON CONFLICT(source_id, source_ref) DO NOTHING",
                        params![
                            mid,
                            format!("https://www.faceit.com/pt/cs2/room/{mid}"),
                            now,
                            map,
                            played,
                            result,
                            own,
                            enemy,
                            kills,
                            num(&ps["Deaths"]).map(|x| x as i64),
                            num(&ps["Assists"]).map(|x| x as i64),
                            adr.map(|a| (a * rounds as f64).round() as i64),
                            rounds,
                            num(&ps["Headshots"]).map(|x| x as i64),
                            num(&ps["MVPs"]).map(|x| x as i64),
                            ps.to_string()
                        ],
                    )?;
                    Ok(())
                })?;
                rep.items_created += 1;
            }
            Ok(rep)
        })
    }
}

fn urlenc(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn extracts_player_stats() {
        let stats = json!({"rounds":[{"round_stats":{"Map":"de_inferno","Rounds":"24","Score":"13 / 11"},
            "teams":[{"players":[{"player_id":"x","player_stats":{"Kills":"10"}}]},
                     {"players":[{"player_id":"me","player_stats":{"Kills":"21","ADR":"88.5"}}]}]}]});
        let (map, rounds, ps) = player_line(&stats, "me").unwrap();
        assert_eq!((map.as_str(), rounds), ("de_inferno", 24));
        assert_eq!(num(&ps["Kills"]), Some(21.0));
        assert_eq!(num(&ps["ADR"]), Some(88.5));
        assert!(player_line(&stats, "nobody").is_none());
    }

    #[test]
    fn encodes_nickname() {
        assert_eq!(urlenc("a b/ç"), "a%20b%2F%C3%A7");
    }
}
