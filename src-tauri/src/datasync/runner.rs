//! Executa sincronizações (manual, na abertura ou agendada), registra `sync_runs` e o status da fonte.

use std::collections::HashSet;
use std::sync::Mutex;
use std::time::Duration;

use rusqlite::params;
use tauri::{AppHandle, Emitter};

use super::{adapters, schedule, SyncContext, SyncReport, Trigger};
use crate::db::{settings, Database};
use crate::error::{AppError, AppResult};
use crate::http::Http;
use crate::util::now_iso;

static RUNNING: Mutex<Option<HashSet<String>>> = Mutex::new(None);

struct RunGuard(String);

impl RunGuard {
    fn acquire(id: &str) -> Option<Self> {
        let mut g = RUNNING.lock().ok()?;
        let set = g.get_or_insert_with(HashSet::new);
        set.insert(id.to_string()).then(|| RunGuard(id.to_string()))
    }
}

impl Drop for RunGuard {
    fn drop(&mut self) {
        if let Ok(mut g) = RUNNING.lock() {
            if let Some(set) = g.as_mut() {
                set.remove(&self.0);
            }
        }
    }
}

pub fn notify(db: &Database, level: &str, title: &str, body: &str, link: Option<&str>) -> AppResult<()> {
    db.with(|c| {
        c.execute(
            "INSERT INTO notifications (level, category, title, body, link) VALUES (?1, 'datasync', ?2, ?3, ?4)",
            params![level, title, body, link],
        )?;
        Ok(())
    })
}

pub async fn run_source(app: Option<&AppHandle>, db: &Database, http: &Http, id: &str, trigger: Trigger) -> AppResult<SyncReport> {
    let (name, availability, interval, failures): (String, String, i64, u32) = db.with(|c| {
        Ok(c.query_row(
            "SELECT name, availability, sync_interval_minutes, consecutive_failures FROM data_sources WHERE id = ?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )?)
    })?;
    if !matches!(availability.as_str(), "available" | "requires_key") {
        return Err(AppError::Invalid(format!("{name} não pode ser sincronizada (sem acesso autorizado).")));
    }
    let adapter = adapters::get(id).ok_or_else(|| AppError::Invalid(format!("{name} é uma fonte local e não sincroniza pela internet.")))?;
    if let Err(why) = adapter.ready(db) {
        db.with(|c| {
            c.execute("UPDATE data_sources SET status = 'needs_config', last_error = ?1 WHERE id = ?2", params![why, id])?;
            Ok(())
        })?;
        return Err(AppError::Invalid(why));
    }
    let _guard = RunGuard::acquire(id).ok_or_else(|| AppError::Invalid(format!("{name} já está sincronizando.")))?;

    let run_id = db.with(|c| {
        c.execute("INSERT INTO sync_runs (source_id, trigger) VALUES (?1, ?2)", params![id, trigger.as_str()])?;
        let run = c.last_insert_rowid();
        c.execute("UPDATE data_sources SET status = 'syncing' WHERE id = ?1", [id])?;
        Ok(run)
    })?;
    if let Some(a) = app {
        let _ = a.emit("datasync://changed", id);
    }

    let ctx = SyncContext { run_id, trigger, db: db.clone(), http: http.clone() };
    let result = adapter.sync(&ctx).await;
    let now = now_iso();

    match &result {
        Ok(rep) => {
            let next = schedule::next_delay_minutes(interval, 0);
            db.with(|c| {
                c.execute(
                    "UPDATE sync_runs SET finished_at = ?1, status = 'ok', items_checked = ?2, items_created = ?3,
                       items_updated = ?4, items_unchanged = ?5 WHERE id = ?6",
                    params![now, rep.items_checked, rep.items_created, rep.items_updated, rep.items_unchanged, run_id],
                )?;
                c.execute(
                    "UPDATE data_sources SET status = 'ok', enabled = 1, last_sync_at = ?1, last_success_at = ?1,
                       consecutive_failures = 0, last_error = NULL WHERE id = ?2",
                    params![now, id],
                )?;
                c.execute(schedule::SET_NEXT_SYNC_SQL, params![next, id])?;
                Ok(())
            })?;
            if rep.items_created + rep.items_updated > 0 {
                let mut body = format!("{} novos, {} atualizados.", rep.items_created, rep.items_updated);
                for h in rep.highlights.iter().take(5) {
                    body.push_str("\n• ");
                    body.push_str(h);
                }
                notify(db, "success", &format!("{name}: dados atualizados"), &body, Some("/datasync"))?;
            }
        }
        Err(e) => {
            let fails = failures.saturating_add(1);
            let next = schedule::next_delay_minutes(interval, fails);
            let msg = e.to_string();
            db.with(|c| {
                c.execute(
                    "UPDATE sync_runs SET finished_at = ?1, status = 'error', error = ?2 WHERE id = ?3",
                    params![now, msg, run_id],
                )?;
                c.execute(
                    "UPDATE data_sources SET status = 'error', last_sync_at = ?1, consecutive_failures = ?2, last_error = ?3 WHERE id = ?4",
                    params![now, fails, msg, id],
                )?;
                c.execute(schedule::SET_NEXT_SYNC_SQL, params![next, id])?;
                Ok(())
            })?;
            if (fails == 1 || fails == 3) && settings::get_bool(db, "notifications.sync_errors", true) {
                notify(db, "warning", &format!("{name}: falha na sincronização"), &msg, Some("/datasync"))?;
            }
        }
    }
    if let Some(a) = app {
        let _ = a.emit("datasync://changed", id);
    }
    result
}

/// Laço do agendador: a cada minuto, sincroniza as fontes ativas cujo horário chegou.
pub fn start_scheduler(app: AppHandle, db: Database, http: Http) {
    tauri::async_runtime::spawn(async move {
        let mut first = true;
        loop {
            if settings::get_bool(&db, "datasync.auto", true) {
                let due: Vec<String> = db
                    .with(|c| {
                        let mut stmt = c.prepare(
                            "SELECT id FROM data_sources
                             WHERE enabled = 1 AND availability IN ('available','requires_key') AND kind <> 'local'
                               AND (next_sync_at IS NULL OR next_sync_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')
                                    -- map pool e ranking oficial são conferidos toda vez que o app abre
                                    OR (?1 = 1 AND id IN ('app_content', 'valve_vrs')))",
                        )?;
                        let rows = stmt.query_map([first as i64], |r| r.get(0))?;
                        Ok(rows.collect::<Result<Vec<String>, _>>()?)
                    })
                    .unwrap_or_default();
                for id in due {
                    let trigger = if first { Trigger::Startup } else { Trigger::Scheduled };
                    let _ = run_source(Some(&app), &db, &http, &id, trigger).await;
                }
            }
            first = false;
            tokio::time::sleep(Duration::from_secs(60)).await;
        }
    });
}
