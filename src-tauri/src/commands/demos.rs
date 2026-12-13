//! Demos (.dem) do CS2. A leitura e a análise rodam na UI (demoparser2 em WASM, o mesmo do site);
//! aqui ficam só o acesso ao arquivo e a gravação do resultado. Cada partida vem da demo oficial,
//! então entra como `verified` com fonte `demo` e o hash do arquivo como referência.

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{activity, S};
use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::native::cs2;
use crate::util::now_iso;

/// Cabeçalho de toda demo do CS2.
const MAGIC: &[u8; 8] = b"PBDEMS2\0";
/// Uma demo competitiva tem de 50 a 400 MB; acima disso não é demo de partida.
const MAX_BYTES: u64 = 1_500 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoFile {
    path: PathBuf,
    name: String,
    size: u64,
    modified_at: Option<String>,
    imported: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoFolder {
    dir: Option<PathBuf>,
    files: Vec<DemoFile>,
}

fn is_dem(p: &Path) -> bool {
    p.extension().is_some_and(|e| e.eq_ignore_ascii_case("dem"))
}

fn iso(t: std::time::SystemTime) -> Option<String> {
    let secs = t.duration_since(UNIX_EPOCH).ok()?.as_secs() as i64;
    chrono::DateTime::from_timestamp(secs, 0).map(|d| d.format("%Y-%m-%dT%H:%M:%SZ").to_string())
}

fn already_imported(db: &Database, name: &str, size: u64) -> AppResult<bool> {
    db.with(|c| {
        Ok(c
            .query_row(
                "SELECT 1 FROM matches WHERE source_id = 'demo'
                   AND json_extract(raw, '$.file.name') = ?1 AND json_extract(raw, '$.file.size') = ?2 LIMIT 1",
                params![name, size as i64],
                |_| Ok(()),
            )
            .optional()?
            .is_some())
    })
}

/// Lista as demos baixadas pelo CS2 (game/csgo/replays), mais recentes primeiro.
#[tauri::command(async)]
pub fn demo_list(state: S<'_>) -> AppResult<DemoFolder> {
    let Ok(install) = cs2::require_install() else {
        return Ok(DemoFolder { dir: None, files: vec![] });
    };
    let dir = install.install_path.join("game").join("csgo").join("replays");
    let mut files = vec![];
    if let Ok(entries) = fs::read_dir(&dir) {
        for e in entries.flatten() {
            let path = e.path();
            let Ok(meta) = e.metadata() else { continue };
            if !meta.is_file() || !is_dem(&path) {
                continue;
            }
            let name = e.file_name().to_string_lossy().into_owned();
            let imported = already_imported(&state.db, &name, meta.len())?;
            files.push(DemoFile { path, name, size: meta.len(), modified_at: meta.modified().ok().and_then(iso), imported });
        }
    }
    files.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
    Ok(DemoFolder { dir: Some(dir), files })
}

/// Lê uma demo para a análise na UI. Só aceita arquivos .dem com o cabeçalho do CS2.
#[tauri::command(async)]
pub fn demo_read(path: PathBuf) -> AppResult<tauri::ipc::Response> {
    if !is_dem(&path) {
        return Err(AppError::Invalid("Escolha um arquivo .dem do CS2.".into()));
    }
    let meta = fs::metadata(&path)?;
    if !meta.is_file() || meta.len() > MAX_BYTES {
        return Err(AppError::Invalid("Arquivo grande demais para ser uma demo de partida.".into()));
    }
    let mut f = fs::File::open(&path)?;
    let mut head = [0u8; 8];
    f.read_exact(&mut head).map_err(|_| AppError::Invalid("O arquivo não é uma demo do CS2.".into()))?;
    if &head != MAGIC {
        return Err(AppError::Invalid(
            "O arquivo não é uma demo do CS2 (FACEIT entrega .dem compactado: descompacte antes).".into(),
        ));
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    bytes.extend_from_slice(&head);
    f.read_to_end(&mut bytes)?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoImport {
    /// sha256 do arquivo, em hexadecimal
    sha256: String,
    /// steamid64 do usuário dentro da partida
    me: String,
    /// Arquivo analisado: nome, tamanho e data vêm dele, não da UI.
    path: PathBuf,
    /// Se o perfil ainda não tem conta Steam, grava esta.
    remember_me: Option<bool>,
    /// Importada pela vigia da pasta de replays (gera notificação).
    auto: Option<bool>,
    analysis: Value,
}

/// O que a partida guarda do arquivo. A data da partida é a data de modificação da demo.
pub struct FileMeta {
    name: String,
    size: u64,
    played_at: String,
}

impl FileMeta {
    fn of(path: &Path) -> AppResult<Self> {
        let meta = fs::metadata(path)?;
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let played_at = meta.modified().ok().and_then(iso).unwrap_or_else(now_iso);
        Ok(Self { name, size: meta.len(), played_at })
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    id: i64,
    duplicate: bool,
    /// Partida do GSI substituída por esta (mesma partida, agora com a análise completa).
    replaced_gsi: Option<i64>,
}

fn int(v: &Value, k: &str) -> AppResult<i64> {
    v[k].as_i64().filter(|n| (0..=10_000).contains(n)).ok_or_else(|| AppError::Invalid(format!("análise sem o campo {k}")))
}

/// Grava a análise de uma demo como partida do usuário.
pub fn import(db: &Database, d: &DemoImport, file: &FileMeta) -> AppResult<ImportResult> {
    if d.sha256.len() != 64 || !d.sha256.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::Invalid("hash da demo inválido".into()));
    }
    let a = &d.analysis;
    let map = a["map"].as_str().filter(|m| !m.is_empty() && m.len() < 64).ok_or_else(|| AppError::Invalid("análise sem mapa".into()))?;
    let rounds = a["rounds"].as_array().map(|r| r.len() as i64).unwrap_or(0);
    if rounds == 0 {
        return Err(AppError::Invalid("A demo não tem rounds completos.".into()));
    }
    let players = a["players"].as_array().ok_or_else(|| AppError::Invalid("análise sem jogadores".into()))?;
    let me = players
        .iter()
        .find(|p| p["steamid"].as_str() == Some(d.me.as_str()))
        .ok_or_else(|| AppError::Invalid("Você não aparece nesta partida.".into()))?;
    let team = me["team"].as_str().unwrap_or("");
    let (own, enemy) = match team {
        "A" => (int(&a["score"], "A")?, int(&a["score"], "B")?),
        "B" => (int(&a["score"], "B")?, int(&a["score"], "A")?),
        _ => return Err(AppError::Invalid("time do jogador desconhecido".into())),
    };
    let result = match own.cmp(&enemy) {
        std::cmp::Ordering::Greater => "win",
        std::cmp::Ordering::Less => "loss",
        std::cmp::Ordering::Equal => "tie",
    };
    let mode = match a["matchType"].as_str() {
        Some("valve") => "valve",
        Some("faceit") => "faceit",
        _ => "other",
    };
    let raw = json!({ "file": { "name": file.name, "size": file.size }, "me": d.me, "analysis": a });
    let now = now_iso();
    db.with(|c| {
        if let Some(id) = c
            .query_row("SELECT id FROM matches WHERE source_id = 'demo' AND source_ref = ?1", [&d.sha256], |r| r.get::<_, i64>(0))
            .optional()?
        {
            // Mesma demo de novo: guarda a análise atual (versões novas do app extraem mais dados, ex. o feed de abates).
            c.execute("UPDATE matches SET raw = ?1 WHERE id = ?2", params![raw.to_string(), id])?;
            return Ok(ImportResult { id, duplicate: true, replaced_gsi: None });
        }
        // A mesma partida pode já ter vindo do GSI: mesmo mapa, placar e K/D do usuário. A demo traz a
        // análise completa, então substitui a linha do GSI e herda a data real (a do arquivo é a do download).
        let (kills, deaths) = (int(me, "kills")?, int(me, "deaths")?);
        let gsi: Option<(i64, String)> = c
            .query_row(
                "SELECT id, played_at FROM matches WHERE source_id = 'gsi' AND map_name = ?1 AND score_own = ?2 AND score_enemy = ?3
                   AND kills = ?4 AND deaths = ?5 AND played_at <= ?6 ORDER BY played_at DESC LIMIT 1",
                params![map, own, enemy, kills, deaths, file.played_at],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let played_at = gsi.as_ref().map_or(file.played_at.as_str(), |g| g.1.as_str());
        c.execute(
            "INSERT INTO matches (source_id, source_ref, content_hash, fetched_at, verified_at, map_name, game_mode, played_at,
               result, score_own, score_enemy, kills, deaths, assists, damage, rounds, headshot_kills, reliability, raw)
             VALUES ('demo', ?1, ?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'verified', ?15)",
            params![
                d.sha256, now, map, mode, played_at, result, own, enemy,
                kills, deaths, int(me, "assists")?, int(me, "damage")?, rounds, int(me, "headshots")?,
                raw.to_string()
            ],
        )?;
        let id = c.last_insert_rowid();
        if let Some((gsi_id, _)) = &gsi {
            c.execute("DELETE FROM matches WHERE id = ?1", [gsi_id])?;
        }
        if d.auto == Some(true) {
            c.execute(
                "INSERT INTO notifications (level, category, title, body, link) VALUES ('success', 'matches', ?1, ?2, '/analytics')",
                params![
                    format!("Demo importada: {} {own}:{enemy}", map.trim_start_matches("de_")),
                    format!("{kills}/{deaths} · placar dos 10 jogadores, rounds e clutches em Partidas.")
                ],
            )?;
        }
        if d.remember_me == Some(true) && d.me.len() == 17 && d.me.starts_with("7656119") {
            c.execute("UPDATE user_profile SET steam_id64 = ?1, updated_at = ?2 WHERE id = 1 AND steam_id64 IS NULL", params![d.me, now])?;
        }
        Ok(ImportResult { id, duplicate: false, replaced_gsi: gsi.map(|g| g.0) })
    })
}

#[tauri::command(async)]
pub fn demo_import(state: S<'_>, input: DemoImport) -> AppResult<ImportResult> {
    if !is_dem(&input.path) {
        return Err(AppError::Invalid("Escolha um arquivo .dem do CS2.".into()));
    }
    let r = import(&state.db, &input, &FileMeta::of(&input.path)?)?;
    if !r.duplicate {
        activity(&state.db, "match_added", json!({ "id": r.id, "map": input.analysis["map"], "source": "demo" }));
    }
    Ok(r)
}

/// Partida com a análise completa (placar dos 10 jogadores, rounds). Só existe para demos.
#[tauri::command(async)]
pub fn match_detail(state: S<'_>, id: i64) -> AppResult<Value> {
    let row = state
        .db
        .query_one_json(
            "SELECT m.id, m.map_name, m.played_at, m.result, m.score_own, m.score_enemy, m.game_mode, m.source_name,
                    m.effective_reliability, m.raw
             FROM v_matches m WHERE m.id = ?1",
            [id],
        )?
        .ok_or_else(|| AppError::NotFound("Partida não encontrada.".into()))?;
    Ok(row)
}

/// Partidas importadas de demo com a análise completa, da mais antiga para a mais recente.
#[tauri::command(async)]
pub fn demo_history(state: S<'_>, map: Option<String>, from: Option<String>) -> AppResult<Vec<Value>> {
    state.db.query_json(
        "SELECT id, map_name, played_at, result, game_mode, raw FROM matches
          WHERE source_id = 'demo' AND raw IS NOT NULL AND (?1 IS NULL OR map_name = ?1) AND (?2 IS NULL OR played_at >= ?2)
          ORDER BY played_at ASC LIMIT 500",
        params![map, from],
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(me: &str) -> DemoImport {
        DemoImport {
            sha256: "a".repeat(64),
            me: me.into(),
            path: PathBuf::from("match.dem"),
            remember_me: Some(true),
            auto: None,
            analysis: json!({
                "map": "de_mirage", "matchType": "valve",
                "rounds": [{ "n": 1 }, { "n": 2 }, { "n": 3 }],
                "score": { "A": 1, "B": 2 },
                "players": [
                    { "steamid": "76561190000000001", "team": "A", "kills": 5, "deaths": 2, "assists": 1, "damage": 400, "headshots": 3 },
                    { "steamid": "76561190000000002", "team": "B", "kills": 2, "deaths": 5, "assists": 0, "damage": 200, "headshots": 1 }
                ]
            }),
        }
    }

    fn import_s(db: &Database, d: &DemoImport) -> AppResult<ImportResult> {
        import(db, d, &file())
    }

    fn file() -> FileMeta {
        FileMeta { name: "match.dem".into(), size: 123, played_at: "2026-11-20T20:00:00Z".into() }
    }

    #[test]
    fn imports_once_with_user_stats_and_result() {
        let db = Database::open_in_memory().unwrap();
        let r = import_s(&db, &sample("76561190000000001")).unwrap();
        assert!(!r.duplicate);
        let mut newer = sample("76561190000000001");
        newer.analysis["server"] = json!("reanalisada");
        let again = import_s(&db, &newer).unwrap();
        assert!(again.duplicate && again.id == r.id);
        let h = db.query_json("SELECT raw FROM matches WHERE source_id = 'demo'", []).unwrap();
        assert_eq!(h.len(), 1);
        assert_eq!(h[0]["raw"]["analysis"]["server"], "reanalisada", "importar de novo guarda a análise nova");
        let m = db
            .query_one_json("SELECT result, score_own, score_enemy, kills, rounds, adr, effective_reliability FROM v_matches WHERE id = ?1", [r.id])
            .unwrap()
            .unwrap();
        assert_eq!(m["result"], "loss");
        assert_eq!(m["scoreOwn"], 1);
        assert_eq!(m["scoreEnemy"], 2);
        assert_eq!(m["kills"], 5);
        assert_eq!(m["rounds"], 3);
        assert_eq!(m["effectiveReliability"], "verified");
        assert!(already_imported(&db, "match.dem", 123).unwrap());
        assert!(!already_imported(&db, "match.dem", 124).unwrap());
        let p = db.query_one_json("SELECT steam_id64 FROM user_profile", []).unwrap().unwrap();
        assert_eq!(p["steamId64"], "76561190000000001");
    }

    #[test]
    fn replaces_the_same_match_recorded_by_gsi() {
        let db = Database::open_in_memory().unwrap();
        db.with(|c| {
            c.execute_batch(
                "INSERT INTO matches (source_id, source_ref, verified_at, reliability, map_name, played_at, score_own, score_enemy, kills, deaths) VALUES
                   ('gsi', 'x', '2026-11-20T19:00:00Z', 'verified', 'de_mirage', '2026-11-20T18:10:00Z', 1, 2, 5, 2),
                   ('gsi', 'y', '2026-11-20T19:00:00Z', 'verified', 'de_mirage', '2026-11-19T18:10:00Z', 1, 2, 9, 9);",
            )?;
            Ok(())
        })
        .unwrap();
        let mut d = sample("76561190000000001");
        d.auto = Some(true);
        let r = import_s(&db, &d).unwrap();
        assert!(r.replaced_gsi.is_some());
        let rows = db.query_json("SELECT source_id, played_at FROM matches ORDER BY id", []).unwrap();
        assert_eq!(rows.len(), 2, "a partida do GSI com o mesmo K/D sai; a outra fica");
        let demo = rows.iter().find(|m| m["sourceId"] == "demo").unwrap();
        assert_eq!(demo["playedAt"], "2026-11-20T18:10:00Z", "herda a data real do GSI");
        let n = db.query_json("SELECT title FROM notifications WHERE category = 'matches'", []).unwrap();
        assert_eq!(n.len(), 1);
    }

    #[test]
    fn rejects_player_not_in_match_and_bad_input() {
        let db = Database::open_in_memory().unwrap();
        assert!(import_s(&db, &sample("76561190000000009")).is_err());
        let mut bad = sample("76561190000000001");
        bad.sha256 = "zz".into();
        assert!(import_s(&db, &bad).is_err());
        let mut no_rounds = sample("76561190000000001");
        no_rounds.analysis["rounds"] = json!([]);
        assert!(import_s(&db, &no_rounds).is_err());
    }
}
