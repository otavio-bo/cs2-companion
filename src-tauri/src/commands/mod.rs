//! Comandos expostos à UI. Finos: validam a entrada e delegam a db/native/datasync.
//! Todos usam `#[tauri::command(async)]` (ou são `async`) para nunca bloquear a thread da janela.

pub mod cs2;
pub mod datasync;
pub mod maps;
pub mod matches;
pub mod optimizer;
pub mod pro;
pub mod profile;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::State;

use crate::db::{self, settings, Database};
use crate::error::{AppError, AppResult};
use crate::http::Http;
use crate::native::{gsi, hardware::HwMonitor};

/// Estado compartilhado do app.
pub struct AppState {
    pub db: Database,
    pub http: Http,
    pub hw: Arc<HwMonitor>,
    pub gsi: gsi::Shared,
    pub data_dir: PathBuf,
}

pub type S<'a> = State<'a, AppState>;

/// Registra um evento no histórico de atividade (perfil).
pub fn activity(db: &Database, kind: &str, payload: Value) {
    let _ = db.with(|c| {
        c.execute("INSERT INTO activity_log (type, payload) VALUES (?1, ?2)", (kind, payload.to_string()))?;
        Ok(())
    });
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    name: String,
    version: String,
    db_path: String,
    data_dir: String,
    schema_version: i64,
}

#[tauri::command(async)]
pub fn app_info(app: tauri::AppHandle, state: S<'_>) -> AppResult<AppInfo> {
    let pkg = app.package_info();
    Ok(AppInfo {
        name: pkg.name.clone(),
        version: pkg.version.to_string(),
        db_path: state.db.path().display().to_string(),
        data_dir: state.data_dir.display().to_string(),
        schema_version: state.db.schema_version()?,
    })
}

// ───────────────────────────── Configurações ─────────────────────────────

/// Prefixos de chave que a UI pode gravar. Chaves de API nunca ficam aqui (vão para o Cofre do Windows).
const SETTING_PREFIXES: &[&str] = &["ui.", "dashboard.", "datasync.", "hardware.", "faceit.", "notifications.", "analytics.", "cs2.", "updates."];

#[tauri::command(async)]
pub fn get_settings(state: S<'_>) -> AppResult<Map<String, Value>> {
    state.db.with(|c| {
        let mut stmt = c.prepare("SELECT key, value FROM app_settings")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        let mut out = Map::new();
        for row in rows {
            let (k, v) = row?;
            out.insert(k, serde_json::from_str(&v)?);
        }
        Ok(out)
    })
}

pub fn validate_setting(key: &str, value: &Value) -> AppResult<()> {
    if !SETTING_PREFIXES.iter().any(|p| key.starts_with(p)) || key.len() > 64 {
        return Err(AppError::Invalid(format!("configuração desconhecida: {key}")));
    }
    let bad = |m: &str| Err(AppError::Invalid(m.into()));
    match key {
        "datasync.community_feed_repo" => match value.as_str() {
            Some(r) if crate::datasync::adapters::community_feed::valid_repo(r) => Ok(()),
            _ => bad("Use o formato dono/nome (ex.: minha-org/cs2-feed)."),
        },
        "hardware.sample_interval_s" => match value.as_u64() {
            Some(1..=60) => Ok(()),
            _ => bad("O intervalo deve ficar entre 1 e 60 segundos."),
        },
        "hardware.retention_days" => match value.as_u64() {
            Some(1..=90) => Ok(()),
            _ => bad("A retenção deve ficar entre 1 e 90 dias."),
        },
        "updates.auto_check" | "updates.auto_install" => match value.as_bool() {
            Some(_) => Ok(()),
            _ => bad("Use verdadeiro ou falso."),
        },
        "cs2.gsi_port" => match value.as_u64() {
            Some(1024..=65535) => Ok(()),
            _ => bad("Porta inválida (1024–65535)."),
        },
        _ => Ok(()),
    }
}

#[tauri::command(async)]
pub fn set_setting(state: S<'_>, key: String, value: Value) -> AppResult<()> {
    validate_setting(&key, &value)?;
    settings::set(&state.db, &key, &value)
}

// ───────────────────────────── Notificações e atividade ─────────────────────────────

#[tauri::command(async)]
pub fn list_notifications(state: S<'_>, unread_only: Option<bool>) -> AppResult<Vec<Value>> {
    let sql = if unread_only.unwrap_or(false) {
        "SELECT * FROM notifications WHERE read_at IS NULL ORDER BY id DESC LIMIT 100"
    } else {
        "SELECT * FROM notifications ORDER BY id DESC LIMIT 100"
    };
    state.db.query_json(sql, [])
}

#[tauri::command(async)]
pub fn mark_notifications_read(state: S<'_>, id: Option<i64>) -> AppResult<()> {
    state.db.with(|c| {
        match id {
            Some(id) => c.execute("UPDATE notifications SET read_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1", [id])?,
            None => c.execute("UPDATE notifications SET read_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE read_at IS NULL", [])?,
        };
        Ok(())
    })
}

#[tauri::command(async)]
pub fn clear_notifications(state: S<'_>) -> AppResult<()> {
    state.db.with(|c| {
        c.execute("DELETE FROM notifications WHERE read_at IS NOT NULL", [])?;
        Ok(())
    })
}

#[tauri::command(async)]
pub fn list_activity(state: S<'_>, limit: Option<i64>) -> AppResult<Vec<Value>> {
    state.db.query_json("SELECT * FROM activity_log ORDER BY id DESC LIMIT ?1", [limit.unwrap_or(50).clamp(1, 500)])
}

// ───────────────────────────── Backup ─────────────────────────────

pub const RESTORE_FILE: &str = "companion.db.restore";

/// Cópia consistente do banco (VACUUM INTO) no caminho escolhido pelo usuário.
#[tauri::command(async)]
pub fn backup_database(state: S<'_>, path: String) -> AppResult<String> {
    let p = Path::new(&path);
    if p.exists() {
        std::fs::remove_file(p)?;
    }
    state.db.with(|c| {
        c.execute("VACUUM INTO ?1", [&path])?;
        Ok(())
    })?;
    activity(&state.db, "backup_created", json!({ "path": path }));
    Ok(path)
}

/// Valida um backup e o agenda para ser restaurado na próxima abertura do app.
#[tauri::command(async)]
pub fn restore_database(state: S<'_>, path: String) -> AppResult<()> {
    let conn = rusqlite::Connection::open_with_flags(&path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|_| AppError::Invalid("o arquivo não é um banco SQLite".into()))?;
    let has_tables: bool = conn
        .query_row("SELECT count(*) = 2 FROM sqlite_master WHERE name IN ('app_settings','data_sources')", [], |r| r.get(0))
        .unwrap_or(false);
    if !has_tables {
        return Err(AppError::Invalid("o arquivo não é um backup do CS2 Companion".into()));
    }
    let version: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    if version > db::MIGRATIONS.len() as i64 {
        return Err(AppError::Invalid("este backup é de uma versão mais nova do app".into()));
    }
    drop(conn);
    std::fs::copy(&path, state.data_dir.join(RESTORE_FILE))?;
    Ok(())
}

/// Aplica um backup agendado antes de abrir o banco (o atual vira companion.db.bak).
pub fn apply_pending_restore(dir: &Path) -> std::io::Result<()> {
    let pending = dir.join(RESTORE_FILE);
    if pending.exists() {
        let current = dir.join("companion.db");
        if current.exists() {
            std::fs::rename(&current, dir.join("companion.db.bak"))?;
        }
        for ext in ["-wal", "-shm"] {
            let _ = std::fs::remove_file(dir.join(format!("companion.db{ext}")));
        }
        std::fs::rename(&pending, &current)?;
    }
    Ok(())
}

// ───────────────────────────── Favoritos ─────────────────────────────

const FAVORITE_TYPES: &[&str] = &["pro_player", "crosshair", "strategy", "lineup", "game"];

#[tauri::command(async)]
pub fn toggle_favorite(state: S<'_>, entity_type: String, entity_id: i64) -> AppResult<bool> {
    if !FAVORITE_TYPES.contains(&entity_type.as_str()) {
        return Err(AppError::Invalid("tipo de favorito inválido".into()));
    }
    state.db.with(|c| {
        let removed = c.execute("DELETE FROM favorites WHERE entity_type = ?1 AND entity_id = ?2", (&entity_type, entity_id))?;
        if removed == 0 {
            c.execute("INSERT INTO favorites (entity_type, entity_id) VALUES (?1, ?2)", (&entity_type, entity_id))?;
        }
        Ok(removed == 0)
    })
}

#[tauri::command(async)]
pub fn list_favorites(state: S<'_>) -> AppResult<Vec<Value>> {
    state.db.query_json("SELECT entity_type, entity_id, created_at FROM favorites ORDER BY created_at DESC", [])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_allowlist() {
        assert!(validate_setting("ui.theme", &json!("dark")).is_ok());
        assert!(validate_setting("secrets.steam", &json!("x")).is_err());
        assert!(validate_setting("datasync.community_feed_repo", &json!("org/repo")).is_ok());
        assert!(validate_setting("datasync.community_feed_repo", &json!("../etc")).is_err());
        assert!(validate_setting("hardware.sample_interval_s", &json!(0)).is_err());
    }

    #[test]
    fn restore_swaps_files() {
        let dir = std::env::temp_dir().join(format!("cs2c-restore-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("companion.db"), b"old").unwrap();
        std::fs::write(dir.join(RESTORE_FILE), b"new").unwrap();
        apply_pending_restore(&dir).unwrap();
        assert_eq!(std::fs::read(dir.join("companion.db")).unwrap(), b"new");
        assert_eq!(std::fs::read(dir.join("companion.db.bak")).unwrap(), b"old");
        assert!(!dir.join(RESTORE_FILE).exists());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
