//! Valve Regional Standings: ranking oficial publicado pela Valve no GitHub
//! (github.com/ValveSoftware/counter-strike_regional_standings, pasta live/<ano>/standings_global_<data>.md).

use chrono::Datelike;
use reqwest::header::HeaderMap;
use rusqlite::{params, OptionalExtension};

use super::super::store::{self, Upsert};
use super::super::{BoxFuture, SourceAdapter, SyncContext, SyncReport};
use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::util::now_iso;

const REPO: &str = "ValveSoftware/counter-strike_regional_standings";
/// Jogadores importados apenas das equipes até esta posição (o ranking completo tem centenas de equipes).
const PLAYER_TEAMS_LIMIT: i64 = 100;

pub struct ValveVrs;

#[derive(Debug, PartialEq)]
pub struct Row {
    pub standing: i64,
    pub points: i64,
    pub team: String,
    pub team_ref: String,
    pub roster: Vec<String>,
}

/// Lê a tabela Markdown do arquivo de standings.
pub fn parse_standings(md: &str) -> Vec<Row> {
    md.lines()
        .filter_map(|line| {
            let cols: Vec<&str> = line.split('|').map(str::trim).collect();
            // | Standing | Points | Team Name | Roster | [details](...) |
            if cols.len() < 6 {
                return None;
            }
            let standing: i64 = cols[1].parse().ok()?;
            let points: i64 = cols[2].parse().ok()?;
            let team = cols[3].to_string();
            if team.is_empty() {
                return None;
            }
            let team_ref = cols[5]
                .split("--")
                .nth(1)
                .map(str::to_owned)
                .unwrap_or_else(|| team.to_lowercase().replace(' ', "_"));
            let roster = cols[4].split(',').map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned).collect();
            Some(Row { standing, points, team, team_ref, roster })
        })
        .collect()
}

fn latest_file(names: &[String]) -> Option<(String, String)> {
    names
        .iter()
        .filter_map(|n| {
            let d = n.strip_prefix("standings_global_")?.strip_suffix(".md")?;
            Some((d.replace('_', "-"), n.clone()))
        })
        .max()
}

impl SourceAdapter for ValveVrs {
    fn id(&self) -> &'static str {
        "valve_vrs"
    }

    fn ready(&self, _db: &Database) -> Result<(), String> {
        Ok(())
    }

    fn sync<'a>(&'a self, ctx: &'a SyncContext) -> BoxFuture<'a, AppResult<SyncReport>> {
        Box::pin(async move {
            let year = chrono::Utc::now().year();
            let mut found = None;
            for y in [year, year - 1] {
                let url = format!("https://api.github.com/repos/{REPO}/contents/live/{y}");
                let Ok(f) = ctx.http.get_cached(&ctx.db, &url, super::github::headers()).await else { continue };
                let list: serde_json::Value = serde_json::from_slice(&f.body)?;
                let names: Vec<String> = list.as_array().into_iter().flatten().filter_map(|x| x["name"].as_str().map(str::to_owned)).collect();
                if let Some(l) = latest_file(&names) {
                    found = Some((y, l));
                    break;
                }
            }
            let (y, (as_of, file)) = found.ok_or_else(|| AppError::External("nenhum arquivo de ranking encontrado no repositório da Valve".into()))?;
            let raw_url = format!("https://raw.githubusercontent.com/{REPO}/main/live/{y}/{file}");
            let page_url = format!("https://github.com/{REPO}/blob/main/live/{y}/{file}");
            let md = ctx.http.get_cached(&ctx.db, &raw_url, HeaderMap::new()).await?;
            let rows = parse_standings(&String::from_utf8_lossy(&md.body));
            if rows.len() < 10 {
                return Err(AppError::External("o formato do ranking mudou: menos de 10 equipes lidas".into()));
            }
            let now = now_iso();
            let run = ctx.run_id;
            ctx.db.tx(|tx| {
                let mut rep = SyncReport::default();
                let (new_edition, had_any): (bool, bool) = tx.query_row(
                    "SELECT NOT EXISTS(SELECT 1 FROM team_rankings WHERE as_of = ?1), EXISTS(SELECT 1 FROM team_rankings)",
                    [&as_of],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )?;
                if new_edition && had_any {
                    rep.highlights.insert(0, format!("Novo ranking da Valve (edição de {as_of}): 1º {}", rows[0].team));
                }
                // Um jogador pode aparecer em mais de um elenco no mesmo arquivo (ex.: stand-in);
                // vale a primeira ocorrência, que é a equipe melhor colocada.
                let mut seen = std::collections::HashSet::new();
                for r in &rows {
                    rep.items_checked += 1;
                    let team = store::upsert_team(tx, "valve_vrs", &r.team_ref, &r.team, &page_url, &now, run)?;
                    match team {
                        Upsert::Created(_) => rep.items_created += 1,
                        Upsert::Updated(_) => rep.items_updated += 1,
                        Upsert::Unchanged(_) => rep.items_unchanged += 1,
                    }
                    let team_id = team.id();
                    tx.execute(
                        "INSERT INTO team_rankings (team_id, region, standing, points, as_of, source_url) VALUES (?1, 'global', ?2, ?3, ?4, ?5)
                         ON CONFLICT(team_id, region, as_of) DO UPDATE SET standing = excluded.standing, points = excluded.points",
                        params![team_id, r.standing, r.points, as_of, page_url],
                    )?;
                    if r.standing > PLAYER_TEAMS_LIMIT {
                        continue;
                    }
                    for nick in &r.roster {
                        let pref = nick.to_lowercase();
                        if !seen.insert(pref.clone()) {
                            continue;
                        }
                        let hash = super::super::content_hash(&format!("{nick}|{}", r.team_ref));
                        let existing: Option<(i64, Option<i64>, Option<String>)> = tx
                            .query_row(
                                "SELECT id, team_id, content_hash FROM pro_players WHERE source_id = 'valve_vrs' AND source_ref = ?1",
                                [&pref],
                                |x| Ok((x.get(0)?, x.get(1)?, x.get(2)?)),
                            )
                            .optional()?;
                        match existing {
                            None => {
                                tx.execute(
                                    "INSERT INTO pro_players (nickname, team_id, source_id, source_ref, source_url, fetched_at, verified_at, reliability, content_hash)
                                     VALUES (?1, ?2, 'valve_vrs', ?3, ?4, ?5, ?5, 'verified', ?6)",
                                    params![nick, team_id, pref, page_url, now, hash],
                                )?;
                                rep.items_created += 1;
                            }
                            Some((pid, old_team, old_hash)) => {
                                tx.execute(
                                    "UPDATE pro_players SET nickname = ?1, team_id = ?2, source_url = ?3, verified_at = ?4,
                                       reliability = 'verified', content_hash = ?5 WHERE id = ?6",
                                    params![nick, team_id, page_url, now, hash, pid],
                                )?;
                                if old_hash.as_deref() != Some(hash.as_str()) {
                                    rep.items_updated += 1;
                                    if old_team != Some(team_id) {
                                        let old_name: Option<String> = match old_team {
                                            Some(t) => tx.query_row("SELECT name FROM teams WHERE id = ?1", [t], |x| x.get(0)).optional()?,
                                            None => None,
                                        };
                                        store::history(tx, "pro_player", pid, "team", old_name.as_deref(), Some(&r.team), "valve_vrs", run)?;
                                        rep.highlights.push(format!("{nick}: {} → {}", old_name.as_deref().unwrap_or("sem equipe"), r.team));
                                    }
                                } else {
                                    rep.items_unchanged += 1;
                                }
                            }
                        }
                    }
                }
                // Jogadores que saíram do top 100 continuam no banco, mas sem equipe confirmada.
                Ok(rep)
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "### Standings as of 2026_12_07<br />\n\n| Standing | Points | Team Name | Roster | |\n| :- | -: | :- | :- | :- |\n\
| 1        |   1959 | MOUZ                 | PR, Spinx, torzsi, xelex, xertioN                  | [details](details/2026_12_07/0001--mouz--pr-spinx-torzsi-xelex-xertion.md) |\n\
| 7        |   1762 | Natus Vincere        | Aleksib, b1t, iM, makazze, w0nderful               | [details](details/2026_12_07/0007--natus_vincere--aleksib-b1t-im-makazze-w0nderful.md) |\n";

    #[test]
    fn parses_real_format() {
        let rows = parse_standings(SAMPLE);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[1], Row {
            standing: 7,
            points: 1762,
            team: "Natus Vincere".into(),
            team_ref: "natus_vincere".into(),
            roster: vec!["Aleksib".into(), "b1t".into(), "iM".into(), "makazze".into(), "w0nderful".into()],
        });
    }

    #[test]
    fn picks_latest_file() {
        let names = vec!["standings_europe_2026_12_07.md".into(), "standings_global_2026_11_02.md".into(), "standings_global_2026_12_07.md".into()];
        assert_eq!(latest_file(&names), Some(("2026-12-07".into(), "standings_global_2026_12_07.md".into())));
    }
}

/// Rede real: `cargo test vrs_live -- --ignored --nocapture`
#[cfg(test)]
mod live {
    use super::super::super::{SourceAdapter, SyncContext, Trigger};
    use crate::db::Database;
    use crate::http::Http;

    #[test]
    #[ignore]
    fn vrs_live() {
        let db = Database::open_in_memory().unwrap();
        let ctx = SyncContext { run_id: 0, trigger: Trigger::Manual, db: db.clone(), http: Http::new().unwrap() };
        let rep = tauri::async_runtime::block_on(super::ValveVrs.sync(&ctx)).unwrap();
        println!("1ª sync: {:?}", rep);
        let top = db.query_json(
            "SELECT r.standing, t.name, r.points, r.as_of, (SELECT group_concat(nickname, ', ') FROM pro_players p WHERE p.team_id = t.id) AS roster
             FROM team_rankings r JOIN teams t ON t.id = r.team_id ORDER BY r.standing LIMIT 3", []).unwrap();
        for t in top { println!("{t}"); }
        let rep2 = tauri::async_runtime::block_on(super::ValveVrs.sync(&ctx)).unwrap();
        println!("2ª sync (cache ETag): {:?}", rep2);
        assert_eq!(rep2.items_created, 0);
        assert_eq!(rep2.items_updated, 0, "a segunda sync não pode alternar jogadores entre equipes");
    }
}
