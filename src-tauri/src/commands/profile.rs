//! Perfil do usuário, onboarding, metas (progresso medido a partir das partidas) e conquistas internas.

use rusqlite::params;
use serde::Deserialize;
use serde_json::{json, Value};

use super::matches::{stats, MatchFilter};
use super::{activity, S};
use crate::db::{settings, Database};
use crate::error::{AppError, AppResult};

#[tauri::command(async)]
pub fn profile_get(state: S<'_>) -> AppResult<Value> {
    let mut p = state.db.query_one_json("SELECT * FROM user_profile WHERE id = 1", [])?.unwrap_or_default();
    p["faceitNickname"] = json!(settings::get_str(&state.db, "faceit.nickname")?);
    Ok(p)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileUpdate {
    nickname: Option<String>,
    steam_id64: Option<String>,
    faceit_nickname: Option<String>,
}

pub fn valid_steam_id64(s: &str) -> bool {
    s.len() == 17 && s.starts_with("7656119") && s.chars().all(|c| c.is_ascii_digit())
}

#[tauri::command(async)]
pub fn profile_update(state: S<'_>, p: ProfileUpdate) -> AppResult<()> {
    let steam = p.steam_id64.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if let Some(s) = steam {
        if !valid_steam_id64(s) {
            return Err(AppError::Invalid("SteamID64 inválida: são 17 dígitos começando com 7656119.".into()));
        }
    }
    let faceit = p.faceit_nickname.as_deref().map(str::trim).unwrap_or_default();
    if faceit.len() > 32 || faceit.chars().any(|c| c.is_whitespace() || c == '/' || c == '?') {
        return Err(AppError::Invalid("nickname FACEIT inválido".into()));
    }
    let nick = p.nickname.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if nick.is_some_and(|n| n.len() > 40) {
        return Err(AppError::Invalid("apelido longo demais".into()));
    }
    state.db.with(|c| {
        c.execute(
            "UPDATE user_profile SET nickname = coalesce(?1, nickname), steam_id64 = ?2, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 1",
            params![nick, steam],
        )?;
        Ok(())
    })?;
    settings::set(&state.db, "faceit.nickname", &json!(faceit))
}

#[tauri::command(async)]
pub fn onboarding_complete(state: S<'_>) -> AppResult<()> {
    state.db.with(|c| {
        c.execute("UPDATE user_profile SET onboarded_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 1", [])?;
        Ok(())
    })?;
    activity(&state.db, "onboarding_completed", json!({}));
    Ok(())
}

// ───────────────────────────── Metas ─────────────────────────────

fn metric_value(db: &Database, metric: &str, from: &str, to: Option<&str>) -> AppResult<Option<f64>> {
    let f: MatchFilter = serde_json::from_value(json!({ "from": from, "to": to }))?;
    let s = stats(db, &f)?;
    let sum = &s["summary"];
    Ok(match metric {
        "kd" => sum["kd"].as_f64(),
        "adr" => sum["adr"].as_f64(),
        "hs_pct" => sum["hsPct"].as_f64(),
        "win_rate" => sum["winRate"].as_f64(),
        "matches_played" => sum["matches"].as_f64(),
        _ => None,
    })
}

/// Recalcula progresso e status das metas ativas.
pub fn evaluate_goals(db: &Database) -> AppResult<Vec<Value>> {
    let goals = db.query_json("SELECT * FROM goals WHERE status <> 'archived' ORDER BY status = 'active' DESC, created_at DESC", [])?;
    let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let mut out = Vec::new();
    for mut g in goals {
        let id = g["id"].as_i64().unwrap_or_default();
        let metric = g["metric"].as_str().unwrap_or_default().to_string();
        let target = g["target"].as_f64().unwrap_or_default();
        let from = g["startsOn"].as_str().unwrap_or_default().to_string();
        let to = g["endsOn"].as_str().map(|d| format!("{d}T23:59:59Z"));
        let current = metric_value(db, &metric, &from, to.as_deref())?;
        if g["status"] == "active" && metric != "custom" {
            let new_status = match current {
                Some(v) if v >= target => Some("achieved"),
                _ if g["endsOn"].as_str().is_some_and(|e| e < today.as_str()) => Some("failed"),
                _ => None,
            };
            if let Some(st) = new_status {
                db.with(|c| {
                    c.execute("UPDATE goals SET status = ?1 WHERE id = ?2", params![st, id])?;
                    Ok(())
                })?;
                g["status"] = json!(st);
                if st == "achieved" {
                    let _ = crate::datasync::runner::notify(db, "success", "Meta concluída", &format!("Você atingiu: {}", g["title"].as_str().unwrap_or_default()), Some("/profile"));
                }
            }
        }
        g["current"] = json!(current);
        g["progressPct"] = json!(current.map(|v| if target > 0.0 { (v / target * 100.0).min(100.0).round() } else { 0.0 }));
        out.push(g);
    }
    Ok(out)
}

#[tauri::command(async)]
pub fn goals_list(state: S<'_>) -> AppResult<Vec<Value>> {
    evaluate_goals(&state.db)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalInput {
    metric: String,
    title: String,
    target: f64,
    starts_on: String,
    ends_on: Option<String>,
}

#[tauri::command(async)]
pub fn goal_create(state: S<'_>, g: GoalInput) -> AppResult<i64> {
    if !["kd", "adr", "hs_pct", "win_rate", "matches_played", "custom"].contains(&g.metric.as_str()) {
        return Err(AppError::Invalid("métrica inválida".into()));
    }
    let title = g.title.trim();
    if title.is_empty() || title.len() > 80 || !(g.target > 0.0 && g.target < 100_000.0) {
        return Err(AppError::Invalid("preencha título e alvo válidos".into()));
    }
    for d in std::iter::once(&g.starts_on).chain(g.ends_on.iter()) {
        if chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_err() {
            return Err(AppError::Invalid("data inválida (AAAA-MM-DD)".into()));
        }
    }
    let baseline = metric_value(&state.db, &g.metric, "0000", None)?;
    let id = state.db.with(|c| {
        c.execute(
            "INSERT INTO goals (metric, title, target, baseline, starts_on, ends_on) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![g.metric, title, g.target, baseline, g.starts_on, g.ends_on],
        )?;
        Ok(c.last_insert_rowid())
    })?;
    activity(&state.db, "goal_created", json!({ "id": id, "title": title }));
    Ok(id)
}

#[tauri::command(async)]
pub fn goal_set_status(state: S<'_>, id: i64, status: String) -> AppResult<()> {
    if !["active", "achieved", "failed", "archived"].contains(&status.as_str()) {
        return Err(AppError::Invalid("status inválido".into()));
    }
    state.db.with(|c| {
        c.execute("UPDATE goals SET status = ?1 WHERE id = ?2", params![status, id])?;
        Ok(())
    })
}

#[tauri::command(async)]
pub fn goal_delete(state: S<'_>, id: i64) -> AppResult<()> {
    state.db.with(|c| {
        c.execute("DELETE FROM goals WHERE id = ?1", [id])?;
        Ok(())
    })
}

// ───────────────────────────── Conquistas ─────────────────────────────

/// (chave, título, descrição, SQL que devolve 1 quando desbloqueada)
const ACHIEVEMENTS: &[(&str, &str, &str, &str)] = &[
    ("first_match", "Primeira partida", "Registre sua primeira partida (GSI, FACEIT ou manual).", "SELECT count(*) >= 1 FROM matches WHERE reliability <> 'demo'"),
    ("ten_matches", "Dez partidas", "Tenha 10 partidas registradas.", "SELECT count(*) >= 10 FROM matches WHERE reliability <> 'demo'"),
    ("fifty_matches", "Veterano", "Tenha 50 partidas registradas.", "SELECT count(*) >= 50 FROM matches WHERE reliability <> 'demo'"),
    ("gsi_ready", "Conectado ao jogo", "Instale a integração GSI para registrar partidas automaticamente.", "SELECT count(*) >= 1 FROM applied_changes WHERE kind = 'cs2_gsi' AND reverted_at IS NULL"),
    ("first_cfg", "Config aplicada", "Aplique uma configuração ao CS2 pelo app.", "SELECT count(*) >= 1 FROM applied_changes WHERE kind = 'cs2_cfg'"),
    ("crosshair_artist", "Mira própria", "Crie e salve uma mira.", "SELECT count(*) >= 1 FROM crosshairs WHERE origin = 'user'"),
    ("strategist", "Estrategista", "Crie uma estratégia própria.", "SELECT count(*) >= 1 FROM strategies WHERE origin = 'user'"),
    ("scout", "Olheiro", "Favorite 5 jogadores profissionais.", "SELECT count(*) >= 5 FROM favorites WHERE entity_type = 'pro_player'"),
    ("synced", "Sempre atualizado", "Conclua uma sincronização de dados com sucesso.", "SELECT count(*) >= 1 FROM sync_runs WHERE status = 'ok'"),
    ("measured", "Medido, não prometido", "Importe uma medição real de FPS.", "SELECT count(*) >= 1 FROM benchmarks"),
    ("goal_getter", "Meta batida", "Conclua uma meta.", "SELECT count(*) >= 1 FROM goals WHERE status = 'achieved'"),
    ("positive_kd", "Saldo positivo", "K/D acima de 1,0 nas últimas 10 partidas (mínimo de 10).",
     "SELECT count(*) = 10 AND sum(kills) > sum(deaths) FROM (SELECT kills, deaths FROM matches WHERE reliability <> 'demo' AND kills IS NOT NULL ORDER BY played_at DESC LIMIT 10)"),
];

pub fn evaluate_achievements(db: &Database) -> AppResult<Vec<Value>> {
    let mut out = Vec::new();
    for (key, title, desc, sql) in ACHIEVEMENTS {
        let ok: bool = db.with(|c| Ok(c.query_row(sql, [], |r| r.get::<_, Option<bool>>(0))?.unwrap_or(false)))?;
        let unlocked: Option<String> = db.with(|c| {
            if ok {
                let n = c.execute(
                    "INSERT OR IGNORE INTO achievements (key, unlocked_at) VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
                    [key],
                )?;
                if n > 0 {
                    c.execute(
                        "INSERT INTO notifications (level, category, title, body) VALUES ('success', 'achievement', ?1, ?2)",
                        (format!("Conquista: {title}"), *desc),
                    )?;
                }
            }
            Ok(c.query_row("SELECT unlocked_at FROM achievements WHERE key = ?1", [key], |r| r.get(0)).ok())
        })?;
        out.push(json!({ "key": key, "title": title, "description": desc, "unlockedAt": unlocked }));
    }
    Ok(out)
}

#[tauri::command(async)]
pub fn achievements_list(state: S<'_>) -> AppResult<Vec<Value>> {
    evaluate_achievements(&state.db)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn achievements_unlock_once_and_ignore_demo() {
        let db = Database::open_in_memory().unwrap();
        crate::commands::pro::load_demo(&db).unwrap();
        let a = evaluate_achievements(&db).unwrap();
        assert!(a.iter().all(|x| x["unlockedAt"].is_null()), "dados demo não desbloqueiam conquistas");
        db.with(|c| {
            c.execute("INSERT INTO matches (map_name, played_at, kills, deaths, reliability) VALUES ('de_mirage', '2026-12-01T00:00:00Z', 10, 5, 'user')", [])?;
            Ok(())
        })
        .unwrap();
        let a = evaluate_achievements(&db).unwrap();
        assert!(a.iter().any(|x| x["key"] == "first_match" && x["unlockedAt"].is_string()));
        evaluate_achievements(&db).unwrap();
        let notes: i64 = db.with(|c| Ok(c.query_row("SELECT count(*) FROM notifications WHERE category = 'achievement'", [], |r| r.get(0))?)).unwrap();
        assert_eq!(notes, 1);
    }

    #[test]
    fn goals_progress_and_completion() {
        let db = Database::open_in_memory().unwrap();
        db.with(|c| {
            c.execute_batch(
                "INSERT INTO matches (map_name, played_at, kills, deaths, result, reliability) VALUES
                   ('de_mirage', '2026-11-01T00:00:00Z', 30, 10, 'win', 'user'),
                   ('de_mirage', '2026-12-02T00:00:00Z', 12, 12, 'loss', 'user');
                 INSERT INTO goals (metric, title, target, starts_on) VALUES ('kd', 'K/D 1.5 em dezembro', 1.5, '2026-12-01'),
                                                                          ('matches_played', '1 partida', 1, '2026-12-01');",
            )?;
            Ok(())
        })
        .unwrap();
        let g = evaluate_goals(&db).unwrap();
        let kd = g.iter().find(|x| x["metric"] == "kd").unwrap();
        assert_eq!(kd["current"], 1.0); // só a partida de dezembro conta
        assert_eq!(kd["status"], "active");
        let m = g.iter().find(|x| x["metric"] == "matches_played").unwrap();
        assert_eq!(m["status"], "achieved");
        assert!(valid_steam_id64("76561198000000000") && !valid_steam_id64("12345"));
    }
}
