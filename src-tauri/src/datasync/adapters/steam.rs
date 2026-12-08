//! Steam Web API (oficial): nome e avatar públicos do perfil do usuário. Chave fornecida pelo usuário.

use reqwest::header::HeaderMap;
use rusqlite::params;

use super::super::{BoxFuture, SourceAdapter, SyncContext, SyncReport};
use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::secrets;

pub struct SteamProfile;

fn steam_id(db: &Database) -> Option<String> {
    db.with(|c| Ok(c.query_row("SELECT steam_id64 FROM user_profile WHERE id = 1", [], |r| r.get::<_, Option<String>>(0))?))
        .ok()
        .flatten()
}

impl SourceAdapter for SteamProfile {
    fn id(&self) -> &'static str {
        "steam"
    }

    fn ready(&self, db: &Database) -> Result<(), String> {
        if !secrets::is_set("steam_api_key") {
            return Err("Informe sua chave da Steam Web API (steamcommunity.com/dev/apikey) na Central Data Sync.".into());
        }
        if steam_id(db).is_none() {
            return Err("Defina sua SteamID no Perfil (ou deixe o app detectar pela Steam instalada).".into());
        }
        Ok(())
    }

    fn sync<'a>(&'a self, ctx: &'a SyncContext) -> BoxFuture<'a, AppResult<SyncReport>> {
        Box::pin(async move {
            let key = secrets::get("steam_api_key")?.ok_or_else(|| AppError::Invalid("chave da Steam ausente".into()))?;
            let id = steam_id(&ctx.db).ok_or_else(|| AppError::Invalid("SteamID ausente".into()))?;
            let url = format!("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key={key}&steamids={id}");
            let v = ctx.http.get_json(&url, HeaderMap::new()).await?;
            let p = v["response"]["players"]
                .get(0)
                .ok_or_else(|| AppError::External("a Steam não retornou o perfil (SteamID incorreta?)".into()))?;
            let name = p["personaname"].as_str().unwrap_or_default();
            let avatar = p["avatarfull"].as_str();
            let changed = ctx.db.with(|c| {
                Ok(c.execute(
                    "UPDATE user_profile SET nickname = COALESCE(NULLIF(nickname, ''), ?1),
                       avatar_path = COALESCE(?2, avatar_path), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                     WHERE id = 1 AND (nickname IS NULL OR nickname = '' OR avatar_path IS NOT ?2)",
                    params![name, avatar],
                )?)
            })?;
            Ok(SyncReport { items_checked: 1, items_updated: changed as u32, items_unchanged: 1 - changed.min(1) as u32, ..Default::default() })
        })
    }
}
