//! Repositório da tabela `data_sources`.

use rusqlite::{Connection, Row};
use serde::Serialize;

use crate::error::AppResult;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataSource {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub base_url: Option<String>,
    pub terms_url: Option<String>,
    pub availability: String,
    pub availability_note: String,
    pub enabled: bool,
    pub status: String,
    pub sync_interval_minutes: i64,
    pub stale_after_hours: i64,
    pub last_sync_at: Option<String>,
    pub last_success_at: Option<String>,
    pub next_sync_at: Option<String>,
    pub consecutive_failures: i64,
    pub last_error: Option<String>,
}

impl DataSource {
    fn from_row(r: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: r.get("id")?,
            name: r.get("name")?,
            kind: r.get("kind")?,
            base_url: r.get("base_url")?,
            terms_url: r.get("terms_url")?,
            availability: r.get("availability")?,
            availability_note: r.get("availability_note")?,
            enabled: r.get("enabled")?,
            status: r.get("status")?,
            sync_interval_minutes: r.get("sync_interval_minutes")?,
            stale_after_hours: r.get("stale_after_hours")?,
            last_sync_at: r.get("last_sync_at")?,
            last_success_at: r.get("last_success_at")?,
            next_sync_at: r.get("next_sync_at")?,
            consecutive_failures: r.get("consecutive_failures")?,
            last_error: r.get("last_error")?,
        })
    }
}

/// Fontes ordenadas: utilizáveis primeiro, depois as que dependem de chave/autorização.
pub fn list(conn: &Connection) -> AppResult<Vec<DataSource>> {
    let mut stmt = conn.prepare(
        "SELECT * FROM data_sources
         ORDER BY CASE availability
                    WHEN 'available' THEN 0 WHEN 'requires_key' THEN 1
                    WHEN 'requires_authorization' THEN 2 ELSE 3 END,
                  name COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], DataSource::from_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[cfg(test)]
mod tests {
    use crate::db::Database;

    #[test]
    fn lists_seeded_sources_in_order() {
        let db = Database::open_in_memory().unwrap();
        let sources = db.with(|c| super::list(c)).unwrap();
        assert_eq!(sources.len(), 8);
        assert!(sources.iter().any(|s| s.id == "app_content" && s.enabled));
        assert_eq!(sources[0].availability, "available");
        assert_eq!(sources.last().unwrap().availability, "not_available");
        assert!(!sources.iter().any(|s| s.id == "prosettings" || s.id == "community_feed"));
        let hltv = sources.iter().find(|s| s.id == "hltv").unwrap();
        assert_eq!(hltv.availability, "not_available");
        assert!(!hltv.enabled);
    }
}
