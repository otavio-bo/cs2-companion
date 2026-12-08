//! Central Data Sync: fontes, sincronização manual, histórico, cache e chaves de API.

use serde::Serialize;
use serde_json::{json, Value};

use super::{activity, S};
use crate::datasync::{adapters, runner, SyncReport, Trigger};
use crate::db::sources;
use crate::error::{AppError, AppResult};
use crate::secrets;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceView {
    #[serde(flatten)]
    source: sources::DataSource,
    /// Mensagem do que falta configurar (None = pronta).
    readiness: Option<String>,
    has_adapter: bool,
    record_count: i64,
}

#[tauri::command(async)]
pub fn list_data_sources(state: S<'_>) -> AppResult<Vec<SourceView>> {
    let list = state.db.with(sources::list)?;
    let mut out = Vec::new();
    for s in list {
        let adapter = adapters::get(&s.id);
        let readiness = adapter.as_ref().and_then(|a| a.ready(&state.db).err());
        let record_count: i64 = state.db.with(|c| {
            Ok(c.query_row(
                "SELECT (SELECT count(*) FROM teams WHERE source_id = ?1) + (SELECT count(*) FROM pro_players WHERE source_id = ?1)
                      + (SELECT count(*) FROM pro_player_settings WHERE source_id = ?1) + (SELECT count(*) FROM matches WHERE source_id = ?1)
                      + CASE WHEN ?1 = 'github' THEN (SELECT count(*) FROM community_repos) ELSE 0 END",
                [&s.id],
                |r| r.get(0),
            )?)
        })?;
        out.push(SourceView { has_adapter: adapter.is_some(), readiness, record_count, source: s });
    }
    Ok(out)
}

#[tauri::command(async)]
pub fn source_update(state: S<'_>, id: String, enabled: Option<bool>, interval_minutes: Option<i64>) -> AppResult<()> {
    let availability: String = state
        .db
        .with(|c| Ok(c.query_row("SELECT availability FROM data_sources WHERE id = ?1", [&id], |r| r.get(0))?))?;
    if enabled == Some(true) && matches!(availability.as_str(), "requires_authorization" | "not_available") {
        return Err(AppError::Invalid("esta fonte não pode ser ativada: veja o motivo na ficha da fonte".into()));
    }
    if let Some(m) = interval_minutes {
        if !(15..=60 * 24 * 30).contains(&m) {
            return Err(AppError::Invalid("frequência entre 15 minutos e 30 dias".into()));
        }
    }
    state.db.with(|c| {
        c.execute(
            "UPDATE data_sources SET enabled = coalesce(?1, enabled), sync_interval_minutes = coalesce(?2, sync_interval_minutes),
               status = CASE WHEN ?1 = 0 THEN 'disabled' WHEN ?1 = 1 AND status = 'disabled' THEN 'idle' ELSE status END,
               next_sync_at = CASE WHEN ?2 IS NOT NULL OR ?1 = 1 THEN NULL ELSE next_sync_at END
             WHERE id = ?3",
            rusqlite::params![enabled, interval_minutes, id],
        )?;
        Ok(())
    })
}

#[tauri::command]
pub async fn sync_now(app: tauri::AppHandle, state: S<'_>, id: String) -> AppResult<SyncReport> {
    let (db, http) = (state.db.clone(), state.http.clone());
    let rep = runner::run_source(Some(&app), &db, &http, &id, Trigger::Manual).await?;
    activity(&db, "sync_manual", json!({ "source": id, "created": rep.items_created, "updated": rep.items_updated }));
    Ok(rep)
}

#[tauri::command(async)]
pub fn sync_runs(state: S<'_>, source_id: Option<String>, limit: Option<i64>) -> AppResult<Vec<Value>> {
    state.db.query_json(
        "SELECT r.*, d.name AS source_name FROM sync_runs r JOIN data_sources d ON d.id = r.source_id
         WHERE ?1 IS NULL OR r.source_id = ?1 ORDER BY r.id DESC LIMIT ?2",
        rusqlite::params![source_id, limit.unwrap_or(50).clamp(1, 500)],
    )
}

#[tauri::command(async)]
pub fn field_changes(state: S<'_>, limit: Option<i64>) -> AppResult<Vec<Value>> {
    state.db.query_json(
        "SELECT h.*, d.name AS source_name,
                CASE h.entity_type WHEN 'pro_player' THEN (SELECT nickname FROM pro_players WHERE id = h.entity_id)
                                   WHEN 'pro_player_settings' THEN (SELECT nickname FROM pro_players WHERE id = h.entity_id)
                                   WHEN 'team' THEN (SELECT name FROM teams WHERE id = h.entity_id) END AS entity_name
         FROM field_history h LEFT JOIN data_sources d ON d.id = h.source_id ORDER BY h.id DESC LIMIT ?1",
        [limit.unwrap_or(100).clamp(1, 1000)],
    )
}

#[tauri::command(async)]
pub fn cache_clear(state: S<'_>) -> AppResult<usize> {
    state.db.with(|c| Ok(c.execute("DELETE FROM http_cache", [])?))
}

// ───────────────────────────── Chaves de API (Cofre do Windows) ─────────────────────────────

#[tauri::command(async)]
pub fn secrets_status() -> Value {
    json!(secrets::KNOWN.iter().map(|k| json!({ "name": k, "set": secrets::is_set(k) })).collect::<Vec<_>>())
}

#[tauri::command(async)]
pub fn secret_set(state: S<'_>, name: String, value: String) -> AppResult<()> {
    let v = value.trim();
    if v.len() < 8 || v.len() > 200 || v.chars().any(char::is_whitespace) {
        return Err(AppError::Invalid("chave com formato inválido".into()));
    }
    secrets::set(&name, v)?;
    activity(&state.db, "secret_set", json!({ "name": name })); // o valor nunca é registrado
    Ok(())
}

#[tauri::command(async)]
pub fn secret_delete(name: String) -> AppResult<()> {
    secrets::delete(&name)
}
