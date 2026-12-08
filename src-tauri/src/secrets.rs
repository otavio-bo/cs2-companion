//! Chaves de API do usuário no Windows Credential Manager. Nunca vão para o banco nem para a UI.

use crate::error::{AppError, AppResult};

const SERVICE: &str = "com.cs2companion.app";
pub const KNOWN: &[&str] = &["steam_api_key", "faceit_api_key", "github_token"];

fn entry(name: &str) -> AppResult<keyring::Entry> {
    if !KNOWN.contains(&name) {
        return Err(AppError::Invalid(format!("credencial desconhecida: {name}")));
    }
    Ok(keyring::Entry::new(SERVICE, name)?)
}

pub fn get(name: &str) -> AppResult<Option<String>> {
    match entry(name)?.get_password() {
        Ok(v) if !v.is_empty() => Ok(Some(v)),
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn set(name: &str, value: &str) -> AppResult<()> {
    let value = value.trim();
    if value.is_empty() {
        return Err(AppError::Invalid("valor vazio".into()));
    }
    Ok(entry(name)?.set_password(value)?)
}

pub fn delete(name: &str) -> AppResult<()> {
    match entry(name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    }
}

pub fn is_set(name: &str) -> bool {
    get(name).ok().flatten().is_some()
}
