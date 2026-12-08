//! Detecção de jogos instalados (Steam e Epic Games) para o Gaming Hub.

use std::fs;
use std::path::PathBuf;

use rusqlite::params;

use super::steam;
use crate::db::Database;
use crate::error::AppResult;
use crate::util::now_iso;

pub struct DetectedGame {
    pub slug: String,
    pub name: String,
    pub launcher: &'static str,
    pub launcher_app_id: String,
    pub install_path: PathBuf,
    pub executable: Option<String>,
}

pub fn detect() -> Vec<DetectedGame> {
    let mut out = Vec::new();
    if let Some(sp) = steam::steam_path() {
        for app in steam::installed_apps(&sp) {
            let is_cs2 = app.app_id == super::cs2::APP_ID;
            out.push(DetectedGame {
                slug: if is_cs2 { "cs2".into() } else { format!("steam-{}", app.app_id) },
                executable: is_cs2.then(|| app.install_path.join(r"game\bin\win64\cs2.exe").to_string_lossy().to_string()),
                name: app.name,
                launcher: "steam",
                launcher_app_id: app.app_id,
                install_path: app.install_path,
            });
        }
    }
    let epic = PathBuf::from(r"C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests");
    if let Ok(entries) = fs::read_dir(epic) {
        for e in entries.flatten().filter(|e| e.path().extension().is_some_and(|x| x == "item")) {
            let Ok(text) = fs::read_to_string(e.path()) else { continue };
            let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else { continue };
            let (Some(name), Some(app), Some(loc)) = (v["DisplayName"].as_str(), v["AppName"].as_str(), v["InstallLocation"].as_str()) else {
                continue;
            };
            if v["bIsApplication"].as_bool() == Some(false) {
                continue;
            }
            let install = PathBuf::from(loc);
            out.push(DetectedGame {
                slug: format!("epic-{}", app.to_lowercase()),
                name: name.to_string(),
                launcher: "epic",
                launcher_app_id: app.to_string(),
                executable: v["LaunchExecutable"].as_str().map(|x| install.join(x).to_string_lossy().to_string()),
                install_path: install,
            });
        }
    }
    out
}

/// Atualiza a tabela `games`. Jogos desinstalados permanecem com `last_seen_at` antigo.
pub fn scan(db: &Database) -> AppResult<usize> {
    let found = detect();
    let now = now_iso();
    db.tx(|tx| {
        for g in &found {
            tx.execute(
                "INSERT INTO games (slug, name, launcher, launcher_app_id, install_path, executable, first_class, detected_at, last_seen_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
                 ON CONFLICT(slug) DO UPDATE SET name = excluded.name, install_path = excluded.install_path,
                   executable = COALESCE(excluded.executable, games.executable),
                   detected_at = COALESCE(games.detected_at, excluded.detected_at), last_seen_at = excluded.last_seen_at",
                params![g.slug, g.name, g.launcher, g.launcher_app_id, g.install_path.to_string_lossy(), g.executable, (g.slug == "cs2") as i32, now],
            )?;
        }
        Ok(())
    })?;
    Ok(found.len())
}
