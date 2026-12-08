//! Registro de toda alteração feita fora do app (arquivos do CS2, Windows) para permitir desfazer.

use std::fs;
use std::path::Path;

use rusqlite::OptionalExtension;
use serde_json::Value;

use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::util::sha256_hex;

/// Marca usada em `before_value` quando o arquivo/valor não existia antes.
pub const ABSENT: &str = "__absent__";

pub fn record(
    db: &Database,
    kind: &str,
    target: &str,
    description: &str,
    before: Option<&str>,
    after: Option<&str>,
    profile_id: Option<i64>,
) -> AppResult<i64> {
    db.with(|c| {
        c.execute(
            "INSERT INTO applied_changes (kind, target, description, before_value, after_value, profile_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            (kind, target, description, before, after, profile_id),
        )?;
        Ok(c.last_insert_rowid())
    })
}

/// Grava um arquivo guardando antes o conteúdo anterior em `config_snapshots`.
pub fn write_file_with_backup(db: &Database, kind: &str, path: &Path, content: &str, description: &str) -> AppResult<i64> {
    let target = path.to_string_lossy().to_string();
    let previous = fs::read(path).ok();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let before_marker = if previous.is_some() { "snapshot" } else { ABSENT };
    let change_id = record(db, kind, &target, description, Some(before_marker), Some(content), None)?;
    if let Some(bytes) = &previous {
        db.with(|c| {
            c.execute(
                "INSERT INTO config_snapshots (change_id, file_path, content, sha256) VALUES (?1, ?2, ?3, ?4)",
                (change_id, &target, bytes, sha256_hex(bytes)),
            )?;
            Ok(())
        })?;
    }
    if let Err(e) = fs::write(path, content) {
        // não deixa um registro de alteração que não aconteceu
        db.with(|c| {
            c.execute("DELETE FROM applied_changes WHERE id = ?1", [change_id])?;
            Ok(())
        })?;
        return Err(e.into());
    }
    Ok(change_id)
}

pub struct ChangeRow {
    pub id: i64,
    pub kind: String,
    pub target: String,
    pub before: Option<String>,
    pub reverted: bool,
}

pub fn get(db: &Database, id: i64) -> AppResult<ChangeRow> {
    db.with(|c| {
        c.query_row(
            "SELECT id, kind, target, before_value, reverted_at IS NOT NULL FROM applied_changes WHERE id = ?1",
            [id],
            |r| Ok(ChangeRow { id: r.get(0)?, kind: r.get(1)?, target: r.get(2)?, before: r.get(3)?, reverted: r.get(4)? }),
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("alteração {id} não encontrada")))
    })
}

/// Restaura um arquivo ao estado anterior (snapshot) ou o remove se não existia.
pub fn revert_file(db: &Database, change: &ChangeRow) -> AppResult<()> {
    let path = Path::new(&change.target);
    if change.before.as_deref() == Some(ABSENT) {
        if path.exists() {
            fs::remove_file(path)?;
        }
    } else {
        let bytes: Vec<u8> = db.with(|c| {
            Ok(c.query_row(
                "SELECT content FROM config_snapshots WHERE change_id = ?1 ORDER BY id DESC LIMIT 1",
                [change.id],
                |r| r.get(0),
            )?)
        })?;
        fs::write(path, bytes)?;
    }
    Ok(())
}

pub fn mark_reverted(db: &Database, id: i64) -> AppResult<()> {
    db.with(|c| {
        c.execute(
            "UPDATE applied_changes SET reverted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1",
            [id],
        )?;
        Ok(())
    })
}

pub fn list(db: &Database, limit: i64) -> AppResult<Vec<Value>> {
    db.query_json(
        "SELECT id, kind, target, description, before_value, after_value, profile_id, applied_at, reverted_at
         FROM applied_changes ORDER BY id DESC LIMIT ?1",
        [limit],
    )
}
