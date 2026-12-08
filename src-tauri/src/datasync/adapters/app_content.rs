//! Conteúdo do app publicado no repositório do projeto (`content/maps.json`): map pool do
//! Active Duty, callouts e modelos de estratégia. Permite atualizar esse conteúdo sem lançar
//! uma versão nova. Nunca apaga nem sobrescreve o que o usuário criou ou editou.

use reqwest::header::HeaderMap;
use rusqlite::{params, OptionalExtension, Transaction};
use serde::Deserialize;

use super::super::{BoxFuture, SourceAdapter, SyncContext, SyncReport};
use crate::db::Database;
use crate::error::{AppError, AppResult};

pub const URL: &str = "https://raw.githubusercontent.com/otavio-bo/cs2-companion/main/content/maps.json";

pub struct AppContent;

#[derive(Debug, Deserialize)]
pub struct Content {
    pub schema: u32,
    pub maps: Vec<MapEntry>,
}

#[derive(Debug, Deserialize)]
pub struct MapEntry {
    pub id: String,
    pub display_name: String,
    pub active_duty: bool,
    #[serde(default)]
    pub callouts: Vec<Callout>,
    #[serde(default)]
    pub strategies: Vec<Strategy>,
}

#[derive(Debug, Deserialize)]
pub struct Callout {
    pub name: String,
    pub area: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct Strategy {
    pub side: String,
    pub site: Option<String>,
    pub title: String,
    pub description: Option<String>,
    #[serde(default)]
    pub steps: Vec<String>,
}

fn valid_map_id(id: &str) -> bool {
    id.len() <= 32
        && id.starts_with("de_")
        && id.len() > 4
        && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}

fn short(s: &str, max: usize) -> bool {
    !s.trim().is_empty() && s.chars().count() <= max
}

/// Lê e valida o arquivo. Qualquer entrada fora do formato invalida o arquivo inteiro.
pub fn parse(text: &str) -> AppResult<Content> {
    let c: Content = serde_json::from_str(text)?;
    let bad = |m: &str| Err(AppError::External(format!("conteúdo do app inválido: {m}")));
    if c.schema != 1 {
        return bad(&format!("versão {} não suportada", c.schema));
    }
    if c.maps.is_empty() || c.maps.len() > 30 {
        return bad("lista de mapas vazia ou grande demais");
    }
    let active = c.maps.iter().filter(|m| m.active_duty).count();
    if !(5..=10).contains(&active) {
        return bad("map pool com quantidade de mapas fora do esperado");
    }
    for m in &c.maps {
        if !valid_map_id(&m.id) || !short(&m.display_name, 40) || m.callouts.len() > 120 || m.strategies.len() > 20 {
            return bad(&format!("mapa {}", m.id));
        }
        for co in &m.callouts {
            if !short(&co.name, 40) || co.area.as_deref().is_some_and(|a| !short(a, 20)) {
                return bad(&format!("callout em {}", m.id));
            }
        }
        for s in &m.strategies {
            let side_ok = s.side == "T" || s.side == "CT";
            let site_ok = s.site.as_deref().is_none_or(|x| matches!(x, "A" | "B" | "Mid"));
            if !side_ok || !site_ok || !short(&s.title, 80) || s.steps.len() > 15 || s.steps.iter().any(|x| !short(x, 200))
                || s.description.as_deref().is_some_and(|d| d.chars().count() > 600)
            {
                return bad(&format!("estratégia em {}", m.id));
            }
        }
    }
    Ok(c)
}

/// Aplica o conteúdo. Mapas: nome e status do Active Duty. Callouts e modelos: só adiciona os que faltam.
pub fn apply(tx: &Transaction<'_>, c: &Content, rep: &mut SyncReport) -> AppResult<()> {
    for m in &c.maps {
        rep.items_checked += 1;
        let old: Option<(String, i64)> = tx
            .query_row("SELECT display_name, active_duty FROM maps WHERE id = ?1", [&m.id], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?;
        let active = m.active_duty as i64;
        match old {
            None => {
                tx.execute("INSERT INTO maps (id, display_name, active_duty) VALUES (?1, ?2, ?3)", params![m.id, m.display_name, active])?;
                rep.items_created += 1;
                if m.active_duty {
                    rep.highlights.push(format!("{} entrou no Active Duty", m.display_name));
                }
            }
            Some((name, was)) if name != m.display_name || was != active => {
                tx.execute("UPDATE maps SET display_name = ?2, active_duty = ?3 WHERE id = ?1", params![m.id, m.display_name, active])?;
                rep.items_updated += 1;
                if was != active {
                    rep.highlights.push(format!(
                        "{} {} o Active Duty",
                        m.display_name,
                        if m.active_duty { "entrou no" } else { "saiu do" }
                    ));
                }
            }
            Some(_) => rep.items_unchanged += 1,
        }
        for co in &m.callouts {
            rep.items_checked += 1;
            let n = tx.execute(
                "INSERT OR IGNORE INTO map_callouts (map_id, name, area) VALUES (?1, ?2, ?3)",
                params![m.id, co.name, co.area],
            )?;
            if n > 0 { rep.items_created += 1 } else { rep.items_unchanged += 1 }
        }
        for s in &m.strategies {
            rep.items_checked += 1;
            let exists: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM strategies WHERE map_id = ?1 AND title = ?2 AND origin = 'builtin')",
                params![m.id, s.title],
                |r| r.get(0),
            )?;
            if exists {
                rep.items_unchanged += 1;
                continue;
            }
            tx.execute(
                "INSERT INTO strategies (map_id, side, site, title, description, steps, origin, author)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'builtin', 'CS2 Companion')",
                params![m.id, s.side, s.site, s.title, s.description, serde_json::to_string(&s.steps)?],
            )?;
            rep.items_created += 1;
        }
    }
    Ok(())
}

impl SourceAdapter for AppContent {
    fn id(&self) -> &'static str {
        "app_content"
    }

    fn ready(&self, _db: &Database) -> Result<(), String> {
        Ok(())
    }

    fn sync<'a>(&'a self, ctx: &'a SyncContext) -> BoxFuture<'a, AppResult<SyncReport>> {
        Box::pin(async move {
            let f = ctx.http.get_cached(&ctx.db, URL, HeaderMap::new()).await?;
            let content = parse(std::str::from_utf8(&f.body).map_err(|e| AppError::External(e.to_string()))?)?;
            ctx.db.tx(|tx| {
                let mut rep = SyncReport::default();
                apply(tx, &content, &mut rep)?;
                Ok(rep)
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repo_file_is_valid_and_applies_idempotently() {
        let text = include_str!("../../../../content/maps.json");
        let c = parse(text).expect("content/maps.json válido");
        let db = Database::open_in_memory().unwrap();
        // Simula uma instalação antiga (0.1.0): Overpass ativo, sem Cache.
        db.with(|conn| {
            conn.execute_batch(
                "UPDATE maps SET active_duty = 1 WHERE id = 'de_overpass';
                 DELETE FROM strategies WHERE map_id = 'de_cache'; DELETE FROM maps WHERE id = 'de_cache';",
            )?;
            Ok(())
        })
        .unwrap();
        let rep = db.tx(|tx| { let mut r = SyncReport::default(); apply(tx, &c, &mut r)?; Ok(r) }).unwrap();
        assert!(rep.highlights.iter().any(|h| h.contains("Cache entrou")));
        assert!(rep.highlights.iter().any(|h| h.contains("Overpass saiu")));
        let (active, cache_strats): (i64, i64) = db
            .with(|conn| Ok(conn.query_row(
                "SELECT (SELECT count(*) FROM maps WHERE active_duty = 1), (SELECT count(*) FROM strategies WHERE map_id = 'de_cache')",
                [], |r| Ok((r.get(0)?, r.get(1)?)))?))
            .unwrap();
        assert_eq!((active, cache_strats), (7, 3));
        // Segunda aplicação não muda nada.
        let rep2 = db.tx(|tx| { let mut r = SyncReport::default(); apply(tx, &c, &mut r)?; Ok(r) }).unwrap();
        assert_eq!((rep2.items_created, rep2.items_updated), (0, 0));
    }

    #[test]
    fn rejects_bad_content() {
        assert!(parse(r#"{"schema":2,"maps":[]}"#).is_err());
        assert!(parse(r#"{"schema":1,"maps":[{"id":"../x","display_name":"X","active_duty":true}]}"#).is_err());
        assert!(parse(r#"{"schema":1,"maps":[{"id":"de_a","display_name":"A","active_duty":true}]}"#).is_err());
    }
}
