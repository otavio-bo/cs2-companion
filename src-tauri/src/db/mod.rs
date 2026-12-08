//! Conexão SQLite, migrações e utilitários de consulta.

pub mod settings;
pub mod sources;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use rusqlite::types::ValueRef;
use rusqlite::{Connection, Params};
use serde_json::{Map, Value};

use crate::error::{AppError, AppResult};
use crate::util::camel;

/// Migrações embutidas no binário, em ordem. A posição + 1 é a versão (`PRAGMA user_version`).
/// Nunca altere uma migração já publicada: acrescente uma nova.
pub(crate) const MIGRATIONS: &[(&str, &str)] = &[
    ("0001_initial", include_str!("../../migrations/0001_initial.sql")),
    ("0002_rankings_and_maps", include_str!("../../migrations/0002_rankings_and_maps.sql")),
    ("0003_map_pool_and_content", include_str!("../../migrations/0003_map_pool_and_content.sql")),
    ("0004_ranking_only", include_str!("../../migrations/0004_ranking_only.sql")),
];

/// Banco compartilhado entre comandos, agendador, GSI e monitor de hardware.
/// O lock é mantido só durante operações curtas; nunca através de `await`.
#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
    path: PathBuf,
}

impl Database {
    pub fn open(path: &Path) -> AppResult<Self> {
        let mut conn = Connection::open(path)?;
        configure(&conn, true)?;
        migrate(&mut conn)?;
        Ok(Self { conn: Arc::new(Mutex::new(conn)), path: path.to_owned() })
    }

    #[cfg(test)]
    pub fn open_in_memory() -> AppResult<Self> {
        let mut conn = Connection::open_in_memory()?;
        configure(&conn, false)?;
        migrate(&mut conn)?;
        Ok(Self { conn: Arc::new(Mutex::new(conn)), path: PathBuf::from(":memory:") })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn with<T>(&self, f: impl FnOnce(&Connection) -> AppResult<T>) -> AppResult<T> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::Internal("conexão com o banco indisponível".into()))?;
        f(&conn)
    }

    /// Executa `f` dentro de uma transação (commit se Ok, rollback se Err).
    pub fn tx<T>(&self, f: impl FnOnce(&rusqlite::Transaction<'_>) -> AppResult<T>) -> AppResult<T> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| AppError::Internal("conexão com o banco indisponível".into()))?;
        let tx = conn.transaction()?;
        let out = f(&tx)?;
        tx.commit()?;
        Ok(out)
    }

    pub fn schema_version(&self) -> AppResult<i64> {
        self.with(|c| Ok(c.pragma_query_value(None, "user_version", |r| r.get(0))?))
    }

    /// Consulta genérica: cada linha vira um objeto JSON com chaves em camelCase.
    pub fn query_json<P: Params>(&self, sql: &str, params: P) -> AppResult<Vec<Value>> {
        self.with(|c| query_json(c, sql, params))
    }

    pub fn query_one_json<P: Params>(&self, sql: &str, params: P) -> AppResult<Option<Value>> {
        Ok(self.query_json(sql, params)?.into_iter().next())
    }
}

pub fn query_json<P: Params>(c: &Connection, sql: &str, params: P) -> AppResult<Vec<Value>> {
    let mut stmt = c.prepare(sql)?;
    let names: Vec<String> = stmt.column_names().iter().map(|n| camel(n)).collect();
    let mut rows = stmt.query(params)?;
    let mut out = Vec::new();
    while let Some(row) = rows.next()? {
        let mut obj = Map::with_capacity(names.len());
        for (i, name) in names.iter().enumerate() {
            let v = match row.get_ref(i)? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(n) => Value::from(n),
                ValueRef::Real(f) => serde_json::Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null),
                ValueRef::Text(t) => {
                    let s = String::from_utf8_lossy(t).into_owned();
                    // colunas JSON (params, steps, viewmodel…) chegam como objeto/array
                    if (s.starts_with('{') || s.starts_with('[')) && s.len() > 1 {
                        serde_json::from_str(&s).unwrap_or(Value::String(s))
                    } else {
                        Value::String(s)
                    }
                }
                ValueRef::Blob(_) => Value::Null,
            };
            obj.insert(name.clone(), v);
        }
        out.push(Value::Object(obj));
    }
    Ok(out)
}

fn configure(conn: &Connection, wal: bool) -> AppResult<()> {
    if wal {
        let _mode: String = conn.pragma_update_and_check(None, "journal_mode", "WAL", |r| r.get(0))?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
    }
    conn.pragma_update(None, "foreign_keys", true)?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    Ok(())
}

fn migrate(conn: &mut Connection) -> AppResult<()> {
    let current: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    let known = MIGRATIONS.len() as i64;
    if current > known {
        return Err(AppError::Internal(format!(
            "o banco está na versão {current}, mais nova que este app ({known}). Atualize o CS2 Companion."
        )));
    }
    for (index, (name, sql)) in MIGRATIONS.iter().enumerate().skip(current as usize) {
        let version = index as i64 + 1;
        let tx = conn.transaction()?;
        tx.execute_batch(sql)
            .map_err(|e| AppError::Internal(format!("migração {name} falhou: {e}")))?;
        tx.pragma_update(None, "user_version", version)?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn applies_all_migrations() {
        let db = Database::open_in_memory().unwrap();
        assert_eq!(db.schema_version().unwrap(), MIGRATIONS.len() as i64);
    }

    #[test]
    fn migrate_is_idempotent() {
        let db = Database::open_in_memory().unwrap();
        let mut conn = db.conn.lock().unwrap();
        migrate(&mut conn).unwrap();
        let v: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap();
        assert_eq!(v, MIGRATIONS.len() as i64);
    }

    #[test]
    fn refuses_newer_database() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "user_version", 999).unwrap();
        assert!(migrate(&mut conn).is_err());
    }

    #[test]
    fn stale_is_derived_from_verified_at() {
        let db = Database::open_in_memory().unwrap();
        db.with(|c| {
            c.execute_batch(
                "INSERT INTO teams (name, source_id, source_ref, verified_at, reliability) VALUES
                   ('recente', 'github', 'a', strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day'),  'verified'),
                   ('antiga',  'github', 'b', strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days'), 'verified'),
                   ('exemplo', NULL,     NULL, NULL, 'demo');",
            )?;
            Ok(())
        })
        .unwrap();
        let rows = db.query_json("SELECT name, effective_reliability FROM v_teams ORDER BY name", []).unwrap();
        let got: Vec<String> = rows.iter().map(|r| r["effectiveReliability"].as_str().unwrap().to_string()).collect();
        assert_eq!(got, vec!["stale", "demo", "verified"]); // antiga, exemplo, recente
    }

    #[test]
    fn verified_requires_source_and_date() {
        let db = Database::open_in_memory().unwrap();
        let res = db.with(|c| Ok(c.execute("INSERT INTO teams (name, reliability) VALUES ('x', 'verified')", [])?));
        assert!(res.is_err());
    }

    #[test]
    fn foreign_keys_are_enforced() {
        let db = Database::open_in_memory().unwrap();
        let res = db.with(|c| {
            Ok(c.execute("INSERT INTO sync_runs (source_id, trigger) VALUES ('nao_existe', 'manual')", [])?)
        });
        assert!(res.is_err());
    }

    #[test]
    fn query_json_parses_json_columns() {
        let db = Database::open_in_memory().unwrap();
        let v = db.query_one_json("SELECT value FROM app_settings WHERE key = 'dashboard.layout'", []).unwrap().unwrap();
        assert!(v["value"].is_array());
    }
}
