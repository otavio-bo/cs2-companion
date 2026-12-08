use serde::ser::{Serialize, SerializeStruct, Serializer};

/// Erro único do núcleo. Chega à UI como `{ kind, message }` (ver src/services/api.ts).
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("banco de dados: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("arquivo: {0}")]
    Io(#[from] std::io::Error),
    #[error("rede: {0}")]
    Http(#[from] reqwest::Error),
    #[error("dados inválidos: {0}")]
    Json(#[from] serde_json::Error),
    #[error("cofre de credenciais do Windows: {0}")]
    Secret(String),
    #[error("{0}")]
    NotFound(String),
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    External(String),
    #[error("{0}")]
    Internal(String),
}

impl AppError {
    fn kind(&self) -> &'static str {
        match self {
            AppError::Db(_) => "database",
            AppError::Io(_) => "io",
            AppError::Http(_) => "network",
            AppError::Json(_) => "data",
            AppError::Secret(_) => "secret",
            AppError::NotFound(_) => "not_found",
            AppError::Invalid(_) => "invalid",
            AppError::External(_) => "external",
            AppError::Internal(_) => "internal",
        }
    }
}

impl From<keyring::Error> for AppError {
    fn from(e: keyring::Error) -> Self {
        AppError::Secret(e.to_string())
    }
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("CoreError", 2)?;
        s.serialize_field("kind", self.kind())?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}

pub type AppResult<T> = Result<T, AppError>;
