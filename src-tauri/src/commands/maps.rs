//! Mapas: callouts, lineups de utilitários, estratégias e imagem de radar fornecida pelo usuário.
//! O app não distribui imagens de radar da Valve (direitos autorais): o usuário escolhe a própria imagem.

use rusqlite::params;
use serde::Deserialize;
use serde_json::{json, Value};

use super::{activity, S};
use crate::error::{AppError, AppResult};

#[tauri::command(async)]
pub fn maps_list(state: S<'_>) -> AppResult<Vec<Value>> {
    state.db.query_json(
        "SELECT m.*, (SELECT count(*) FROM map_callouts c WHERE c.map_id = m.id) AS callouts,
                (SELECT count(*) FROM map_callouts c WHERE c.map_id = m.id AND c.x IS NOT NULL) AS callouts_placed,
                (SELECT count(*) FROM utility_lineups l WHERE l.map_id = m.id) AS lineups,
                (SELECT count(*) FROM strategies s WHERE s.map_id = m.id) AS strategies
         FROM maps m ORDER BY m.display_name",
        [],
    )
}

#[tauri::command(async)]
pub fn map_detail(state: S<'_>, id: String) -> AppResult<Value> {
    let map = state.db.query_one_json("SELECT * FROM maps WHERE id = ?1", [&id])?.ok_or_else(|| AppError::NotFound("mapa não encontrado".into()))?;
    let callouts = state.db.query_json("SELECT * FROM map_callouts WHERE map_id = ?1 ORDER BY area, name", [&id])?;
    let lineups = state.db.query_json(
        "SELECT l.*, EXISTS(SELECT 1 FROM favorites f WHERE f.entity_type = 'lineup' AND f.entity_id = l.id) AS favorite
         FROM utility_lineups l WHERE l.map_id = ?1 ORDER BY favorite DESC, l.site, l.title",
        [&id],
    )?;
    let strategies = state.db.query_json(
        "SELECT s.*, EXISTS(SELECT 1 FROM favorites f WHERE f.entity_type = 'strategy' AND f.entity_id = s.id) AS favorite
         FROM strategies s WHERE s.map_id = ?1 ORDER BY favorite DESC, s.side DESC, s.site, s.title",
        [&id],
    )?;
    Ok(json!({ "map": map, "callouts": callouts, "lineups": lineups, "strategies": strategies }))
}

fn check_side_site(side: &str, site: Option<&str>) -> AppResult<()> {
    if !["T", "CT"].contains(&side) {
        return Err(AppError::Invalid("lado deve ser T ou CT".into()));
    }
    if site.is_some_and(|s| !["A", "B", "Mid"].contains(&s)) {
        return Err(AppError::Invalid("bomb site deve ser A, B ou Mid".into()));
    }
    Ok(())
}

fn check_xy(v: Option<f64>) -> AppResult<()> {
    match v {
        Some(x) if !(0.0..=1.0).contains(&x) => Err(AppError::Invalid("posição fora do radar".into())),
        _ => Ok(()),
    }
}

// ───────────────────────────── Callouts ─────────────────────────────

#[tauri::command(async)]
pub fn callout_save(state: S<'_>, id: Option<i64>, map_id: String, name: String, area: Option<String>, x: Option<f64>, y: Option<f64>) -> AppResult<i64> {
    let name = name.trim();
    if name.is_empty() || name.len() > 40 {
        return Err(AppError::Invalid("nome do callout inválido".into()));
    }
    check_xy(x)?;
    check_xy(y)?;
    state.db.with(|c| match id {
        Some(id) => {
            c.execute("UPDATE map_callouts SET name = ?1, area = ?2, x = ?3, y = ?4 WHERE id = ?5", params![name, area, x, y, id])?;
            Ok(id)
        }
        None => {
            c.execute("INSERT INTO map_callouts (map_id, name, area, x, y) VALUES (?1, ?2, ?3, ?4, ?5)", params![map_id, name, area, x, y])?;
            Ok(c.last_insert_rowid())
        }
    })
}

#[tauri::command(async)]
pub fn callout_delete(state: S<'_>, id: i64) -> AppResult<()> {
    state.db.with(|c| {
        c.execute("DELETE FROM map_callouts WHERE id = ?1", [id])?;
        Ok(())
    })
}

// ───────────────────────────── Radar (imagem do usuário) ─────────────────────────────

#[tauri::command(async)]
pub fn map_set_radar(state: S<'_>, map_id: String, path: String) -> AppResult<()> {
    let src = std::path::Path::new(&path);
    let ext = src.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).unwrap_or_default();
    if !["png", "jpg", "jpeg", "webp"].contains(&ext.as_str()) {
        return Err(AppError::Invalid("use uma imagem PNG, JPG ou WEBP".into()));
    }
    if std::fs::metadata(src)?.len() > 15 * 1024 * 1024 {
        return Err(AppError::Invalid("imagem grande demais (máx. 15 MB)".into()));
    }
    if !map_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err(AppError::Invalid("mapa inválido".into()));
    }
    let dir = state.data_dir.join("radars");
    std::fs::create_dir_all(&dir)?;
    let file = format!("{map_id}.{ext}");
    for old in ["png", "jpg", "jpeg", "webp"] {
        let _ = std::fs::remove_file(dir.join(format!("{map_id}.{old}")));
    }
    std::fs::copy(src, dir.join(&file))?;
    state.db.with(|c| {
        c.execute("UPDATE maps SET radar_asset = ?1, asset_license = 'fornecida pelo usuário' WHERE id = ?2", (&file, &map_id))?;
        Ok(())
    })
}

/// Devolve a imagem de radar como data URL (a CSP do app não libera acesso a arquivos locais).
#[tauri::command(async)]
pub fn map_radar(state: S<'_>, map_id: String) -> AppResult<Option<String>> {
    let file: Option<String> = state
        .db
        .with(|c| Ok(c.query_row("SELECT radar_asset FROM maps WHERE id = ?1", [&map_id], |r| r.get(0))?))?;
    let Some(file) = file else { return Ok(None) };
    let path = state.data_dir.join("radars").join(&file);
    let Ok(bytes) = std::fs::read(&path) else { return Ok(None) };
    let mime = match file.rsplit('.').next() {
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        _ => "image/jpeg",
    };
    Ok(Some(format!("data:{mime};base64,{}", base64(&bytes))))
}

fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

// ───────────────────────────── Lineups ─────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LineupInput {
    id: Option<i64>,
    map_id: String,
    utility_type: String,
    side: String,
    site: Option<String>,
    title: String,
    from_x: Option<f64>,
    from_y: Option<f64>,
    to_x: Option<f64>,
    to_y: Option<f64>,
    throw_type: Option<String>,
    instructions: Option<String>,
}

#[tauri::command(async)]
pub fn lineup_save(state: S<'_>, l: LineupInput) -> AppResult<i64> {
    check_side_site(&l.side, l.site.as_deref())?;
    if !["smoke", "flash", "molotov", "he"].contains(&l.utility_type.as_str()) {
        return Err(AppError::Invalid("tipo de utilitário inválido".into()));
    }
    let title = l.title.trim();
    if title.is_empty() || title.len() > 80 {
        return Err(AppError::Invalid("título inválido".into()));
    }
    for v in [l.from_x, l.from_y, l.to_x, l.to_y] {
        check_xy(v)?;
    }
    state.db.with(|c| match l.id {
        Some(id) => {
            let n = c.execute(
                "UPDATE utility_lineups SET utility_type=?1, side=?2, site=?3, title=?4, from_x=?5, from_y=?6, to_x=?7, to_y=?8,
                   throw_type=?9, instructions=?10, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?11 AND origin <> 'builtin'",
                params![l.utility_type, l.side, l.site, title, l.from_x, l.from_y, l.to_x, l.to_y, l.throw_type, l.instructions, id],
            )?;
            if n == 0 {
                return Err(AppError::Invalid("lineups embutidos não podem ser editados; duplique para personalizar".into()));
            }
            Ok(id)
        }
        None => {
            c.execute(
                "INSERT INTO utility_lineups (map_id, utility_type, side, site, title, from_x, from_y, to_x, to_y, throw_type, instructions, origin)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'user')",
                params![l.map_id, l.utility_type, l.side, l.site, title, l.from_x, l.from_y, l.to_x, l.to_y, l.throw_type, l.instructions],
            )?;
            Ok(c.last_insert_rowid())
        }
    })
}

#[tauri::command(async)]
pub fn lineup_delete(state: S<'_>, id: i64) -> AppResult<()> {
    state.db.with(|c| {
        c.execute("DELETE FROM utility_lineups WHERE id = ?1 AND origin <> 'builtin'", [id])?;
        c.execute("DELETE FROM favorites WHERE entity_type = 'lineup' AND entity_id = ?1", [id])?;
        Ok(())
    })
}

// ───────────────────────────── Estratégias ─────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StrategyInput {
    id: Option<i64>,
    map_id: String,
    side: String,
    site: Option<String>,
    title: String,
    description: Option<String>,
    steps: Vec<String>,
    lineup_ids: Option<Vec<i64>>,
    author: Option<String>,
}

#[tauri::command(async)]
pub fn strategy_save(state: S<'_>, s: StrategyInput) -> AppResult<i64> {
    check_side_site(&s.side, s.site.as_deref())?;
    let title = s.title.trim();
    if title.is_empty() || title.len() > 80 {
        return Err(AppError::Invalid("título inválido".into()));
    }
    if s.steps.len() > 40 {
        return Err(AppError::Invalid("no máximo 40 passos".into()));
    }
    let steps = serde_json::to_string(&s.steps)?;
    let lineups = serde_json::to_string(&s.lineup_ids.clone().unwrap_or_default())?;
    let id = state.db.with(|c| match s.id {
        Some(id) => {
            let n = c.execute(
                "UPDATE strategies SET side=?1, site=?2, title=?3, description=?4, steps=?5, lineup_ids=?6, author=?7,
                   updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?8 AND origin <> 'builtin'",
                params![s.side, s.site, title, s.description, steps, lineups, s.author, id],
            )?;
            if n == 0 {
                return Err(AppError::Invalid("modelos embutidos não podem ser editados; duplique para personalizar".into()));
            }
            Ok(id)
        }
        None => {
            c.execute(
                "INSERT INTO strategies (map_id, side, site, title, description, steps, lineup_ids, origin, author)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,'user',?8)",
                params![s.map_id, s.side, s.site, title, s.description, steps, lineups, s.author],
            )?;
            Ok(c.last_insert_rowid())
        }
    })?;
    if s.id.is_none() {
        activity(&state.db, "strategy_created", json!({ "id": id, "map": s.map_id }));
    }
    Ok(id)
}

#[tauri::command(async)]
pub fn strategy_delete(state: S<'_>, id: i64) -> AppResult<()> {
    state.db.with(|c| {
        c.execute("DELETE FROM strategies WHERE id = ?1 AND origin <> 'builtin'", [id])?;
        c.execute("DELETE FROM favorites WHERE entity_type = 'strategy' AND entity_id = ?1", [id])?;
        Ok(())
    })
}

/// Compartilhar: exporta estratégias (e os lineups citados) num JSON portátil.
#[tauri::command(async)]
pub fn strategies_export(state: S<'_>, ids: Vec<i64>, path: String) -> AppResult<usize> {
    let mut strategies = Vec::new();
    let mut lineups = Vec::new();
    for id in ids {
        if let Some(s) = state.db.query_one_json(
            "SELECT map_id, side, site, title, description, steps, lineup_ids, author FROM strategies WHERE id = ?1",
            [id],
        )? {
            for lid in s["lineupIds"].as_array().into_iter().flatten().filter_map(Value::as_i64) {
                if let Some(l) = state.db.query_one_json(
                    "SELECT id, map_id, utility_type, side, site, title, from_x, from_y, to_x, to_y, throw_type, instructions
                     FROM utility_lineups WHERE id = ?1",
                    [lid],
                )? {
                    lineups.push(l);
                }
            }
            strategies.push(s);
        }
    }
    let n = strategies.len();
    let doc = json!({ "format": "cs2-companion-strategies", "version": 1, "strategies": strategies, "lineups": lineups });
    std::fs::write(&path, serde_json::to_string_pretty(&doc)?)?;
    Ok(n)
}

#[tauri::command(async)]
pub fn strategies_import(state: S<'_>, path: String) -> AppResult<usize> {
    let doc: Value = serde_json::from_str(&std::fs::read_to_string(&path)?)?;
    if doc["format"] != "cs2-companion-strategies" {
        return Err(AppError::Invalid("arquivo não é um pacote de estratégias do CS2 Companion".into()));
    }
    let maps: Vec<String> = state.db.with(|c| {
        let mut st = c.prepare("SELECT id FROM maps")?;
        let rows = st.query_map([], |r| r.get(0))?;
        Ok(rows.collect::<Result<_, _>>()?)
    })?;
    state.db.tx(|tx| {
        let mut id_map = std::collections::HashMap::new();
        for l in doc["lineups"].as_array().into_iter().flatten() {
            let map = l["mapId"].as_str().unwrap_or_default();
            let side = l["side"].as_str().unwrap_or_default();
            let ut = l["utilityType"].as_str().unwrap_or_default();
            if !maps.iter().any(|m| m == map) || check_side_site(side, l["site"].as_str()).is_err() || !["smoke", "flash", "molotov", "he"].contains(&ut) {
                continue;
            }
            let xy = |k: &str| l[k].as_f64().filter(|v| (0.0..=1.0).contains(v));
            tx.execute(
                "INSERT INTO utility_lineups (map_id, utility_type, side, site, title, from_x, from_y, to_x, to_y, throw_type, instructions, origin)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'imported')",
                params![map, ut, side, l["site"].as_str(), l["title"].as_str().unwrap_or("Lineup"), xy("fromX"), xy("fromY"), xy("toX"), xy("toY"),
                    l["throwType"].as_str(), l["instructions"].as_str()],
            )?;
            if let Some(old) = l["id"].as_i64() {
                id_map.insert(old, tx.last_insert_rowid());
            }
        }
        let mut n = 0;
        for s in doc["strategies"].as_array().into_iter().flatten() {
            let map = s["mapId"].as_str().unwrap_or_default();
            let side = s["side"].as_str().unwrap_or_default();
            if !maps.iter().any(|m| m == map) || check_side_site(side, s["site"].as_str()).is_err() {
                continue;
            }
            let steps: Vec<String> = s["steps"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(str::to_owned)).take(40).collect();
            let lineup_ids: Vec<i64> = s["lineupIds"].as_array().into_iter().flatten().filter_map(Value::as_i64).filter_map(|o| id_map.get(&o).copied()).collect();
            tx.execute(
                "INSERT INTO strategies (map_id, side, site, title, description, steps, lineup_ids, origin, author)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,'imported',?8)",
                params![map, side, s["site"].as_str(), s["title"].as_str().unwrap_or("Estratégia importada"), s["description"].as_str(),
                    serde_json::to_string(&steps)?, serde_json::to_string(&lineup_ids)?, s["author"].as_str()],
            )?;
            n += 1;
        }
        Ok(n)
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn base64_matches_reference() {
        assert_eq!(super::base64(b""), "");
        assert_eq!(super::base64(b"f"), "Zg==");
        assert_eq!(super::base64(b"fo"), "Zm8=");
        assert_eq!(super::base64(b"foobar"), "Zm9vYmFy");
    }
}
