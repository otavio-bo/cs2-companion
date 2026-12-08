//! Configs de profissionais, ranking oficial, exportação/importação e dados de demonstração.

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{activity, S};
use crate::datasync::adapters::community_feed::{self, FeedSettings};
use crate::db::Database;
use crate::error::{AppError, AppResult};

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProFilter {
    query: Option<String>,
    team_id: Option<i64>,
    with_settings: Option<bool>,
    favorites_only: Option<bool>,
    include_demo: Option<bool>,
    limit: Option<i64>,
    offset: Option<i64>,
}

const PLAYER_SELECT: &str = "
    SELECT p.id, p.nickname, p.real_name, p.country_code, p.team_id, t.name AS team_name,
           (SELECT r.standing FROM team_rankings r WHERE r.team_id = p.team_id AND r.region = 'global' ORDER BY r.as_of DESC LIMIT 1) AS team_standing,
           p.source_name, p.source_url, p.verified_at, p.effective_reliability,
           s.dpi, s.sensitivity, s.edpi, s.zoom_sensitivity, s.resolution_w, s.resolution_h, s.aspect_ratio, s.scaling_mode,
           s.crosshair_code, s.effective_reliability AS settings_reliability, s.source_name AS settings_source_name,
           EXISTS(SELECT 1 FROM favorites f WHERE f.entity_type = 'pro_player' AND f.entity_id = p.id) AS favorite
    FROM v_pro_players p
    LEFT JOIN teams t ON t.id = p.team_id
    LEFT JOIN v_pro_player_settings s ON s.player_id = p.id";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProPage {
    items: Vec<Value>,
    total: i64,
}

#[tauri::command(async)]
pub fn pro_list(state: S<'_>, filter: Option<ProFilter>) -> AppResult<ProPage> {
    let f = filter.unwrap_or_default();
    let q = f.query.as_deref().map(str::trim).filter(|q| !q.is_empty()).map(|q| format!("%{}%", q.replace(['%', '_'], "")));
    let wher = "WHERE (?1 IS NULL OR p.nickname LIKE ?1 OR p.real_name LIKE ?1 OR t.name LIKE ?1)
                  AND (?2 IS NULL OR p.team_id = ?2)
                  AND (?3 = 0 OR s.player_id IS NOT NULL)
                  AND (?4 = 0 OR EXISTS(SELECT 1 FROM favorites f WHERE f.entity_type = 'pro_player' AND f.entity_id = p.id))
                  AND (?5 = 1 OR p.reliability <> 'demo')";
    let args = params![q, f.team_id, f.with_settings.unwrap_or(false), f.favorites_only.unwrap_or(false), f.include_demo.unwrap_or(true)];
    let total: i64 = state.db.with(|c| {
        Ok(c.query_row(
            &format!("SELECT count(*) FROM v_pro_players p LEFT JOIN teams t ON t.id = p.team_id LEFT JOIN pro_player_settings s ON s.player_id = p.id {wher}"),
            args,
            |r| r.get(0),
        )?)
    })?;
    let sql = format!(
        "{PLAYER_SELECT} {wher} ORDER BY favorite DESC, (s.player_id IS NOT NULL) DESC, team_standing IS NULL, team_standing, p.nickname COLLATE NOCASE
         LIMIT ?6 OFFSET ?7"
    );
    let items = state.db.query_json(
        &sql,
        params![q, f.team_id, f.with_settings.unwrap_or(false), f.favorites_only.unwrap_or(false), f.include_demo.unwrap_or(true),
            f.limit.unwrap_or(60).clamp(1, 500), f.offset.unwrap_or(0).max(0)],
    )?;
    Ok(ProPage { items, total })
}

#[tauri::command(async)]
pub fn pro_detail(state: S<'_>, id: i64) -> AppResult<Value> {
    let player = state
        .db
        .query_one_json(&format!("{PLAYER_SELECT} WHERE p.id = ?1"), [id])?
        .ok_or_else(|| AppError::NotFound("jogador não encontrado".into()))?;
    let settings = state.db.query_one_json("SELECT * FROM v_pro_player_settings WHERE player_id = ?1", [id])?;
    let gear = state.db.query_json("SELECT * FROM v_pro_player_gear WHERE player_id = ?1 ORDER BY gear_type", [id])?;
    let history = state.db.query_json(
        "SELECT h.*, d.name AS source_name FROM field_history h LEFT JOIN data_sources d ON d.id = h.source_id
         WHERE (h.entity_type = 'pro_player' OR h.entity_type = 'pro_player_settings') AND h.entity_id = ?1
         ORDER BY h.changed_at DESC LIMIT 50",
        [id],
    )?;
    let teammates = state.db.query_json(
        "SELECT id, nickname FROM pro_players WHERE team_id = (SELECT team_id FROM pro_players WHERE id = ?1) AND id <> ?1 ORDER BY nickname COLLATE NOCASE",
        [id],
    )?;
    Ok(json!({ "player": player, "settings": settings, "gear": gear, "history": history, "teammates": teammates }))
}

#[tauri::command(async)]
pub fn rankings(state: S<'_>, limit: Option<i64>) -> AppResult<Value> {
    let as_of: Option<String> = state
        .db
        .with(|c| Ok(c.query_row("SELECT max(as_of) FROM team_rankings WHERE region = 'global'", [], |r| r.get(0))?))?;
    let rows = state.db.query_json(
        "SELECT r.standing, r.points, r.source_url, t.id AS team_id, t.name, t.effective_reliability, t.verified_at,
                (SELECT group_concat(nickname, ', ') FROM pro_players p WHERE p.team_id = t.id) AS roster,
                (SELECT r2.standing FROM team_rankings r2 WHERE r2.team_id = t.id AND r2.region = 'global' AND r2.as_of < r.as_of
                 ORDER BY r2.as_of DESC LIMIT 1) AS previous_standing
         FROM team_rankings r JOIN v_teams t ON t.id = r.team_id
         WHERE r.region = 'global' AND r.as_of = ?1 ORDER BY r.standing LIMIT ?2",
        params![as_of, limit.unwrap_or(30).clamp(1, 500)],
    )?;
    Ok(json!({ "asOf": as_of, "items": rows }))
}

#[tauri::command(async)]
pub fn community_repos(state: S<'_>) -> AppResult<Vec<Value>> {
    let rows = state.db.query_json("SELECT * FROM community_repos ORDER BY stars DESC LIMIT 80", [])?;
    Ok(rows
        .into_iter()
        .filter(|r| {
            let text = format!("{} {} {}", r["full_name"].as_str().unwrap_or_default(), r["description"].as_str().unwrap_or_default(), r["topics"].as_str().unwrap_or_default());
            !crate::datasync::adapters::github::looks_like_cheat(&text)
        })
        .take(60)
        .collect())
}

// ───────────────────────────── Exportar / importar (formato do feed comunitário) ─────────────────────────────

/// Exporta no formato do feed (schema 1), com a fonte de cada jogador. Pode virar um feed publicado.
#[tauri::command(async)]
pub fn pro_export(state: S<'_>, ids: Vec<i64>, path: String) -> AppResult<usize> {
    if ids.is_empty() {
        return Err(AppError::Invalid("selecione ao menos um jogador".into()));
    }
    let mut players = Vec::new();
    for id in &ids {
        let Some(p) = state.db.query_one_json(
            "SELECT p.nickname, p.real_name, p.country_code, s.*, s.reliability AS s_rel
             FROM pro_players p JOIN pro_player_settings s ON s.player_id = p.id WHERE p.id = ?1",
            [id],
        )?
        else {
            continue;
        };
        if p["sRel"] == "demo" {
            continue; // dados de demonstração nunca saem do app
        }
        let gear = state.db.query_json("SELECT gear_type, product_name FROM pro_player_gear WHERE player_id = ?1", [id])?;
        let gear: serde_json::Map<String, Value> =
            gear.into_iter().map(|g| (g["gearType"].as_str().unwrap_or_default().to_string(), g["productName"].clone())).collect();
        let res = match (p["resolutionW"].as_i64(), p["resolutionH"].as_i64()) {
            (Some(w), Some(h)) => Value::String(format!("{w}x{h}")),
            _ => Value::Null,
        };
        players.push(json!({
            "nickname": p["nickname"], "real_name": p["realName"], "country": p["countryCode"],
            "settings": {
                "dpi": p["dpi"], "sensitivity": p["sensitivity"], "zoom_sensitivity": p["zoomSensitivity"],
                "polling_rate_hz": p["pollingRateHz"], "resolution": res, "aspect_ratio": p["aspectRatio"],
                "scaling_mode": p["scalingMode"], "refresh_rate_hz": p["refreshRateHz"], "crosshair_code": p["crosshairCode"],
                "viewmodel": p["viewmodel"], "video": p["videoSettings"], "launch_options": p["launchOptions"],
            },
            "gear": gear,
            "source": if p["sourceUrl"].is_string() { json!({ "url": p["sourceUrl"], "verified_at": p["verifiedAt"] }) } else { Value::Null },
        }));
    }
    let n = players.len();
    let doc = json!({ "schema": 1, "generator": "CS2 Companion", "exported_at": crate::util::now_iso(), "players": players });
    std::fs::write(&path, serde_json::to_string_pretty(&doc)?)?;
    activity(&state.db, "pro_export", json!({ "count": n }));
    Ok(n)
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    imported: usize,
    skipped: Vec<String>,
}

/// Importa um arquivo no formato do feed. O que vem de arquivo fica marcado como "informado por você"
/// (reliability = user), mesmo que cite uma fonte: o app não verificou. Configs verificadas não são sobrescritas.
#[tauri::command(async)]
pub fn pro_import(state: S<'_>, path: String) -> AppResult<ImportResult> {
    let text = std::fs::read_to_string(&path)?;
    let feed = community_feed::parse(&text)?;
    let mut out = ImportResult::default();
    state.db.tx(|tx| {
        for p in &feed.players {
            let nick = p.nickname.trim();
            if nick.is_empty() || nick.len() > 40 {
                out.skipped.push(format!("{}: nickname inválido", p.nickname));
                continue;
            }
            let existing: Option<(i64, Option<String>)> = tx
                .query_row(
                    "SELECT p.id, s.reliability FROM pro_players p LEFT JOIN pro_player_settings s ON s.player_id = p.id
                     WHERE lower(p.nickname) = lower(?1) AND p.reliability <> 'demo' ORDER BY p.source_id = 'valve_vrs' DESC LIMIT 1",
                    [nick],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            let src_url = p.source.as_ref().map(|s| s.url.clone()).filter(|u| u.starts_with("https://"));
            let pid = match existing {
                Some((_, Some(rel))) if rel == "verified" => {
                    out.skipped.push(format!("{nick}: já tem config verificada por uma fonte"));
                    continue;
                }
                Some((id, _)) => id,
                None => {
                    tx.execute(
                        "INSERT INTO pro_players (nickname, real_name, country_code, source_url, reliability) VALUES (?1, ?2, ?3, ?4, 'user')",
                        params![nick, p.real_name, p.country, src_url],
                    )?;
                    tx.last_insert_rowid()
                }
            };
            write_settings(tx, pid, &p.settings, src_url.as_deref(), "user")?;
            out.imported += 1;
        }
        Ok(())
    })?;
    activity(&state.db, "pro_import", json!({ "imported": out.imported, "skipped": out.skipped.len() }));
    Ok(out)
}

fn write_settings(tx: &rusqlite::Transaction<'_>, pid: i64, s: &FeedSettings, src_url: Option<&str>, reliability: &str) -> AppResult<()> {
    let (rw, rh) = s
        .resolution
        .as_deref()
        .and_then(|r| r.split_once(['x', 'X']))
        .map(|(w, h)| (w.trim().parse::<i64>().ok(), h.trim().parse::<i64>().ok()))
        .unwrap_or((None, None));
    tx.execute(
        "INSERT INTO pro_player_settings (player_id, dpi, sensitivity, zoom_sensitivity, polling_rate_hz, resolution_w, resolution_h,
           aspect_ratio, scaling_mode, refresh_rate_hz, crosshair_code, viewmodel, video_settings, launch_options, source_url, reliability)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)
         ON CONFLICT(player_id) DO UPDATE SET dpi=excluded.dpi, sensitivity=excluded.sensitivity, zoom_sensitivity=excluded.zoom_sensitivity,
           polling_rate_hz=excluded.polling_rate_hz, resolution_w=excluded.resolution_w, resolution_h=excluded.resolution_h,
           aspect_ratio=excluded.aspect_ratio, scaling_mode=excluded.scaling_mode, refresh_rate_hz=excluded.refresh_rate_hz,
           crosshair_code=excluded.crosshair_code, viewmodel=excluded.viewmodel, video_settings=excluded.video_settings,
           launch_options=excluded.launch_options, source_id=NULL, source_ref=NULL, source_url=excluded.source_url,
           verified_at=NULL, reliability=excluded.reliability",
        params![
            pid, s.dpi, s.sensitivity, s.zoom_sensitivity, s.polling_rate_hz, rw, rh, s.aspect_ratio, s.scaling_mode, s.refresh_rate_hz,
            s.crosshair_code, s.viewmodel.as_ref().map(|v| v.to_string()), s.video.as_ref().map(|v| v.to_string()), s.launch_options,
            src_url, reliability
        ],
    )?;
    Ok(())
}

// ───────────────────────────── Dados de demonstração ─────────────────────────────
// Fictícios e marcados como 'demo' em todas as telas. Servem para conhecer o app antes de conectar fontes.

const DEMO_PLAYERS: &[(&str, i64, f64, f64, &str, &str)] = &[
    ("Demo Alpha", 400, 2.0, 1.0, "1280x960", "4:3"),
    ("Demo Bravo", 800, 1.1, 1.0, "1920x1080", "16:9"),
    ("Demo Charlie", 1600, 0.55, 0.9, "1280x1024", "5:4"),
    ("Demo Delta", 400, 1.6, 1.1, "1440x1080", "4:3"),
    ("Demo Echo", 800, 0.9, 1.0, "1024x768", "4:3"),
];
const DEMO_MAPS: &[&str] = &["de_mirage", "de_inferno", "de_dust2", "de_ancient", "de_nuke", "de_anubis", "de_overpass"];

pub fn load_demo(db: &Database) -> AppResult<()> {
    clear_demo(db)?;
    db.tx(|tx| {
        tx.execute("INSERT INTO teams (name, reliability) VALUES ('Equipe Demo (fictícia)', 'demo')", [])?;
        let team = tx.last_insert_rowid();
        for (i, (nick, dpi, sens, zoom, res, aspect)) in DEMO_PLAYERS.iter().enumerate() {
            tx.execute(
                "INSERT INTO pro_players (nickname, real_name, country_code, team_id, reliability) VALUES (?1, 'Jogador fictício', 'BR', ?2, 'demo')",
                params![nick, team],
            )?;
            let pid = tx.last_insert_rowid();
            let s = FeedSettings {
                dpi: Some(*dpi),
                sensitivity: Some(*sens),
                zoom_sensitivity: Some(*zoom),
                polling_rate_hz: Some(if i % 2 == 0 { 1000 } else { 4000 }),
                resolution: Some(res.to_string()),
                aspect_ratio: Some(aspect.to_string()),
                scaling_mode: Some(if *aspect == "16:9" { "native" } else { "stretched" }.into()),
                refresh_rate_hz: Some(if i % 2 == 0 { 240 } else { 360 }),
                ..Default::default()
            };
            write_settings(tx, pid, &s, None, "demo")?;
            tx.execute(
                "INSERT INTO pro_player_gear (player_id, gear_type, product_name, reliability) VALUES (?1, 'mouse', 'Mouse de exemplo', 'demo')",
                [pid],
            )?;
        }
        // 24 partidas fictícias, com variação determinística (sem aleatoriedade, para testes estáveis)
        for i in 0..24i64 {
            let map = DEMO_MAPS[(i as usize * 3) % DEMO_MAPS.len()];
            let rounds = 18 + (i * 7) % 9;
            let kills = 10 + (i * 5) % 17;
            let deaths = 9 + (i * 3) % 12;
            let hs = kills * (35 + (i * 11) % 30) / 100;
            let damage = kills * 92 + (i * 37) % 400;
            let won = (i * 7) % 5 < 3;
            let (own, enemy) = if won { (13, rounds - 13) } else { (rounds - 13, 13) };
            tx.execute(
                "INSERT INTO matches (map_name, game_mode, played_at, result, score_own, score_enemy, kills, deaths, assists, damage, rounds,
                   headshot_kills, mvps, reliability)
                 VALUES (?1, 'competitive', strftime('%Y-%m-%dT%H:%M:%fZ','now', ?2), ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'demo')",
                params![map, format!("-{} hours", (24 - i) * 20), if won { "win" } else { "loss" }, own, enemy.max(0), kills, deaths,
                    (i * 2) % 7, damage, rounds, hs, i % 4],
            )?;
        }
        tx.execute(
            "INSERT INTO crosshairs (name, share_code, params, origin, reliability) VALUES ('Mira de exemplo (demo)', NULL,
               '{\"style\":4,\"length\":2,\"thickness\":0.5,\"gap\":-2,\"color\":1,\"outline\":true,\"outlineThickness\":1,\"dot\":false}', 'library', 'demo')",
            [],
        )?;
        Ok(())
    })?;
    crate::db::settings::set(db, "ui.demo_loaded", &json!(true))
}

pub fn clear_demo(db: &Database) -> AppResult<()> {
    db.tx(|tx| {
        tx.execute(
            "DELETE FROM favorites WHERE (entity_type = 'pro_player' AND entity_id IN (SELECT id FROM pro_players WHERE reliability = 'demo'))
                OR (entity_type = 'crosshair' AND entity_id IN (SELECT id FROM crosshairs WHERE reliability = 'demo'))",
            [],
        )?;
        tx.execute("DELETE FROM pro_player_gear WHERE player_id IN (SELECT id FROM pro_players WHERE reliability = 'demo')", [])?;
        tx.execute("DELETE FROM pro_player_settings WHERE player_id IN (SELECT id FROM pro_players WHERE reliability = 'demo')", [])?;
        tx.execute("DELETE FROM pro_players WHERE reliability = 'demo'", [])?;
        tx.execute("DELETE FROM teams WHERE reliability = 'demo'", [])?;
        tx.execute("DELETE FROM matches WHERE reliability = 'demo'", [])?;
        tx.execute("DELETE FROM crosshairs WHERE reliability = 'demo'", [])?;
        Ok(())
    })?;
    crate::db::settings::set(db, "ui.demo_loaded", &json!(false))
}

#[tauri::command(async)]
pub fn demo_load(state: S<'_>) -> AppResult<()> {
    load_demo(&state.db)
}

#[tauri::command(async)]
pub fn demo_clear(state: S<'_>) -> AppResult<()> {
    clear_demo(&state.db)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn demo_data_is_labelled_and_removable() {
        let db = Database::open_in_memory().unwrap();
        load_demo(&db).unwrap();
        let n: i64 = db.with(|c| Ok(c.query_row("SELECT count(*) FROM v_pro_players WHERE effective_reliability = 'demo'", [], |r| r.get(0))?)).unwrap();
        assert_eq!(n, 5);
        let m: i64 = db.with(|c| Ok(c.query_row("SELECT count(*) FROM matches WHERE reliability = 'demo'", [], |r| r.get(0))?)).unwrap();
        assert_eq!(m, 24);
        load_demo(&db).unwrap(); // recarregar não duplica
        clear_demo(&db).unwrap();
        let left: i64 = db
            .with(|c| Ok(c.query_row("SELECT (SELECT count(*) FROM pro_players) + (SELECT count(*) FROM matches) + (SELECT count(*) FROM teams)", [], |r| r.get(0))?))
            .unwrap();
        assert_eq!(left, 0);
    }
}
