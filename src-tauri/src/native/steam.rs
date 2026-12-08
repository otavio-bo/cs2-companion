//! Detecção da Steam: caminho, bibliotecas, jogos instalados e contas que já entraram neste PC.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use winreg::RegKey;

use super::vdf;

const STEAM_ID64_BASE: u64 = 76_561_197_960_265_728;

pub fn steam_path() -> Option<PathBuf> {
    let from_reg = |root, key: &str, value: &str| -> Option<PathBuf> {
        let k = RegKey::predef(root).open_subkey(key).ok()?;
        let s: String = k.get_value(value).ok()?;
        Some(PathBuf::from(s.replace('/', "\\")))
    };
    [
        from_reg(HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath"),
        from_reg(HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
        Some(PathBuf::from(r"C:\Program Files (x86)\Steam")),
    ]
    .into_iter()
    .flatten()
    .find(|p| p.join("steamapps").is_dir())
}

pub fn library_folders(steam: &Path) -> Vec<PathBuf> {
    let mut libs = vec![steam.to_path_buf()];
    if let Ok(text) = fs::read_to_string(steam.join("steamapps").join("libraryfolders.vdf")) {
        if let Ok(v) = vdf::parse(&text) {
            if let Some(lf) = v.get("libraryfolders") {
                for (_, lib) in lf.entries() {
                    if let Some(p) = lib.str("path") {
                        let p = PathBuf::from(p);
                        if p.join("steamapps").is_dir() && !libs.iter().any(|l| same_path(l, &p)) {
                            libs.push(p);
                        }
                    }
                }
            }
        }
    }
    libs
}

fn same_path(a: &Path, b: &Path) -> bool {
    a.to_string_lossy().to_lowercase().trim_end_matches('\\') == b.to_string_lossy().to_lowercase().trim_end_matches('\\')
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamApp {
    pub app_id: String,
    pub name: String,
    pub install_path: PathBuf,
    pub size_on_disk: Option<u64>,
}

pub fn installed_apps(steam: &Path) -> Vec<SteamApp> {
    let mut apps = Vec::new();
    for lib in library_folders(steam) {
        let dir = lib.join("steamapps");
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if !(name.starts_with("appmanifest_") && name.ends_with(".acf")) {
                continue;
            }
            let Ok(text) = fs::read_to_string(e.path()) else { continue };
            let Ok(v) = vdf::parse(&text) else { continue };
            let Some(state) = v.get("AppState") else { continue };
            let (Some(id), Some(title), Some(installdir)) = (state.str("appid"), state.str("name"), state.str("installdir")) else {
                continue;
            };
            // ferramentas e redistribuíveis da Steam não são jogos
            if title.starts_with("Steamworks Common") || title.contains("Redistributable") || title.starts_with("Proton") {
                continue;
            }
            apps.push(SteamApp {
                app_id: id.to_string(),
                name: title.to_string(),
                install_path: dir.join("common").join(installdir),
                size_on_disk: state.str("SizeOnDisk").and_then(|s| s.parse().ok()),
            });
        }
    }
    apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    apps
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamAccount {
    pub steam_id64: String,
    pub account_id: u32,
    pub account_name: String,
    pub persona_name: String,
    pub most_recent: bool,
}

/// Contas que já fizeram login nesta Steam (config/loginusers.vdf). Não exige API nem senha.
pub fn accounts(steam: &Path) -> Vec<SteamAccount> {
    let Ok(text) = fs::read_to_string(steam.join("config").join("loginusers.vdf")) else { return vec![] };
    let Ok(v) = vdf::parse(&text) else { return vec![] };
    let Some(users) = v.get("users") else { return vec![] };
    let mut out: Vec<SteamAccount> = users
        .entries()
        .iter()
        .filter_map(|(id, u)| {
            let id64: u64 = id.parse().ok()?;
            Some(SteamAccount {
                steam_id64: id.clone(),
                account_id: account_id(id64)?,
                account_name: u.str("AccountName").unwrap_or_default().to_string(),
                persona_name: u.str("PersonaName").unwrap_or_default().to_string(),
                most_recent: u.str("MostRecent") == Some("1"),
            })
        })
        .collect();
    out.sort_by_key(|a| !a.most_recent);
    out
}

pub fn account_id(steam_id64: u64) -> Option<u32> {
    steam_id64.checked_sub(STEAM_ID64_BASE).and_then(|v| u32::try_from(v).ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_steam_id() {
        assert_eq!(account_id(76_561_197_960_287_930), Some(22_202));
        assert_eq!(account_id(5), None);
    }
}
