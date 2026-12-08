//! Partidas e estatísticas. Tudo é calculado a partir de partidas registradas (GSI, FACEIT,
//! lançamento manual). Dados demo só entram quando a UI pede explicitamente.

use rusqlite::params;
use serde::Deserialize;
use serde_json::{json, Value};

use super::{activity, S};
use crate::db::Database;
use crate::error::{AppError, AppResult};

#[derive(Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MatchFilter {
    /// 'gsi' | 'faceit' | 'manual' | None (todas)
    source: Option<String>,
    map: Option<String>,
    from: Option<String>,
    to: Option<String>,
    include_demo: Option<bool>,
}

const WHERE: &str = "WHERE (?1 IS NULL OR (?1 = 'manual' AND m.source_id IS NULL AND m.reliability = 'user') OR m.source_id = ?1)
   AND (?2 IS NULL OR m.map_name = ?2)
   AND (?3 IS NULL OR m.played_at >= ?3)
   AND (?4 IS NULL OR m.played_at <= ?4)
   AND (?5 = 1 OR m.reliability <> 'demo')";

fn args(f: &MatchFilter) -> (Option<String>, Option<String>, Option<String>, Option<String>, bool) {
    (f.source.clone(), f.map.clone(), f.from.clone(), f.to.clone(), f.include_demo.unwrap_or(false))
}

#[tauri::command(async)]
pub fn matches_list(state: S<'_>, filter: Option<MatchFilter>, limit: Option<i64>) -> AppResult<Vec<Value>> {
    let f = filter.unwrap_or_default();
    let (a, b, c, d, e) = args(&f);
    state.db.query_json(
        &format!(
            "SELECT m.id, m.source_id, m.source_name, m.source_url, m.map_name, m.game_mode, m.played_at, m.duration_s, m.result,
                    m.score_own, m.score_enemy, m.kills, m.deaths, m.assists, m.damage, m.rounds, m.headshot_kills, m.mvps,
                    m.adr, m.hs_pct, m.effective_reliability
             FROM v_matches m {WHERE} ORDER BY m.played_at DESC LIMIT ?6"
        ),
        params![a, b, c, d, e, limit.unwrap_or(200).clamp(1, 2000)],
    )
}

pub fn stats(db: &Database, f: &MatchFilter) -> AppResult<Value> {
    let (a, b, c, d, e) = args(f);
    // ADR/HS% por partida: usa o valor da fonte quando existe; senão calcula de dano/rodadas e HS/kills.
    let per = "coalesce(m.adr * m.rounds, m.damage)";
    let hs = "coalesce(m.headshot_kills, round(m.hs_pct * m.kills / 100.0))";
    let totals = db.query_one_json(
        &format!(
            "SELECT count(*) AS matches,
                    sum(m.result = 'win') AS wins, sum(m.result = 'loss') AS losses, sum(m.result = 'tie') AS ties,
                    sum(m.result IS NOT NULL) AS decided,
                    sum(m.kills) AS kills, sum(m.deaths) AS deaths, sum(m.assists) AS assists,
                    sum(CASE WHEN m.rounds > 0 AND {per} IS NOT NULL THEN {per} END) AS damage_known,
                    sum(CASE WHEN m.rounds > 0 AND {per} IS NOT NULL THEN m.rounds END) AS rounds_known,
                    sum(CASE WHEN {hs} IS NOT NULL THEN {hs} END) AS hs_kills,
                    sum(CASE WHEN {hs} IS NOT NULL THEN m.kills END) AS kills_with_hs,
                    sum(m.mvps) AS mvps,
                    sum(m.reliability = 'demo') AS demo_matches
             FROM v_matches m {WHERE}"
        ),
        params![a, b, c, d, e],
    )?
    .unwrap_or_default();
    let n = |k: &str| totals[k].as_f64();
    let ratio = |x: Option<f64>, y: Option<f64>, mul: f64| match (x, y) {
        (Some(x), Some(y)) if y > 0.0 => Some((x / y * mul * 100.0).round() / 100.0),
        _ => None,
    };
    let summary = json!({
        "matches": totals["matches"],
        "wins": totals["wins"], "losses": totals["losses"], "ties": totals["ties"],
        "kills": totals["kills"], "deaths": totals["deaths"], "assists": totals["assists"], "mvps": totals["mvps"],
        "demoMatches": totals["demoMatches"],
        // K/D com 0 mortes = kills (convenção comum); sem kills registradas = null
        "kd": match (n("kills"), n("deaths")) { (Some(k), Some(d)) if d > 0.0 => json!((k / d * 100.0).round() / 100.0), (Some(k), Some(_)) => json!(k), _ => Value::Null },
        "adr": ratio(n("damageKnown"), n("roundsKnown"), 1.0).map(|v| (v * 10.0).round() / 10.0),
        "hsPct": ratio(n("hsKills"), n("killsWithHs"), 100.0).map(|v| (v * 10.0).round() / 10.0),
        "winRate": ratio(n("wins"), n("decided"), 100.0).map(|v| (v * 10.0).round() / 10.0),
    });
    let by_map = db.query_json(
        &format!(
            "SELECT m.map_name, count(*) AS matches, sum(m.result = 'win') AS wins, sum(m.result IS NOT NULL) AS decided,
                    round(sum(m.kills) * 1.0 / nullif(sum(m.deaths), 0), 2) AS kd,
                    round(sum(CASE WHEN m.rounds > 0 THEN {per} END) * 1.0 / nullif(sum(CASE WHEN m.rounds > 0 AND {per} IS NOT NULL THEN m.rounds END), 0), 1) AS adr,
                    round(sum({hs}) * 100.0 / nullif(sum(CASE WHEN {hs} IS NOT NULL THEN m.kills END), 0), 1) AS hs_pct
             FROM v_matches m {WHERE} AND m.map_name IS NOT NULL GROUP BY m.map_name ORDER BY matches DESC"
        ),
        params![a, b, c, d, e],
    )?;
    let timeline = db.query_json(
        &format!(
            "SELECT m.id, m.played_at, m.map_name, m.result, m.kills, m.deaths,
                    round(m.kills * 1.0 / nullif(m.deaths, 0), 2) AS kd,
                    round(coalesce(m.adr, m.damage * 1.0 / nullif(m.rounds, 0)), 1) AS adr,
                    round(coalesce(m.hs_pct, m.headshot_kills * 100.0 / nullif(m.kills, 0)), 1) AS hs_pct,
                    m.effective_reliability
             FROM v_matches m {WHERE} ORDER BY m.played_at DESC LIMIT 60"
        ),
        params![a, b, c, d, e],
    )?;
    let timeline: Vec<Value> = timeline.into_iter().rev().collect();
    Ok(json!({ "summary": summary, "byMap": by_map, "timeline": timeline }))
}

#[tauri::command(async)]
pub fn matches_stats(state: S<'_>, filter: Option<MatchFilter>) -> AppResult<Value> {
    stats(&state.db, &filter.unwrap_or_default())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManualMatch {
    map_name: String,
    played_at: String,
    result: Option<String>,
    score_own: Option<i64>,
    score_enemy: Option<i64>,
    kills: i64,
    deaths: i64,
    assists: Option<i64>,
    damage: Option<i64>,
    rounds: Option<i64>,
    headshot_kills: Option<i64>,
    mvps: Option<i64>,
}

/// Lançamento manual (o usuário informa o placar). Fica marcado como 'user'.
#[tauri::command(async)]
pub fn match_add_manual(state: S<'_>, m: ManualMatch) -> AppResult<i64> {
    if !m.map_name.starts_with("de_") && !m.map_name.starts_with("cs_") {
        return Err(AppError::Invalid("mapa inválido".into()));
    }
    if chrono::DateTime::parse_from_rfc3339(&m.played_at).is_err() {
        return Err(AppError::Invalid("data inválida".into()));
    }
    if m.kills < 0 || m.deaths < 0 || m.kills > 200 || m.deaths > 200 || m.headshot_kills.is_some_and(|h| h > m.kills || h < 0) {
        return Err(AppError::Invalid("valores de kills/mortes/HS inconsistentes".into()));
    }
    if let Some(r) = m.result.as_deref() {
        if !["win", "loss", "tie"].contains(&r) {
            return Err(AppError::Invalid("resultado inválido".into()));
        }
    }
    let rounds = m.rounds.or(match (m.score_own, m.score_enemy) {
        (Some(a), Some(b)) => Some(a + b),
        _ => None,
    });
    let id = state.db.with(|c| {
        c.execute(
            "INSERT INTO matches (map_name, game_mode, played_at, result, score_own, score_enemy, kills, deaths, assists, damage, rounds,
               headshot_kills, mvps, reliability)
             VALUES (?1, 'competitive', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'user')",
            params![m.map_name, m.played_at, m.result, m.score_own, m.score_enemy, m.kills, m.deaths, m.assists, m.damage, rounds,
                m.headshot_kills, m.mvps],
        )?;
        Ok(c.last_insert_rowid())
    })?;
    activity(&state.db, "match_added", json!({ "id": id, "map": m.map_name }));
    Ok(id)
}

#[tauri::command(async)]
pub fn match_delete(state: S<'_>, id: i64) -> AppResult<()> {
    state.db.with(|c| {
        c.execute("DELETE FROM matches WHERE id = ?1", [id])?;
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stats_exclude_demo_by_default_and_compute_rates() {
        let db = Database::open_in_memory().unwrap();
        db.with(|c| {
            c.execute_batch(
                "INSERT INTO matches (map_name, played_at, result, kills, deaths, damage, rounds, headshot_kills, reliability) VALUES
                   ('de_mirage', '2026-12-01T10:00:00Z', 'win', 20, 10, 2000, 20, 10, 'user'),
                   ('de_mirage', '2026-12-02T10:00:00Z', 'loss', 10, 20, 1000, 20, 2, 'user'),
                   ('de_nuke',   '2026-12-03T10:00:00Z', 'win', 99, 1, 9999, 13, 99, 'demo');",
            )?;
            Ok(())
        })
        .unwrap();
        let s = stats(&db, &MatchFilter::default()).unwrap();
        assert_eq!(s["summary"]["matches"], 2);
        assert_eq!(s["summary"]["kd"], 1.0);
        assert_eq!(s["summary"]["adr"], 75.0);
        assert_eq!(s["summary"]["hsPct"], 40.0);
        assert_eq!(s["summary"]["winRate"], 50.0);
        let with_demo = stats(&db, &MatchFilter { include_demo: Some(true), ..Default::default() }).unwrap();
        assert_eq!(with_demo["summary"]["matches"], 3);
        assert_eq!(with_demo["summary"]["demoMatches"], 1);
        let empty = Database::open_in_memory().unwrap();
        let e = stats(&empty, &MatchFilter::default()).unwrap();
        assert!(e["summary"]["kd"].is_null() && e["summary"]["adr"].is_null());
    }
}
