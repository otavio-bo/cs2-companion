//! DataSync: busca, verifica e atualiza dados de fontes externas autorizadas.
//! Ver docs/DATA_SOURCES.md. Cada fonte é um adaptador isolado: a falha de uma não afeta as outras.

pub mod adapters;
pub mod runner;
pub mod schedule;
pub mod store;

use std::future::Future;
use std::pin::Pin;

use crate::db::Database;
use crate::error::AppResult;
use crate::http::Http;

/// Contagens de uma execução de sincronização (gravadas em `sync_runs`).
#[derive(Debug, Default, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub items_checked: u32,
    pub items_created: u32,
    pub items_updated: u32,
    pub items_unchanged: u32,
    /// Mudanças relevantes para notificar o usuário (ex.: "ZywOo mudou de equipe").
    #[serde(skip)]
    pub highlights: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trigger {
    Scheduled,
    Manual,
    Startup,
}

impl Trigger {
    pub fn as_str(self) -> &'static str {
        match self {
            Trigger::Scheduled => "scheduled",
            Trigger::Manual => "manual",
            Trigger::Startup => "startup",
        }
    }
}

/// Contexto entregue ao adaptador.
pub struct SyncContext {
    pub run_id: i64,
    pub trigger: Trigger,
    pub db: Database,
    pub http: Http,
}

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// Cada fonte externa implementa este trait.
pub trait SourceAdapter: Send + Sync {
    /// Igual a `data_sources.id`.
    fn id(&self) -> &'static str;
    /// Verifica se a fonte está configurada (chave presente, repositório informado…). Sem rede.
    fn ready(&self, db: &Database) -> Result<(), String>;
    /// Busca, compara por `content_hash` e grava mudanças + `field_history`.
    fn sync<'a>(&'a self, ctx: &'a SyncContext) -> BoxFuture<'a, AppResult<SyncReport>>;
}

/// Hash estável (FNV-1a 64 bits) do conteúdo normalizado, para detectar mudanças.
/// Não é criptográfico: serve só para comparar versões de um mesmo registro.
pub fn content_hash(normalized: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in normalized.as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

#[cfg(test)]
mod tests {
    use super::content_hash;

    #[test]
    fn hash_is_stable_and_sensitive() {
        assert_eq!(content_hash(""), "cbf29ce484222325");
        assert_eq!(content_hash("dpi=800"), content_hash("dpi=800"));
        assert_ne!(content_hash("dpi=800"), content_hash("dpi=400"));
    }
}
