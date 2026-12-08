//! Feed comunitário de configs de profissionais: um arquivo JSON num repositório público do GitHub.
//! Cada jogador precisa citar a fonte primária (URL) e a data em que foi verificado; sem isso, é ignorado.
//! Formato documentado em docs/COMMUNITY_FEED.md.

use reqwest::header::HeaderMap;
use rusqlite::{params, OptionalExtension, Transaction};
use serde::Deserialize;

use super::super::store;
use super::super::{content_hash, BoxFuture, SourceAdapter, SyncContext, SyncReport};
use crate::db::{settings, Database};
use crate::error::{AppError, AppResult};
use crate::util::now_iso;

pub const FILE: &str = "cs2-companion-feed.json";

pub struct CommunityFeed;

#[derive(Debug, Deserialize)]
pub struct Feed {
    pub schema: u32,
    pub players: Vec<FeedPlayer>,
}

#[derive(Debug, Deserialize)]
pub struct FeedPlayer {
    pub nickname: String,
    pub real_name: Option<String>,
    pub country: Option<String>,
    #[serde(default)]
    pub settings: FeedSettings,
    #[serde(default)]
    pub gear: std::collections::BTreeMap<String, String>,
    pub source: Option<FeedSource>,
}

#[derive(Debug, Default, Deserialize, serde::Serialize, PartialEq)]
pub struct FeedSettings {
    pub dpi: Option<i64>,
    pub sensitivity: Option<f64>,
    pub zoom_sensitivity: Option<f64>,
    pub polling_rate_hz: Option<i64>,
    pub resolution: Option<String>,
    pub aspect_ratio: Option<String>,
    pub scaling_mode: Option<String>,
    pub refresh_rate_hz: Option<i64>,
    pub crosshair_code: Option<String>,
    pub viewmodel: Option<serde_json::Value>,
    pub video: Option<serde_json::Value>,
    pub launch_options: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct FeedSource {
    pub url: String,
    pub verified_at: String,
}

pub fn parse(text: &str) -> AppResult<Feed> {
    let feed: Feed = serde_json::from_str(text)?;
    if feed.schema != 1 {
        return Err(AppError::External(format!("versão do feed não suportada: {}", feed.schema)));
    }
    Ok(feed)
}

pub fn valid_repo(repo: &str) -> bool {
    let parts: Vec<&str> = repo.split('/').collect();
    parts.len() == 2
        && parts.iter().all(|p| {
            !p.is_empty() && p.len() <= 100 && !p.starts_with('.') && p.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
        })
}

fn res(s: &Option<String>) -> (Option<i64>, Option<i64>) {
    s.as_deref()
        .and_then(|r| r.split_once(['x', 'X']))
        .map(|(w, h)| (w.trim().parse().ok(), h.trim().parse().ok()))
        .unwrap_or((None, None))
}

/// Grava as configs de um feed. Exposto para testes e para importação manual.
pub fn apply(tx: &Transaction<'_>, feed: &Feed, source_url_base: &str, run_id: i64, rep: &mut SyncReport) -> AppResult<()> {
    let now = now_iso();
    for p in &feed.players {
        rep.items_checked += 1;
        let Some(src) = p.source.as_ref().filter(|s| s.url.starts_with("https://") && !s.verified_at.is_empty()) else {
            continue; // sem fonte primária: não entra como verificado
        };
        // reaproveita o jogador do ranking oficial quando o nick coincide
        let pid: i64 = match tx
            .query_row(
                "SELECT id FROM pro_players WHERE lower(nickname) = lower(?1) ORDER BY source_id = 'valve_vrs' DESC LIMIT 1",
                [&p.nickname],
                |r| r.get(0),
            )
            .optional()?
        {
            Some(id) => id,
            None => {
                tx.execute(
                    "INSERT INTO pro_players (nickname, real_name, country_code, source_id, source_ref, source_url, fetched_at, verified_at, reliability)
                     VALUES (?1, ?2, ?3, 'community_feed', lower(?1), ?4, ?5, ?6, 'verified')",
                    params![p.nickname, p.real_name, p.country, src.url, now, src.verified_at],
                )?;
                tx.last_insert_rowid()
            }
        };
        let s = &p.settings;
        let (rw, rh) = res(&s.resolution);
        let hash = content_hash(&serde_json::to_string(s)?);
        let old: Option<(Option<String>, serde_json::Value)> = tx
            .query_row(
                "SELECT content_hash, json_object('dpi',dpi,'sensitivity',sensitivity,'zoom_sensitivity',zoom_sensitivity,
                   'polling_rate_hz',polling_rate_hz,'resolution',resolution_w||'x'||resolution_h,'aspect_ratio',aspect_ratio,
                   'scaling_mode',scaling_mode,'refresh_rate_hz',refresh_rate_hz,'crosshair_code',crosshair_code,'launch_options',launch_options)
                 FROM pro_player_settings WHERE player_id = ?1",
                [pid],
                |r| Ok((r.get(0)?, serde_json::from_str(&r.get::<_, String>(1)?).unwrap_or_default())),
            )
            .optional()?;
        tx.execute(
            "INSERT INTO pro_player_settings (player_id, dpi, sensitivity, zoom_sensitivity, polling_rate_hz, resolution_w, resolution_h,
               aspect_ratio, scaling_mode, refresh_rate_hz, crosshair_code, viewmodel, video_settings, launch_options,
               source_id, source_ref, source_url, fetched_at, verified_at, reliability, content_hash)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,'community_feed',lower(?15),?16,?17,?18,'verified',?19)
             ON CONFLICT(player_id) DO UPDATE SET dpi=excluded.dpi, sensitivity=excluded.sensitivity, zoom_sensitivity=excluded.zoom_sensitivity,
               polling_rate_hz=excluded.polling_rate_hz, resolution_w=excluded.resolution_w, resolution_h=excluded.resolution_h,
               aspect_ratio=excluded.aspect_ratio, scaling_mode=excluded.scaling_mode, refresh_rate_hz=excluded.refresh_rate_hz,
               crosshair_code=excluded.crosshair_code, viewmodel=excluded.viewmodel, video_settings=excluded.video_settings,
               launch_options=excluded.launch_options, source_id=excluded.source_id, source_ref=excluded.source_ref,
               source_url=excluded.source_url, verified_at=excluded.verified_at, reliability='verified', content_hash=excluded.content_hash",
            params![
                pid, s.dpi, s.sensitivity, s.zoom_sensitivity, s.polling_rate_hz, rw, rh, s.aspect_ratio, s.scaling_mode,
                s.refresh_rate_hz, s.crosshair_code, s.viewmodel.as_ref().map(|v| v.to_string()), s.video.as_ref().map(|v| v.to_string()),
                s.launch_options, p.nickname, src.url, now, src.verified_at, hash
            ],
        )?;
        for (gear_type, product) in &p.gear {
            if ["mouse", "keyboard", "headset", "monitor", "mousepad"].contains(&gear_type.as_str()) {
                tx.execute(
                    "INSERT INTO pro_player_gear (player_id, gear_type, product_name, source_id, source_url, fetched_at, verified_at, reliability)
                     VALUES (?1, ?2, ?3, 'community_feed', ?4, ?5, ?6, 'verified')
                     ON CONFLICT(player_id, gear_type) DO UPDATE SET product_name = excluded.product_name, source_id = excluded.source_id,
                       source_url = excluded.source_url, verified_at = excluded.verified_at, reliability = 'verified'",
                    params![pid, gear_type, product, src.url, now, src.verified_at],
                )?;
            }
        }
        match old {
            None => rep.items_created += 1,
            Some((h, _)) if h.as_deref() == Some(hash.as_str()) => rep.items_unchanged += 1,
            Some((_, prev)) => {
                rep.items_updated += 1;
                let now_v = serde_json::json!({
                    "dpi": s.dpi, "sensitivity": s.sensitivity, "zoom_sensitivity": s.zoom_sensitivity,
                    "polling_rate_hz": s.polling_rate_hz, "resolution": s.resolution, "aspect_ratio": s.aspect_ratio,
                    "scaling_mode": s.scaling_mode, "refresh_rate_hz": s.refresh_rate_hz, "crosshair_code": s.crosshair_code,
                    "launch_options": s.launch_options,
                });
                for (field, new_v) in now_v.as_object().into_iter().flatten() {
                    let a = prev.get(field).filter(|v| !v.is_null()).map(|v| v.to_string().trim_matches('"').to_string());
                    let b = (!new_v.is_null()).then(|| new_v.to_string().trim_matches('"').to_string());
                    if a != b {
                        store::history(tx, "pro_player_settings", pid, field, a.as_deref(), b.as_deref(), "community_feed", run_id)?;
                        if field == "sensitivity" || field == "dpi" {
                            rep.highlights.push(format!("{}: {field} {} → {}", p.nickname, a.as_deref().unwrap_or("—"), b.as_deref().unwrap_or("—")));
                        }
                    }
                }
            }
        }
    }
    let _ = source_url_base;
    Ok(())
}

impl SourceAdapter for CommunityFeed {
    fn id(&self) -> &'static str {
        "community_feed"
    }

    fn ready(&self, db: &Database) -> Result<(), String> {
        match settings::get_str(db, "datasync.community_feed_repo").ok().flatten() {
            Some(r) if valid_repo(&r) => Ok(()),
            Some(_) => Err("Repositório do feed inválido. Use o formato dono/nome.".into()),
            None => Err("Informe o repositório do feed comunitário (dono/nome) na Central Data Sync.".into()),
        }
    }

    fn sync<'a>(&'a self, ctx: &'a SyncContext) -> BoxFuture<'a, AppResult<SyncReport>> {
        Box::pin(async move {
            let repo = settings::get_str(&ctx.db, "datasync.community_feed_repo")?.unwrap_or_default();
            let url = format!("https://raw.githubusercontent.com/{repo}/HEAD/{FILE}");
            let f = ctx.http.get_cached(&ctx.db, &url, HeaderMap::new()).await?;
            let feed = parse(&String::from_utf8_lossy(&f.body))?;
            let page = format!("https://github.com/{repo}");
            ctx.db.tx(|tx| {
                let mut rep = SyncReport::default();
                apply(tx, &feed, &page, ctx.run_id, &mut rep)?;
                Ok(rep)
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn feed(sens: f64) -> Feed {
        parse(&format!(
            r#"{{"schema":1,"players":[
              {{"nickname":"ExemploPro","settings":{{"dpi":400,"sensitivity":{sens},"resolution":"1280x960"}},
                "gear":{{"mouse":"Mouse X"}},
                "source":{{"url":"https://example.com/video","verified_at":"2026-12-01"}}}},
              {{"nickname":"SemFonte","settings":{{"dpi":800}}}}
            ]}}"#
        ))
        .unwrap()
    }

    #[test]
    fn detects_sensitivity_change_and_skips_unsourced() {
        let db = Database::open_in_memory().unwrap();
        let mut rep = SyncReport::default();
        db.tx(|tx| apply(tx, &feed(2.0), "", 0, &mut rep)).unwrap();
        assert_eq!((rep.items_checked, rep.items_created), (2, 1)); // SemFonte ignorado
        let mut rep2 = SyncReport::default();
        db.tx(|tx| apply(tx, &feed(2.0), "", 0, &mut rep2)).unwrap();
        assert_eq!(rep2.items_unchanged, 1);
        let mut rep3 = SyncReport::default();
        db.tx(|tx| apply(tx, &feed(1.5), "", 0, &mut rep3)).unwrap();
        assert_eq!(rep3.items_updated, 1);
        assert_eq!(rep3.highlights, vec!["ExemploPro: sensitivity 2.0 → 1.5".to_string()]);
        let h = db.query_json("SELECT field, old_value, new_value FROM field_history", []).unwrap();
        assert_eq!(h.len(), 1);
        let s = db.query_one_json("SELECT edpi, effective_reliability FROM v_pro_player_settings", []).unwrap().unwrap();
        assert_eq!(s["edpi"], 600.0);
        assert_eq!(s["effectiveReliability"], "verified");
        assert!(db.query_one_json("SELECT * FROM pro_players WHERE nickname = 'SemFonte'", []).unwrap().is_none());
    }

    #[test]
    fn validates_repo_name() {
        assert!(valid_repo("dono/repo-cs2"));
        assert!(!valid_repo("dono"));
        assert!(!valid_repo("../etc/passwd"));
    }
}
