//! CS2: instalação, configuração atual, aplicação de .cfg, GSI e biblioteca de miras.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{activity, S};
use crate::error::{AppError, AppResult};
use crate::native::{cs2, gsi, steam};

#[tauri::command(async)]
pub fn cs2_status() -> cs2::Cs2Status {
    cs2::status()
}

/// Configuração atual lida dos arquivos do jogo. Sem conta informada, usa a mais recente da Steam.
#[tauri::command(async)]
pub fn cs2_read_config(account_id: Option<u32>) -> AppResult<cs2::CurrentConfig> {
    let id = match account_id {
        Some(id) => id,
        None => {
            let sp = steam::steam_path().ok_or_else(|| AppError::NotFound("Steam não encontrada.".into()))?;
            steam::accounts(&sp)
                .first()
                .map(|a| a.account_id)
                .ok_or_else(|| AppError::NotFound("Nenhuma conta Steam encontrada neste computador.".into()))?
        }
    };
    cs2::read_config(id)
}

#[tauri::command(async)]
pub fn cs2_validate_cfg(body: String) -> AppResult<()> {
    cs2::validate_cfg(&body)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyResult {
    change_id: i64,
    path: String,
    cs2_running: bool,
    autoexec_has_companion: bool,
}

/// Grava cs2companion.cfg (com backup). A UI mostra o conteúdo exato e pede confirmação antes.
#[tauri::command(async)]
pub fn cs2_apply_cfg(state: S<'_>, title: String, body: String) -> AppResult<ApplyResult> {
    let change_id = cs2::write_companion_cfg(&state.db, &title, &body)?;
    let install = cs2::require_install()?;
    let st = cs2::status();
    activity(&state.db, "cs2_cfg_applied", json!({ "title": title, "changeId": change_id }));
    Ok(ApplyResult {
        change_id,
        path: install.cfg_dir.join(cs2::COMPANION_CFG).display().to_string(),
        cs2_running: state.hw.is_process_running("cs2.exe"),
        autoexec_has_companion: st.autoexec_has_companion,
    })
}

#[tauri::command(async)]
pub fn cs2_add_autoexec(state: S<'_>) -> AppResult<i64> {
    let id = cs2::add_to_autoexec(&state.db)?;
    activity(&state.db, "cs2_autoexec", json!({ "changeId": id }));
    Ok(id)
}

#[tauri::command(async)]
pub fn cs2_install_gsi(state: S<'_>) -> AppResult<i64> {
    let id = cs2::install_gsi(&state.db)?;
    activity(&state.db, "gsi_installed", json!({ "changeId": id }));
    Ok(id)
}

#[tauri::command(async)]
pub fn gsi_state(state: S<'_>) -> gsi::LiveState {
    state.gsi.lock().map(|g| g.clone()).unwrap_or_default()
}

#[tauri::command(async)]
pub fn cs2_running(state: S<'_>) -> bool {
    state.hw.is_process_running("cs2.exe")
}

// ───────────────────────────── Miras ─────────────────────────────

#[tauri::command(async)]
pub fn crosshairs_list(state: S<'_>) -> AppResult<Vec<Value>> {
    state.db.query_json(
        "SELECT c.*, p.nickname AS player_nickname,
                EXISTS(SELECT 1 FROM favorites f WHERE f.entity_type = 'crosshair' AND f.entity_id = c.id) AS favorite
         FROM v_crosshairs c LEFT JOIN pro_players p ON p.id = c.player_id
         ORDER BY favorite DESC, c.updated_at DESC",
        [],
    )
}

/// Miras de profissionais que têm código publicado por uma fonte (somente leitura).
#[tauri::command(async)]
pub fn crosshairs_pro_codes(state: S<'_>) -> AppResult<Vec<Value>> {
    state.db.query_json(
        "SELECT s.player_id, p.nickname, t.name AS team_name, s.crosshair_code, s.source_name, s.source_url,
                s.verified_at, s.effective_reliability
         FROM v_pro_player_settings s JOIN pro_players p ON p.id = s.player_id LEFT JOIN teams t ON t.id = p.team_id
         WHERE s.crosshair_code IS NOT NULL ORDER BY p.nickname COLLATE NOCASE",
        [],
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrosshairInput {
    id: Option<i64>,
    name: String,
    share_code: Option<String>,
    params: Value,
    origin: Option<String>,
}

pub fn valid_share_code(code: &str) -> bool {
    let c = code.trim();
    let body = c.strip_prefix("CSGO-").map(|b| b.replace('-', "")).or_else(|| c.strip_prefix("CS").map(str::to_owned));
    matches!(body, Some(b) if b.len() >= 25 && b.len() <= 60 && b.chars().all(|ch| ch.is_ascii_alphanumeric()))
}

#[tauri::command(async)]
pub fn crosshair_save(state: S<'_>, input: CrosshairInput) -> AppResult<i64> {
    let name = input.name.trim();
    if name.is_empty() || name.len() > 80 {
        return Err(AppError::Invalid("Dê um nome à mira (até 80 caracteres).".into()));
    }
    if let Some(code) = input.share_code.as_deref() {
        if !valid_share_code(code) {
            return Err(AppError::Invalid("Código de mira inválido.".into()));
        }
    }
    if !input.params.is_object() {
        return Err(AppError::Invalid("parâmetros da mira inválidos".into()));
    }
    let origin = match input.origin.as_deref() {
        Some("imported") => "imported",
        _ => "user",
    };
    let params = input.params.to_string();
    let id = state.db.with(|c| {
        match input.id {
            Some(id) => {
                let n = c.execute(
                    "UPDATE crosshairs SET name = ?1, share_code = ?2, params = ?3, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                     WHERE id = ?4 AND origin IN ('user','imported')",
                    (name, &input.share_code, &params, id),
                )?;
                if n == 0 {
                    return Err(AppError::Invalid("só miras criadas ou importadas por você podem ser editadas".into()));
                }
                Ok(id)
            }
            None => {
                c.execute(
                    "INSERT INTO crosshairs (name, share_code, params, origin, reliability) VALUES (?1, ?2, ?3, ?4, 'user')",
                    (name, &input.share_code, &params, origin),
                )?;
                Ok(c.last_insert_rowid())
            }
        }
    })?;
    if input.id.is_none() {
        activity(&state.db, "crosshair_created", json!({ "id": id, "name": name }));
    }
    Ok(id)
}

#[tauri::command(async)]
pub fn crosshair_delete(state: S<'_>, id: i64) -> AppResult<()> {
    state.db.with(|c| {
        c.execute("DELETE FROM crosshairs WHERE id = ?1 AND origin IN ('user','imported')", [id])?;
        c.execute("DELETE FROM favorites WHERE entity_type = 'crosshair' AND entity_id = ?1", [id])?;
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::valid_share_code;

    #[test]
    fn share_codes() {
        assert!(valid_share_code("CSGO-O4Jsi-V36wY-rTMGK-9w7qF-jQ8WB"));
        assert!(valid_share_code("CSaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));
        assert!(!valid_share_code("CSGO-xx"));
        assert!(!valid_share_code("rm -rf"));
        assert!(!valid_share_code("CS;quit;aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));
    }
}
