//! Hardware, otimizador (ajustes reversíveis do Windows), perfis, medições de FPS e Gaming Hub.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{activity, S};
use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::native::{changes, cs2, games, hardware, system_tweaks as tw};

// ───────────────────────────── Hardware ─────────────────────────────

#[tauri::command(async)]
pub fn hw_static(state: S<'_>) -> hardware::HwStatic {
    state.hw.static_info()
}

#[tauri::command(async)]
pub fn hw_sample(state: S<'_>) -> hardware::HwSample {
    state.hw.sample()
}

#[tauri::command(async)]
pub fn hw_processes(state: S<'_>, sort_by_memory: Option<bool>, limit: Option<usize>) -> Vec<hardware::ProcInfo> {
    state.hw.processes(sort_by_memory.unwrap_or(true), limit.unwrap_or(25).clamp(5, 200))
}

#[tauri::command(async)]
pub fn hw_history(state: S<'_>, minutes: Option<i64>) -> AppResult<Vec<Value>> {
    let m = minutes.unwrap_or(60).clamp(5, 60 * 24 * 90);
    state.db.query_json(
        "SELECT ts, cpu_pct, gpu_pct, ram_pct, cpu_temp, gpu_temp FROM hw_samples
         WHERE ts >= strftime('%Y-%m-%dT%H:%M:%fZ','now', ?1) ORDER BY ts",
        [format!("-{m} minutes")],
    )
}

// ───────────────────────────── Diagnóstico ─────────────────────────────

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostics {
    power_plans: Vec<tw::PowerPlan>,
    game_mode: bool,
    hags: Option<bool>,
    cs2_exe: Option<String>,
    cs2_gpu_preference: Option<u32>,
    startup_apps: Vec<tw::StartupApp>,
    suggestions: Vec<Suggestion>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    id: &'static str,
    title: String,
    detail: String,
    /// Ação da allowlist que aplica a sugestão (None = apenas informativa).
    action: Option<Value>,
}

#[tauri::command(async)]
pub fn opt_diagnostics(state: S<'_>) -> AppResult<Diagnostics> {
    let power_plans = tw::power_plans().unwrap_or_default();
    let game_mode = tw::game_mode_enabled();
    let hags = tw::hags_enabled();
    let cs2_exe = cs2::require_install().ok().map(|i| i.exe.display().to_string());
    let cs2_gpu_preference = cs2_exe.as_deref().and_then(tw::gpu_preference);
    let startup_apps = tw::startup_apps();
    let st = state.hw.static_info();

    let mut s = Vec::new();
    let active = power_plans.iter().find(|p| p.active);
    if let Some(a) = active.filter(|a| a.guid == tw::BALANCED_GUID || a.guid == tw::POWER_SAVER_GUID) {
        if let Some(hp) = power_plans.iter().find(|p| p.guid == tw::HIGH_PERF_GUID) {
            s.push(Suggestion {
                id: "power_plan",
                title: format!("Plano de energia atual: {}", a.name),
                detail: "O plano Alto desempenho evita que a CPU reduza o clock durante a partida. Aumenta o consumo de energia; em notebooks, use apenas na tomada.".into(),
                action: Some(json!({ "type": "power_plan", "guid": hp.guid })),
            });
        }
    }
    if !game_mode {
        s.push(Suggestion {
            id: "game_mode",
            title: "Modo de Jogo do Windows desligado".into(),
            detail: "Com o Modo de Jogo, o Windows prioriza o jogo em primeiro plano e adia atualizações em segundo plano. O efeito varia por máquina.".into(),
            action: Some(json!({ "type": "game_mode", "enabled": true })),
        });
    }
    if let Some(exe) = &cs2_exe {
        if st.gpus.len() > 1 && cs2_gpu_preference != Some(2) {
            s.push(Suggestion {
                id: "gpu_preference",
                title: "CS2 sem preferência de GPU definida".into(),
                detail: "Há mais de uma GPU. Definir \"Alto desempenho\" garante que o CS2 use a placa dedicada.".into(),
                action: Some(json!({ "type": "gpu_preference", "exe": exe, "pref": 2 })),
            });
        }
    }
    let enabled_startup = startup_apps.iter().filter(|a| a.enabled).count();
    if enabled_startup >= 8 {
        s.push(Suggestion {
            id: "startup",
            title: format!("{enabled_startup} programas iniciam com o Windows"),
            detail: "Programas em segundo plano usam memória e CPU. Revise a lista e desative só o que você reconhece e não precisa.".into(),
            action: None,
        });
    }
    let ram = state.hw.sample();
    if ram.ram_pct > 80.0 {
        s.push(Suggestion {
            id: "ram",
            title: format!("Uso de memória alto agora ({:.0}%)", ram.ram_pct),
            detail: "Feche navegadores e programas pesados antes de jogar. Veja a lista de processos abaixo.".into(),
            action: None,
        });
    }
    Ok(Diagnostics { power_plans, game_mode, hags, cs2_exe, cs2_gpu_preference, startup_apps, suggestions: s })
}

// ───────────────────────────── Ajustes (sempre confirmados na UI) ─────────────────────────────

/// Ações permitidas. Qualquer outra é recusada.
#[derive(Debug, Deserialize, Serialize, Clone, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Action {
    PowerPlan { guid: String },
    GameMode { enabled: bool },
    GpuPreference { exe: String, pref: u32 },
    StartupApp { name: String, enabled: bool },
}

fn apply_action(db: &Database, a: &Action, profile_id: Option<i64>) -> AppResult<i64> {
    match a {
        Action::PowerPlan { guid } => tw::set_power_plan(db, guid, profile_id),
        Action::GameMode { enabled } => tw::set_game_mode(db, *enabled, profile_id),
        Action::GpuPreference { exe, pref } => {
            if *pref > 2 {
                return Err(AppError::Invalid("preferência de GPU inválida".into()));
            }
            tw::set_gpu_preference(db, exe, *pref, profile_id)
        }
        Action::StartupApp { name, enabled } => tw::set_startup_app(db, name, *enabled, profile_id),
    }
}

#[tauri::command(async)]
pub fn opt_apply(state: S<'_>, action: Action) -> AppResult<i64> {
    let id = apply_action(&state.db, &action, None)?;
    activity(&state.db, "tweak_applied", json!({ "changeId": id, "action": action }));
    Ok(id)
}

#[tauri::command(async)]
pub fn changes_list(state: S<'_>, limit: Option<i64>) -> AppResult<Vec<Value>> {
    changes::list(&state.db, limit.unwrap_or(100).clamp(1, 1000))
}

#[tauri::command(async)]
pub fn change_revert(state: S<'_>, id: i64) -> AppResult<()> {
    let ch = changes::get(&state.db, id)?;
    tw::revert(&state.db, &ch)?;
    activity(&state.db, "change_reverted", json!({ "changeId": id, "kind": ch.kind }));
    Ok(())
}

// ───────────────────────────── Perfis de desempenho ─────────────────────────────

#[tauri::command(async)]
pub fn profiles_list(state: S<'_>) -> AppResult<Vec<Value>> {
    state.db.query_json(
        "SELECT p.*, g.name AS game_name,
                (SELECT count(*) FROM applied_changes c WHERE c.profile_id = p.id AND c.reverted_at IS NULL) AS active_changes
         FROM performance_profiles p LEFT JOIN games g ON g.id = p.game_id ORDER BY p.name COLLATE NOCASE",
        [],
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileInput {
    id: Option<i64>,
    name: String,
    description: Option<String>,
    game_id: Option<i64>,
    actions: Vec<Action>,
}

#[tauri::command(async)]
pub fn profile_save(state: S<'_>, input: ProfileInput) -> AppResult<i64> {
    let name = input.name.trim();
    if name.is_empty() || name.len() > 60 {
        return Err(AppError::Invalid("Dê um nome ao perfil (até 60 caracteres).".into()));
    }
    if input.actions.is_empty() || input.actions.len() > 30 {
        return Err(AppError::Invalid("O perfil precisa ter entre 1 e 30 ações.".into()));
    }
    let actions = serde_json::to_string(&input.actions)?;
    state.db.with(|c| match input.id {
        Some(id) => {
            c.execute(
                "UPDATE performance_profiles SET name = ?1, description = ?2, game_id = ?3, actions = ?4,
                   updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?5",
                (name, &input.description, input.game_id, &actions, id),
            )?;
            Ok(id)
        }
        None => {
            c.execute(
                "INSERT INTO performance_profiles (name, description, game_id, actions) VALUES (?1, ?2, ?3, ?4)",
                (name, &input.description, input.game_id, &actions),
            )?;
            Ok(c.last_insert_rowid())
        }
    })
}

#[tauri::command(async)]
pub fn profile_delete(state: S<'_>, id: i64) -> AppResult<()> {
    state.db.with(|c| {
        c.execute("DELETE FROM performance_profiles WHERE id = ?1", [id])?;
        Ok(())
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileApplyResult {
    applied: Vec<i64>,
    errors: Vec<String>,
}

/// Aplica as ações do perfil em ordem. Uma ação que falha não interrompe as outras; o erro é relatado.
#[tauri::command(async)]
pub fn profile_apply(state: S<'_>, id: i64) -> AppResult<ProfileApplyResult> {
    let actions: String = state
        .db
        .with(|c| Ok(c.query_row("SELECT actions FROM performance_profiles WHERE id = ?1", [id], |r| r.get(0))?))?;
    let actions: Vec<Action> = serde_json::from_str(&actions)?;
    let mut res = ProfileApplyResult { applied: vec![], errors: vec![] };
    for a in &actions {
        match apply_action(&state.db, a, Some(id)) {
            Ok(cid) => res.applied.push(cid),
            Err(e) => res.errors.push(e.to_string()),
        }
    }
    activity(&state.db, "profile_applied", json!({ "profileId": id, "applied": res.applied.len(), "errors": res.errors.len() }));
    Ok(res)
}

/// Desfaz, da mais recente para a mais antiga, as alterações ainda ativas do perfil.
#[tauri::command(async)]
pub fn profile_revert(state: S<'_>, id: i64) -> AppResult<usize> {
    let ids: Vec<i64> = state.db.with(|c| {
        let mut st = c.prepare("SELECT id FROM applied_changes WHERE profile_id = ?1 AND reverted_at IS NULL ORDER BY id DESC")?;
        let rows = st.query_map([id], |r| r.get(0))?;
        Ok(rows.collect::<Result<_, _>>()?)
    })?;
    for cid in &ids {
        let ch = changes::get(&state.db, *cid)?;
        tw::revert(&state.db, &ch)?;
    }
    activity(&state.db, "profile_reverted", json!({ "profileId": id, "reverted": ids.len() }));
    Ok(ids.len())
}

// ───────────────────────────── Medições de FPS (PresentMon / CapFrameX) ─────────────────────────────

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FrameStats {
    pub frames: usize,
    pub duration_s: f64,
    pub avg_fps: f64,
    pub p1_low_fps: f64,
    pub p01_low_fps: f64,
    pub frametime_ms: f64,
}

/// Lê um CSV de captura do PresentMon (coluna MsBetweenPresents, ou FrameTime / msBetweenPresents
/// nas versões 2.x). "1% low" = FPS médio do 1% de quadros mais lentos.
pub fn parse_frame_csv(text: &str) -> AppResult<FrameStats> {
    let mut lines = text.lines().filter(|l| !l.trim().is_empty() && !l.starts_with("//"));
    let header = lines.next().ok_or_else(|| AppError::Invalid("arquivo vazio".into()))?;
    let cols: Vec<String> = header.split(',').map(|c| c.trim().to_ascii_lowercase()).collect();
    let idx = ["msbetweenpresents", "frametime", "msbetweenappstart"]
        .iter()
        .find_map(|name| cols.iter().position(|c| c == name))
        .ok_or_else(|| AppError::Invalid("CSV sem coluna MsBetweenPresents/FrameTime: use uma captura do PresentMon ou CapFrameX".into()))?;
    let mut ft: Vec<f64> = lines
        .filter_map(|l| l.split(',').nth(idx)?.trim().parse::<f64>().ok())
        .filter(|v| *v > 0.0 && *v < 5000.0)
        .collect();
    if ft.len() < 100 {
        return Err(AppError::Invalid("captura curta demais (menos de 100 quadros)".into()));
    }
    let total_ms: f64 = ft.iter().sum();
    let frames = ft.len();
    ft.sort_by(|a, b| b.partial_cmp(a).unwrap());
    let low = |pct: f64| {
        let n = ((frames as f64) * pct).ceil().max(1.0) as usize;
        let avg_ms = ft[..n].iter().sum::<f64>() / n as f64;
        1000.0 / avg_ms
    };
    let r = |v: f64| (v * 10.0).round() / 10.0;
    Ok(FrameStats {
        frames,
        duration_s: r(total_ms / 1000.0),
        avg_fps: r(frames as f64 * 1000.0 / total_ms),
        p1_low_fps: r(low(0.01)),
        p01_low_fps: r(low(0.001)),
        frametime_ms: (total_ms / frames as f64 * 100.0).round() / 100.0,
    })
}

#[tauri::command(async)]
pub fn benchmark_import(state: S<'_>, path: String, label: String, game_id: i64, profile_id: Option<i64>, notes: Option<String>) -> AppResult<i64> {
    let label = label.trim();
    if label.is_empty() {
        return Err(AppError::Invalid("Dê um nome à medição (ex.: \"Antes\", \"Com perfil competitivo\").".into()));
    }
    let meta = std::fs::metadata(&path)?;
    if meta.len() > 200 * 1024 * 1024 {
        return Err(AppError::Invalid("arquivo grande demais".into()));
    }
    let text = std::fs::read_to_string(&path)?;
    let st = parse_frame_csv(&text)?;
    let tool = if text.to_ascii_lowercase().contains("capframex") { "capframex" } else { "presentmon" };
    state.db.with(|c| {
        c.execute(
            "INSERT INTO benchmarks (game_id, label, profile_id, started_at, duration_s, avg_fps, p1_low_fps, p01_low_fps, frametime_ms, tool, notes)
             VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            rusqlite::params![game_id, label, profile_id, st.duration_s.round() as i64, st.avg_fps, st.p1_low_fps, st.p01_low_fps, st.frametime_ms, tool, notes],
        )?;
        Ok(c.last_insert_rowid())
    })
}

#[tauri::command(async)]
pub fn benchmarks_list(state: S<'_>, game_id: Option<i64>) -> AppResult<Vec<Value>> {
    state.db.query_json(
        "SELECT b.*, p.name AS profile_name, g.name AS game_name FROM benchmarks b
         LEFT JOIN performance_profiles p ON p.id = b.profile_id JOIN games g ON g.id = b.game_id
         WHERE ?1 IS NULL OR b.game_id = ?1 ORDER BY b.started_at DESC",
        [game_id],
    )
}

#[tauri::command(async)]
pub fn benchmark_delete(state: S<'_>, id: i64) -> AppResult<()> {
    state.db.with(|c| {
        c.execute("DELETE FROM benchmarks WHERE id = ?1", [id])?;
        Ok(())
    })
}

// ───────────────────────────── Gaming Hub ─────────────────────────────

#[tauri::command(async)]
pub fn games_scan(state: S<'_>) -> AppResult<usize> {
    games::scan(&state.db)
}

#[tauri::command(async)]
pub fn games_list(state: S<'_>) -> AppResult<Vec<Value>> {
    state.db.query_json(
        "SELECT g.*, EXISTS(SELECT 1 FROM favorites f WHERE f.entity_type = 'game' AND f.entity_id = g.id) AS favorite,
                (SELECT count(*) FROM performance_profiles p WHERE p.game_id = g.id) AS profiles,
                (SELECT count(*) FROM benchmarks b WHERE b.game_id = g.id) AS benchmarks
         FROM games g WHERE g.install_path IS NOT NULL OR g.first_class = 1
         ORDER BY g.first_class DESC, favorite DESC, g.name COLLATE NOCASE",
        [],
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frame_stats_from_presentmon_csv() {
        let mut csv = String::from("Application,ProcessID,MsBetweenPresents,Dropped\n");
        // 990 quadros a 4 ms (250 FPS) e 10 a 20 ms
        for _ in 0..990 {
            csv.push_str("cs2.exe,1,4.0,0\n");
        }
        for _ in 0..10 {
            csv.push_str("cs2.exe,1,20.0,0\n");
        }
        let s = parse_frame_csv(&csv).unwrap();
        assert_eq!(s.frames, 1000);
        assert_eq!(s.p1_low_fps, 50.0); // 1% mais lento = os 10 quadros de 20 ms
        assert_eq!(s.avg_fps, 240.4); // 1000 quadros em 4160 ms
        assert!(parse_frame_csv("a,b\n1,2\n").is_err());
    }

    #[test]
    fn actions_are_an_allowlist() {
        let a: Action = serde_json::from_value(json!({ "type": "game_mode", "enabled": true })).unwrap();
        assert_eq!(a, Action::GameMode { enabled: true });
        assert!(serde_json::from_value::<Action>(json!({ "type": "disable_defender" })).is_err());
    }
}
