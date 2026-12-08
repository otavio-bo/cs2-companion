//! GitHub REST API: transporte do ranking da Valve e do feed comunitário, e descoberta de
//! repositórios públicos da comunidade CS2 (ferramentas, configs).

use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION};
use rusqlite::params;

use super::super::{BoxFuture, SourceAdapter, SyncContext, SyncReport};
use crate::db::Database;
use crate::error::AppResult;
use crate::secrets;
use crate::util::now_iso;

/// Cabeçalhos padrão; usa o token pessoal do usuário (opcional) para ampliar o limite de 60 req/h.
pub fn headers() -> HeaderMap {
    let mut h = HeaderMap::new();
    h.insert(ACCEPT, HeaderValue::from_static("application/vnd.github+json"));
    if let Ok(Some(token)) = secrets::get("github_token") {
        if let Ok(v) = HeaderValue::from_str(&format!("Bearer {token}")) {
            h.insert(AUTHORIZATION, v);
        }
    }
    h
}

pub struct GithubCommunity;

const QUERY: &str = "https://api.github.com/search/repositories?q=topic:cs2+stars:%3E30&sort=stars&order=desc&per_page=40";

impl SourceAdapter for GithubCommunity {
    fn id(&self) -> &'static str {
        "github"
    }

    fn ready(&self, _db: &Database) -> Result<(), String> {
        Ok(())
    }

    fn sync<'a>(&'a self, ctx: &'a SyncContext) -> BoxFuture<'a, AppResult<SyncReport>> {
        Box::pin(async move {
            let f = ctx.http.get_cached(&ctx.db, QUERY, headers()).await?;
            let v: serde_json::Value = serde_json::from_slice(&f.body)?;
            let now = now_iso();
            ctx.db.tx(|tx| {
                let mut rep = SyncReport::default();
                for item in v["items"].as_array().into_iter().flatten() {
                    let Some(full) = item["full_name"].as_str() else { continue };
                    rep.items_checked += 1;
                    let text = format!("{} {} {}", full, item["description"].as_str().unwrap_or_default(), item["topics"]);
                    if looks_like_cheat(&text) {
                        // Ferramentas de trapaça violam os termos da Valve: nunca são listadas.
                        tx.execute("DELETE FROM community_repos WHERE full_name = ?1", [full])?;
                        continue;
                    }
                    let changed = tx.execute(
                        "INSERT INTO community_repos (full_name, description, html_url, stars, license, topics, pushed_at, verified_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                         ON CONFLICT(full_name) DO UPDATE SET description = excluded.description, stars = excluded.stars,
                           license = excluded.license, topics = excluded.topics, pushed_at = excluded.pushed_at, verified_at = excluded.verified_at",
                        params![
                            full,
                            item["description"].as_str(),
                            item["html_url"].as_str().unwrap_or_default(),
                            item["stargazers_count"].as_i64().unwrap_or(0),
                            item["license"]["spdx_id"].as_str(),
                            item["topics"].to_string(),
                            item["pushed_at"].as_str(),
                            now
                        ],
                    )?;
                    if changed > 0 {
                        rep.items_unchanged += 1;
                    }
                }
                Ok(rep)
            })
        })
    }
}

/// Heurística conservadora para não divulgar cheats (aimbot, wallhack, skin changer…).
pub fn looks_like_cheat(text: &str) -> bool {
    let t = text.to_lowercase();
    // Termos inequívocos: basta aparecerem em qualquer lugar ("CS2Cheats", "AI-Aimbot").
    const ANYWHERE: &[&str] = &[
        "cheat", "aimbot", "aim-bot", "wallhack", "triggerbot", "trigger-bot", "skinchanger", "skin changer",
        "skin-changer", "inventory changer", "undetected", "injector", "game hack", "radar hack", "memory reader", "kernel driver", "read only kernel",
    ];
    // Termos curtos: só como palavra inteira ("ESP", "hack"), para não pegar "respawn" ou "hackathon".
    const WORDS: &[&str] = &["esp", "hack", "hacks", "bhop", "legitbot", "ragebot", "kernel", "external"];
    ANYWHERE.iter().any(|w| t.contains(w))
        || t.split(|c: char| !c.is_alphanumeric()).any(|tok| WORDS.contains(&tok))
}

#[cfg(test)]
mod tests {
    use super::looks_like_cheat;
    #[test]
    fn filters_cheats() {
        assert!(looks_like_cheat("danielkrupinski/Osiris Cross-platform game hack for Counter-Strike 2"));
        assert!(looks_like_cheat("RootKit-Org/AI-Aimbot World's Best AI Aimbot"));
        assert!(looks_like_cheat("foo/bar cs2 ESP overlay"));
        assert!(looks_like_cheat("x/CS2Cheats"));
        assert!(looks_like_cheat("Valthrun/valthrun-cs2 an open source external CS2 read only kernel memory reader"));
        assert!(!looks_like_cheat("akiver/cs-demo-manager Companion application for your Counter-Strike demos"));
        assert!(!looks_like_cheat("markus-wa/demoinfocs-golang A Counter-Strike 2 Demo Parser"));
        assert!(!looks_like_cheat("roflmuffin/CounterStrikeSharp server plugins in C# [\"cs2\"]"));
    }
}
