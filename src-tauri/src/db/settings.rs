//! Configurações do app (`app_settings`, valores JSON).

use serde_json::Value;

use crate::db::Database;
use crate::error::AppResult;

pub fn get(db: &Database, key: &str) -> AppResult<Option<Value>> {
    db.with(|c| {
        let mut stmt = c.prepare("SELECT value FROM app_settings WHERE key = ?1")?;
        let mut rows = stmt.query([key])?;
        Ok(match rows.next()? {
            Some(r) => Some(serde_json::from_str(&r.get::<_, String>(0)?)?),
            None => None,
        })
    })
}

pub fn get_str(db: &Database, key: &str) -> AppResult<Option<String>> {
    Ok(get(db, key)?.and_then(|v| v.as_str().map(str::to_owned)).filter(|s| !s.trim().is_empty()))
}

pub fn get_bool(db: &Database, key: &str, default: bool) -> bool {
    get(db, key).ok().flatten().and_then(|v| v.as_bool()).unwrap_or(default)
}

pub fn get_u64(db: &Database, key: &str, default: u64) -> u64 {
    get(db, key).ok().flatten().and_then(|v| v.as_u64()).unwrap_or(default)
}

pub fn set(db: &Database, key: &str, value: &Value) -> AppResult<()> {
    let json = serde_json::to_string(value)?;
    db.with(|c| {
        c.execute(
            "INSERT INTO app_settings (key, value, updated_at) VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            (key, json),
        )?;
        Ok(())
    })
}
