//! Otimizações do Windows permitidas (lista fechada). Todas registram o valor anterior em
//! `applied_changes` e podem ser desfeitas. Nada aqui exige administrador nem desativa serviços.

use serde::Serialize;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_SET_VALUE, REG_BINARY};
use winreg::{RegKey, RegValue};

use super::changes::{self, ChangeRow, ABSENT};
use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::util::hidden_command;

// ───────────────────────────── Plano de energia ─────────────────────────────

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerPlan {
    pub guid: String,
    pub name: String,
    pub active: bool,
}

pub const BALANCED_GUID: &str = "381b4222-f694-41f0-9685-ff5bb260df2e";
pub const HIGH_PERF_GUID: &str = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";
pub const POWER_SAVER_GUID: &str = "a1841308-3541-4fab-bc81-f71556f20b4a";

fn known_plan_name(guid: &str) -> Option<&'static str> {
    match guid {
        BALANCED_GUID => Some("Equilibrado"),
        HIGH_PERF_GUID => Some("Alto desempenho"),
        POWER_SAVER_GUID => Some("Economia de energia"),
        "e9a42b02-d5df-448d-aa00-03f14749eb61" => Some("Desempenho máximo"),
        _ => None,
    }
}

fn find_guid(line: &str) -> Option<String> {
    let b = line.as_bytes();
    (0..b.len().saturating_sub(35)).find_map(|i| {
        let cand = &line.get(i..i + 36)?;
        let ok = cand.char_indices().all(|(j, c)| if [8, 13, 18, 23].contains(&j) { c == '-' } else { c.is_ascii_hexdigit() });
        ok.then(|| cand.to_lowercase())
    })
}

pub fn parse_power_plans(output: &str) -> Vec<PowerPlan> {
    output
        .lines()
        .filter_map(|line| {
            let guid = find_guid(line)?;
            let name = line
                .split_once('(')
                .and_then(|(_, rest)| rest.rsplit_once(')'))
                .map(|(n, _)| n.trim().to_string())
                .unwrap_or_default();
            Some(PowerPlan {
                name: known_plan_name(&guid).map(str::to_owned).unwrap_or(name),
                active: line.trim_end().ends_with('*'),
                guid,
            })
        })
        .collect()
}

pub fn power_plans() -> AppResult<Vec<PowerPlan>> {
    let out = hidden_command("powercfg").arg("/list").output()?;
    if !out.status.success() {
        return Err(AppError::External("powercfg não respondeu".into()));
    }
    Ok(parse_power_plans(&String::from_utf8_lossy(&out.stdout)))
}

fn set_active_plan(guid: &str) -> AppResult<()> {
    if find_guid(guid).as_deref() != Some(&guid.to_lowercase()) {
        return Err(AppError::Invalid("plano de energia inválido".into()));
    }
    let out = hidden_command("powercfg").args(["/setactive", guid]).output()?;
    if !out.status.success() {
        return Err(AppError::External("o Windows recusou a troca de plano de energia".into()));
    }
    Ok(())
}

pub fn set_power_plan(db: &Database, guid: &str, profile_id: Option<i64>) -> AppResult<i64> {
    let plans = power_plans()?;
    let target = plans.iter().find(|p| p.guid == guid.to_lowercase()).ok_or_else(|| AppError::NotFound("plano não encontrado".into()))?;
    let before = plans.iter().find(|p| p.active).map(|p| p.guid.clone());
    set_active_plan(&target.guid)?;
    changes::record(db, "power_plan", "powercfg", &format!("Plano de energia: {}", target.name), before.as_deref(), Some(&target.guid), profile_id)
}

// ───────────────────────────── Modo de Jogo ─────────────────────────────

const GAMEBAR: &str = r"Software\Microsoft\GameBar";

/// O Windows considera o Modo de Jogo ligado quando o valor não existe.
pub fn game_mode_enabled() -> bool {
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(GAMEBAR)
        .and_then(|k| k.get_value::<u32, _>("AutoGameModeEnabled"))
        .map(|v| v != 0)
        .unwrap_or(true)
}

fn read_game_mode_raw() -> Option<u32> {
    RegKey::predef(HKEY_CURRENT_USER).open_subkey(GAMEBAR).ok()?.get_value("AutoGameModeEnabled").ok()
}

fn write_game_mode(value: Option<u32>) -> AppResult<()> {
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(GAMEBAR)?;
    match value {
        Some(v) => key.set_value("AutoGameModeEnabled", &v)?,
        None => {
            let _ = key.delete_value("AutoGameModeEnabled");
        }
    }
    Ok(())
}

pub fn set_game_mode(db: &Database, enabled: bool, profile_id: Option<i64>) -> AppResult<i64> {
    let before = read_game_mode_raw().map(|v| v.to_string()).unwrap_or_else(|| ABSENT.into());
    write_game_mode(Some(enabled as u32))?;
    changes::record(
        db,
        "game_mode",
        GAMEBAR,
        if enabled { "Modo de Jogo do Windows: ligado" } else { "Modo de Jogo do Windows: desligado" },
        Some(&before),
        Some(&(enabled as u32).to_string()),
        profile_id,
    )
}

// ─────────────────────────── Preferência de GPU por jogo ───────────────────────────

const GPU_PREFS: &str = r"Software\Microsoft\DirectX\UserGpuPreferences";

/// 0 = decisão do Windows, 1 = economia de energia, 2 = alto desempenho.
pub fn gpu_preference(exe: &str) -> Option<u32> {
    let v: String = RegKey::predef(HKEY_CURRENT_USER).open_subkey(GPU_PREFS).ok()?.get_value(exe).ok()?;
    v.split(';').find_map(|p| p.strip_prefix("GpuPreference=")).and_then(|n| n.parse().ok())
}

pub fn set_gpu_preference(db: &Database, exe: &str, pref: u32, profile_id: Option<i64>) -> AppResult<i64> {
    if pref > 2 {
        return Err(AppError::Invalid("preferência de GPU inválida".into()));
    }
    if !std::path::Path::new(exe).is_file() {
        return Err(AppError::NotFound(format!("executável não encontrado: {exe}")));
    }
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(GPU_PREFS)?;
    let before: Option<String> = key.get_value(exe).ok();
    let after = format!("GpuPreference={pref};");
    key.set_value(exe, &after)?;
    let label = ["decisão do Windows", "economia de energia", "alto desempenho"][pref as usize];
    changes::record(db, "gpu_preference", exe, &format!("GPU para {}: {label}", file_name(exe)), Some(before.as_deref().unwrap_or(ABSENT)), Some(&after), profile_id)
}

fn file_name(p: &str) -> &str {
    p.rsplit(['\\', '/']).next().unwrap_or(p)
}

// ───────────────────────────── Inicialização ─────────────────────────────

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupApp {
    pub name: String,
    pub command: String,
    pub enabled: bool,
    pub scope: &'static str,
    pub can_toggle: bool,
}

fn approved_enabled(root: &RegKey, name: &str) -> bool {
    root.open_subkey(APPROVED)
        .and_then(|k| k.get_raw_value(name))
        .map(|v| v.bytes.first().map(|b| b % 2 == 0).unwrap_or(true))
        .unwrap_or(true)
}

pub fn startup_apps() -> Vec<StartupApp> {
    let mut out = Vec::new();
    for (root, scope, can_toggle) in [(HKEY_CURRENT_USER, "user", true), (HKEY_LOCAL_MACHINE, "machine", false)] {
        let r = RegKey::predef(root);
        let Ok(run) = r.open_subkey_with_flags(RUN, KEY_READ) else { continue };
        for (name, value) in run.enum_values().flatten() {
            out.push(StartupApp {
                enabled: approved_enabled(&r, &name),
                command: value.to_string().trim_matches('"').to_string(),
                name,
                scope,
                can_toggle,
            });
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

fn write_approved(name: &str, bytes: Option<Vec<u8>>) -> AppResult<()> {
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(APPROVED)?;
    match bytes {
        Some(b) => key.set_raw_value(name, &RegValue { bytes: b, vtype: REG_BINARY })?,
        None => {
            let _ = key.delete_value(name);
        }
    }
    Ok(())
}

/// Liga/desliga como o Gerenciador de Tarefas faz (StartupApproved), sem apagar a entrada.
pub fn set_startup_app(db: &Database, name: &str, enabled: bool, profile_id: Option<i64>) -> AppResult<i64> {
    let exists = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(RUN, KEY_READ)
        .map(|k| k.enum_values().flatten().any(|(n, _)| n == name))
        .unwrap_or(false);
    if !exists {
        return Err(AppError::NotFound(format!("item de inicialização não encontrado: {name}")));
    }
    let before = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(APPROVED, KEY_READ | KEY_SET_VALUE)
        .and_then(|k| k.get_raw_value(name))
        .map(|v| hex(&v.bytes))
        .unwrap_or_else(|_| ABSENT.into());
    let mut bytes = vec![if enabled { 2 } else { 3 }, 0, 0, 0];
    bytes.extend_from_slice(&[0u8; 8]);
    write_approved(name, Some(bytes.clone()))?;
    changes::record(
        db,
        "startup_app",
        name,
        &format!("Inicialização do Windows: {name} {}", if enabled { "ativado" } else { "desativado" }),
        Some(&before),
        Some(&hex(&bytes)),
        profile_id,
    )
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok()).collect()
}

// ─────────────────────────── Somente leitura ───────────────────────────

/// Agendamento de GPU acelerado por hardware (HAGS). Mudar exige admin e reinício: só exibimos.
pub fn hags_enabled() -> Option<bool> {
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey(r"SYSTEM\CurrentControlSet\Control\GraphicsDrivers")
        .ok()?
        .get_value::<u32, _>("HwSchMode")
        .ok()
        .map(|v| v == 2)
}

// ───────────────────────────── Desfazer ─────────────────────────────

pub fn revert(db: &Database, change: &ChangeRow) -> AppResult<()> {
    if change.reverted {
        return Err(AppError::Invalid("esta alteração já foi desfeita".into()));
    }
    let before = change.before.as_deref();
    match change.kind.as_str() {
        "cs2_cfg" | "cs2_autoexec" | "cs2_gsi" => changes::revert_file(db, change)?,
        "power_plan" => set_active_plan(before.ok_or_else(|| AppError::Invalid("plano anterior desconhecido".into()))?)?,
        "game_mode" => write_game_mode(before.filter(|b| *b != ABSENT).and_then(|b| b.parse().ok()))?,
        "gpu_preference" => {
            let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(GPU_PREFS)?;
            match before.filter(|b| *b != ABSENT) {
                Some(v) => key.set_value(&change.target, &v.to_string())?,
                None => {
                    let _ = key.delete_value(&change.target);
                }
            }
        }
        "startup_app" => write_approved(&change.target, before.filter(|b| *b != ABSENT).and_then(unhex))?,
        other => return Err(AppError::Invalid(format!("tipo de alteração sem restauração: {other}"))),
    }
    changes::mark_reverted(db, change.id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_powercfg_output() {
        let out = "Esquemas de Energia Existentes (* Ativo)\n-----------------------------------\n\
GUID do Esquema de Energia: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanceado) *\n\
GUID do Esquema de Energia: 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  (Alto desempenho)\n\
GUID do Esquema de Energia: 11111111-2222-3333-4444-555555555555  (Meu plano)\n";
        let p = parse_power_plans(out);
        assert_eq!(p.len(), 3);
        assert!(p[0].active && p[0].name == "Equilibrado");
        assert!(!p[1].active);
        assert_eq!(p[2].name, "Meu plano");
    }

    #[test]
    fn hex_roundtrip() {
        assert_eq!(unhex(&hex(&[2, 0, 255])), Some(vec![2, 0, 255]));
    }
}
