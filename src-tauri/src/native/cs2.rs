//! Integração com o CS2 apenas por arquivos de configuração e GSI. Nunca toca no processo do jogo.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::{changes, steam, vdf};
use crate::db::{settings, Database};
use crate::error::{AppError, AppResult};
use crate::util::random_token;

pub const APP_ID: &str = "730";
pub const COMPANION_CFG: &str = "cs2companion.cfg";
pub const GSI_CFG: &str = "gamestate_integration_cs2companion.cfg";
pub const DEFAULT_GSI_PORT: u16 = 41730;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cs2Install {
    pub install_path: PathBuf,
    pub cfg_dir: PathBuf,
    pub exe: PathBuf,
}

pub fn detect(steam_root: &Path) -> Option<Cs2Install> {
    let app = steam::installed_apps(steam_root).into_iter().find(|a| a.app_id == APP_ID)?;
    let cfg_dir = app.install_path.join("game").join("csgo").join("cfg");
    let exe = app.install_path.join("game").join("bin").join("win64").join("cs2.exe");
    cfg_dir.is_dir().then(|| Cs2Install { install_path: app.install_path, cfg_dir, exe })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cs2Status {
    pub steam_found: bool,
    pub steam_path: Option<PathBuf>,
    pub install: Option<Cs2Install>,
    pub accounts: Vec<steam::SteamAccount>,
    pub gsi_installed: bool,
    pub companion_cfg_present: bool,
    pub autoexec_has_companion: bool,
}

pub fn status() -> Cs2Status {
    let steam_path = steam::steam_path();
    let install = steam_path.as_deref().and_then(detect);
    let accounts = steam_path.as_deref().map(steam::accounts).unwrap_or_default();
    let (gsi, cfg, autoexec) = match &install {
        Some(i) => (
            i.cfg_dir.join(GSI_CFG).exists(),
            i.cfg_dir.join(COMPANION_CFG).exists(),
            fs::read_to_string(i.cfg_dir.join("autoexec.cfg"))
                .map(|t| t.lines().any(|l| l.trim().eq_ignore_ascii_case("exec cs2companion")))
                .unwrap_or(false),
        ),
        None => (false, false, false),
    };
    Cs2Status {
        steam_found: steam_path.is_some(),
        steam_path,
        install,
        accounts,
        gsi_installed: gsi,
        companion_cfg_present: cfg,
        autoexec_has_companion: autoexec,
    }
}

pub fn require_install() -> AppResult<Cs2Install> {
    let steam_path = steam::steam_path().ok_or_else(|| AppError::NotFound("Steam não encontrada neste computador.".into()))?;
    detect(&steam_path).ok_or_else(|| AppError::NotFound("Counter-Strike 2 não encontrado nas bibliotecas da Steam.".into()))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CurrentConfig {
    pub account_id: u32,
    pub files_read: Vec<String>,
    pub sensitivity: Option<f64>,
    pub zoom_sensitivity: Option<f64>,
    pub resolution_w: Option<u32>,
    pub resolution_h: Option<u32>,
    pub aspect_ratio: Option<String>,
    pub crosshair: BTreeMap<String, String>,
    pub viewmodel: BTreeMap<String, String>,
    pub video: BTreeMap<String, String>,
    pub modified_at: Option<String>,
}

/// Lê a configuração atual do CS2 da conta (Steam/userdata/<id>/730/local/cfg).
pub fn read_config(account_id: u32) -> AppResult<CurrentConfig> {
    let steam_path = steam::steam_path().ok_or_else(|| AppError::NotFound("Steam não encontrada.".into()))?;
    let dir = steam_path.join("userdata").join(account_id.to_string()).join(APP_ID).join("local").join("cfg");
    if !dir.is_dir() {
        return Err(AppError::NotFound("Nenhuma configuração do CS2 salva para esta conta ainda. Abra o jogo uma vez.".into()));
    }
    let mut files_read = Vec::new();
    let mut leaves = BTreeMap::new();
    let mut modified_at = None;
    for name in ["cs2_machine_convars.vcfg", "cs2_user_convars_0_slot0.vcfg"] {
        let p = dir.join(name);
        if let Ok(text) = fs::read_to_string(&p) {
            if let Ok(v) = vdf::parse(&text) {
                leaves.extend(v.leaves());
                files_read.push(name.to_string());
                if let Ok(m) = fs::metadata(&p).and_then(|m| m.modified()) {
                    modified_at = Some(chrono::DateTime::<chrono::Utc>::from(m).to_rfc3339());
                }
            }
        }
    }
    let video = fs::read_to_string(dir.join("cs2_video.txt"))
        .ok()
        .and_then(|t| vdf::parse(&t).ok())
        .map(|v| {
            files_read.push("cs2_video.txt".into());
            v.leaves()
        })
        .unwrap_or_default();
    let num = |k: &str| leaves.get(k).and_then(|v| v.parse::<f64>().ok());
    let w = video.get("setting.defaultres").and_then(|v| v.parse().ok());
    let h = video.get("setting.defaultresheight").and_then(|v| v.parse().ok());
    Ok(CurrentConfig {
        account_id,
        files_read,
        sensitivity: num("sensitivity"),
        zoom_sensitivity: num("zoom_sensitivity_ratio"),
        resolution_w: w,
        resolution_h: h,
        aspect_ratio: match (w, h) {
            (Some(w), Some(h)) => Some(aspect_label(w, h)),
            _ => None,
        },
        crosshair: leaves
            .iter()
            .filter(|(k, _)| k.starts_with("cl_crosshair") || k.starts_with("cl_ironsight"))
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect(),
        viewmodel: leaves
            .iter()
            .filter(|(k, _)| k.starts_with("viewmodel_") || k.starts_with("cl_bob") || k.as_str() == "cl_righthand")
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect(),
        video: video.into_iter().filter(|(k, _)| k.starts_with("setting.")).collect(),
        modified_at,
    })
}

pub fn aspect_label(w: u32, h: u32) -> String {
    let r = w as f64 / h as f64;
    for (label, val) in [("4:3", 4.0 / 3.0), ("5:4", 1.25), ("16:10", 1.6), ("16:9", 16.0 / 9.0), ("21:9", 64.0 / 27.0)] {
        if (r - val).abs() < 0.02 {
            return label.into();
        }
    }
    format!("{:.2}:1", r)
}

/// Aceita apenas linhas `convar valor` (ou comentários). Impede encadear comandos com `;`.
pub fn validate_cfg(content: &str) -> AppResult<()> {
    for (i, raw) in content.lines().enumerate() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with("//") {
            continue;
        }
        let (name, value) = line.split_once(char::is_whitespace).unwrap_or((line, ""));
        let name_ok = !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
        let value = value.trim();
        let token_ok = |s: &str| s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
        let quoted_ok = value.len() >= 2
            && value.starts_with('"')
            && value.ends_with('"')
            && token_ok(&value[1..value.len() - 1].replace(' ', "_"));
        let value_ok = value.len() < 200 && (value.is_empty() || token_ok(value) || quoted_ok);
        if !name_ok || !value_ok {
            return Err(AppError::Invalid(format!("linha {} não é um comando de configuração válido: {raw}", i + 1)));
        }
    }
    Ok(())
}

/// Grava `cs2companion.cfg` (nunca sobrescreve o config do usuário). Retorna o id da alteração.
pub fn write_companion_cfg(db: &Database, title: &str, body: &str) -> AppResult<i64> {
    validate_cfg(body)?;
    // o título vai num comentário: sem quebras de linha, nada escapa da validação
    let title: String = title.chars().filter(|c| !c.is_control()).take(80).collect();
    let install = require_install()?;
    let content = format!(
        "// Gerado pelo CS2 Companion — {title}\n// Para aplicar no jogo: abra o console e digite  exec cs2companion\n{}\n",
        body.trim()
    );
    changes::write_file_with_backup(
        db,
        "cs2_cfg",
        &install.cfg_dir.join(COMPANION_CFG),
        &content,
        &format!("CS2: {} (cs2companion.cfg)", title.trim()),
    )
}

/// Acrescenta `exec cs2companion` ao autoexec.cfg (com backup).
pub fn add_to_autoexec(db: &Database) -> AppResult<i64> {
    let install = require_install()?;
    let path = install.cfg_dir.join("autoexec.cfg");
    let current = fs::read_to_string(&path).unwrap_or_default();
    if current.lines().any(|l| l.trim().eq_ignore_ascii_case("exec cs2companion")) {
        return Err(AppError::Invalid("O autoexec.cfg já executa o cs2companion.".into()));
    }
    let mut next = current.clone();
    if !next.is_empty() && !next.ends_with('\n') {
        next.push('\n');
    }
    next.push_str("exec cs2companion\n");
    changes::write_file_with_backup(db, "cs2_autoexec", &path, &next, "CS2: autoexec.cfg executa o cs2companion.cfg")
}

pub fn gsi_port(db: &Database) -> u16 {
    settings::get_u64(db, "gsi.port", DEFAULT_GSI_PORT as u64) as u16
}

pub fn gsi_token(db: &Database) -> AppResult<String> {
    if let Some(t) = settings::get_str(db, "gsi.token")? {
        return Ok(t);
    }
    let t = random_token(16);
    settings::set(db, "gsi.token", &serde_json::Value::String(t.clone()))?;
    Ok(t)
}

pub fn gsi_cfg_content(port: u16, token: &str) -> String {
    format!(
        r#""CS2 Companion"
{{
	"uri"		"http://127.0.0.1:{port}/gsi"
	"timeout"	"5.0"
	"buffer"	"0.1"
	"throttle"	"0.5"
	"heartbeat"	"30.0"
	"auth"
	{{
		"token"	"{token}"
	}}
	"data"
	{{
		"provider"		"1"
		"map"			"1"
		"round"			"1"
		"player_id"		"1"
		"player_state"		"1"
		"player_match_stats"	"1"
	}}
}}
"#
    )
}

pub fn install_gsi(db: &Database) -> AppResult<i64> {
    let install = require_install()?;
    let content = gsi_cfg_content(gsi_port(db), &gsi_token(db)?);
    changes::write_file_with_backup(
        db,
        "cs2_gsi",
        &install.cfg_dir.join(GSI_CFG),
        &content,
        "CS2: Game State Integration (estatísticas das suas partidas)",
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_cfg_lines() {
        assert!(validate_cfg("cl_crosshairstyle \"4\"\n// comentário\nsensitivity 1.05").is_ok());
        assert!(validate_cfg("sensitivity 1; quit").is_err());
        assert!(validate_cfg("rm -rf /").is_err());
    }

    #[test]
    fn aspect_ratios() {
        assert_eq!(aspect_label(1920, 1080), "16:9");
        assert_eq!(aspect_label(1280, 960), "4:3");
        assert_eq!(aspect_label(1680, 1050), "16:10");
    }

    #[test]
    fn gsi_cfg_parses_as_vdf() {
        let v = vdf::parse(&gsi_cfg_content(41730, "abc")).unwrap();
        let root = v.get("CS2 Companion").unwrap();
        assert_eq!(root.str("uri"), Some("http://127.0.0.1:41730/gsi"));
        assert_eq!(root.get("auth").unwrap().str("token"), Some("abc"));
    }
}
