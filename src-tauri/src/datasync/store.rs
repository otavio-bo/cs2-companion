//! Gravação com detecção de mudanças: cada campo alterado vira uma linha em `field_history`.

use rusqlite::{params, OptionalExtension, Transaction};

use crate::error::AppResult;

pub fn history(
    tx: &Transaction<'_>,
    entity_type: &str,
    entity_id: i64,
    field: &str,
    old: Option<&str>,
    new: Option<&str>,
    source_id: &str,
    run_id: i64,
) -> AppResult<()> {
    if old == new {
        return Ok(());
    }
    tx.execute(
        "INSERT INTO field_history (entity_type, entity_id, field, old_value, new_value, source_id, sync_run_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![entity_type, entity_id, field, old, new, source_id, (run_id > 0).then_some(run_id)],
    )?;
    Ok(())
}

pub enum Upsert {
    Created(i64),
    Updated(i64),
    Unchanged(i64),
}

impl Upsert {
    pub fn id(&self) -> i64 {
        match self {
            Upsert::Created(i) | Upsert::Updated(i) | Upsert::Unchanged(i) => *i,
        }
    }
}

/// Equipe por (fonte, ref). Atualiza nome e registra histórico.
pub fn upsert_team(tx: &Transaction<'_>, source: &str, source_ref: &str, name: &str, url: &str, now: &str, run_id: i64) -> AppResult<Upsert> {
    let hash = super::content_hash(name);
    let existing: Option<(i64, String, Option<String>)> = tx
        .query_row(
            "SELECT id, name, content_hash FROM teams WHERE source_id = ?1 AND source_ref = ?2",
            [source, source_ref],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    Ok(match existing {
        None => {
            tx.execute(
                "INSERT INTO teams (name, source_id, source_ref, source_url, fetched_at, verified_at, reliability, content_hash)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?5, 'verified', ?6)",
                params![name, source, source_ref, url, now, hash],
            )?;
            Upsert::Created(tx.last_insert_rowid())
        }
        Some((id, old_name, old_hash)) => {
            tx.execute(
                "UPDATE teams SET name = ?1, source_url = ?2, verified_at = ?3, reliability = 'verified', content_hash = ?4 WHERE id = ?5",
                params![name, url, now, hash, id],
            )?;
            if old_hash.as_deref() == Some(hash.as_str()) {
                Upsert::Unchanged(id)
            } else {
                history(tx, "team", id, "name", Some(&old_name), Some(name), source, run_id)?;
                Upsert::Updated(id)
            }
        }
    })
}
