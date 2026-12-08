//! Cliente HTTP compartilhado, com cache condicional (ETag/Last-Modified) em `http_cache`.

use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderValue, ETAG, IF_MODIFIED_SINCE, IF_NONE_MATCH, LAST_MODIFIED};
use reqwest::StatusCode;

use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::util::now_iso;

#[derive(Clone)]
pub struct Http {
    client: reqwest::Client,
}

pub struct Fetched {
    pub body: Vec<u8>,
    /// true quando o servidor respondeu 304 e o corpo veio do cache local.
    pub from_cache: bool,
}

impl Http {
    pub fn new() -> AppResult<Self> {
        let client = reqwest::Client::builder()
            .user_agent(concat!("CS2-Companion/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(25))
            .build()?;
        Ok(Self { client })
    }

    /// GET com cache condicional. `headers` extras (ex.: Authorization) não entram na chave do cache.
    pub async fn get_cached(&self, db: &Database, url: &str, headers: HeaderMap) -> AppResult<Fetched> {
        let cached: Option<(Option<String>, Option<String>, Vec<u8>)> = db.with(|c| {
            let mut stmt = c.prepare("SELECT etag, last_modified, body FROM http_cache WHERE url = ?1 AND body IS NOT NULL")?;
            let mut rows = stmt.query([url])?;
            Ok(match rows.next()? {
                Some(r) => Some((r.get(0)?, r.get(1)?, r.get(2)?)),
                None => None,
            })
        })?;

        let mut req = self.client.get(url).headers(headers);
        if let Some((etag, last_mod, _)) = &cached {
            if let Some(e) = etag.as_deref().and_then(|e| HeaderValue::from_str(e).ok()) {
                req = req.header(IF_NONE_MATCH, e);
            }
            if let Some(l) = last_mod.as_deref().and_then(|l| HeaderValue::from_str(l).ok()) {
                req = req.header(IF_MODIFIED_SINCE, l);
            }
        }
        let resp = req.send().await?;
        let status = resp.status();
        if status == StatusCode::NOT_MODIFIED {
            if let Some((_, _, body)) = cached {
                return Ok(Fetched { body, from_cache: true });
            }
        }
        if !status.is_success() {
            return Err(http_error(url, status));
        }
        let etag = resp.headers().get(ETAG).and_then(|v| v.to_str().ok()).map(str::to_owned);
        let last_mod = resp.headers().get(LAST_MODIFIED).and_then(|v| v.to_str().ok()).map(str::to_owned);
        let body = resp.bytes().await?.to_vec();
        let now = now_iso();
        db.with(|c| {
            c.execute(
                "INSERT INTO http_cache (url, etag, last_modified, status_code, body, fetched_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(url) DO UPDATE SET etag=excluded.etag, last_modified=excluded.last_modified,
                   status_code=excluded.status_code, body=excluded.body, fetched_at=excluded.fetched_at",
                (url, &etag, &last_mod, status.as_u16(), &body, &now),
            )?;
            Ok(())
        })?;
        Ok(Fetched { body, from_cache: false })
    }

    /// GET sem cache, devolvendo JSON. Para APIs autenticadas (Steam, FACEIT).
    pub async fn get_json(&self, url: &str, headers: HeaderMap) -> AppResult<serde_json::Value> {
        let resp = self.client.get(url).headers(headers).send().await?;
        let status = resp.status();
        if !status.is_success() {
            return Err(http_error(url, status));
        }
        Ok(resp.json().await?)
    }
}

fn http_error(url: &str, status: StatusCode) -> AppError {
    // Nunca inclui a query string (pode conter chave de API).
    let safe = url.split('?').next().unwrap_or(url);
    let hint = match status.as_u16() {
        401 | 403 => " (chave inválida, sem permissão ou acesso bloqueado)",
        404 => " (não encontrado)",
        429 => " (limite de requisições atingido; tente mais tarde)",
        503 => " (serviço indisponível)",
        _ => "",
    };
    AppError::External(format!("{safe} respondeu HTTP {}{hint}", status.as_u16()))
}
