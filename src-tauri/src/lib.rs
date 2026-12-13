//! Núcleo nativo do CS2 Companion. Ver docs/ARCHITECTURE.md.

mod commands;
mod datasync;
mod db;
mod domain;
mod error;
mod http;
mod native;
mod secrets;
mod util;

use std::sync::Arc;
use std::time::Duration;

use tauri::{Emitter, Manager};

use commands::{cs2 as c_cs2, datasync as c_sync, demos as c_demos, maps as c_maps, matches as c_matches, optimizer as c_opt, pro as c_pro, profile as c_profile};
use db::{settings, Database};
use native::hardware::HwMonitor;

/// Amostra o hardware no intervalo configurado, emite `hw://sample` para a UI e
/// grava 1 a cada 5 amostras em `hw_samples` (histórico), respeitando a retenção.
fn start_hw_sampler(app: tauri::AppHandle, db: Database, hw: Arc<HwMonitor>) {
    std::thread::Builder::new()
        .name("hw-sampler".into())
        .spawn(move || {
            let mut n: u64 = 0;
            loop {
                let s = hw.sample();
                let _ = app.emit("hw://sample", &s);
                if n % 5 == 0 {
                    let _ = db.with(|c| {
                        c.execute(
                            "INSERT OR REPLACE INTO hw_samples (ts, cpu_pct, gpu_pct, ram_pct, cpu_temp, gpu_temp) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                            rusqlite::params![s.ts, s.cpu_pct, s.gpu_pct, s.ram_pct, s.cpu_temp, s.gpu_temp],
                        )?;
                        Ok(())
                    });
                }
                if n % 1800 == 0 {
                    let days = settings::get_u64(&db, "hardware.retention_days", 7);
                    let _ = db.with(|c| {
                        c.execute("DELETE FROM hw_samples WHERE ts < strftime('%Y-%m-%dT%H:%M:%fZ','now', ?1)", [format!("-{days} days")])?;
                        Ok(())
                    });
                }
                n = n.wrapping_add(1);
                let secs = settings::get_u64(&db, "hardware.sample_interval_s", 2).clamp(1, 60);
                std::thread::sleep(Duration::from_secs(secs));
            }
        })
        .expect("thread do monitor de hardware");
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            commands::apply_pending_restore(&dir)?;
            let database = Database::open(&dir.join("companion.db"))?;
            let http = http::Http::new()?;
            let hw = Arc::new(HwMonitor::new());

            let port = native::cs2::gsi_port(&database);
            let token = native::cs2::gsi_token(&database)?;
            let gsi = native::gsi::start(app.handle().clone(), database.clone(), port, token);

            start_hw_sampler(app.handle().clone(), database.clone(), hw.clone());
            datasync::runner::start_scheduler(app.handle().clone(), database.clone(), http.clone());

            app.manage(commands::AppState { db: database, http, hw, gsi, data_dir: dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // núcleo
            commands::app_info,
            commands::get_settings,
            commands::set_setting,
            commands::list_notifications,
            commands::mark_notifications_read,
            commands::clear_notifications,
            commands::list_activity,
            commands::backup_database,
            commands::restore_database,
            commands::toggle_favorite,
            commands::list_favorites,
            // CS2 e miras
            c_cs2::cs2_status,
            c_cs2::cs2_read_config,
            c_cs2::cs2_validate_cfg,
            c_cs2::cs2_apply_cfg,
            c_cs2::cs2_add_autoexec,
            c_cs2::cs2_install_gsi,
            c_cs2::gsi_state,
            c_cs2::cs2_running,
            c_cs2::crosshairs_list,
            c_cs2::crosshairs_pro_codes,
            c_cs2::crosshair_save,
            c_cs2::crosshair_delete,
            // hardware, otimizador, Gaming Hub
            c_opt::hw_static,
            c_opt::hw_sample,
            c_opt::hw_processes,
            c_opt::hw_history,
            c_opt::opt_diagnostics,
            c_opt::opt_apply,
            c_opt::changes_list,
            c_opt::change_revert,
            c_opt::profiles_list,
            c_opt::profile_save,
            c_opt::profile_delete,
            c_opt::profile_apply,
            c_opt::profile_revert,
            c_opt::benchmark_import,
            c_opt::benchmarks_list,
            c_opt::benchmark_delete,
            c_opt::games_scan,
            c_opt::games_list,
            // profissionais
            c_pro::pro_list,
            c_pro::pro_detail,
            c_pro::rankings,
            c_pro::community_repos,
            c_pro::demo_load,
            c_pro::demo_clear,
            // partidas
            c_matches::matches_list,
            c_matches::matches_stats,
            c_matches::match_add_manual,
            c_matches::match_delete,
            c_demos::demo_list,
            c_demos::demo_read,
            c_demos::demo_import,
            c_demos::match_detail,
            c_demos::demo_history,
            // mapas
            c_maps::maps_list,
            c_maps::map_detail,
            c_maps::callout_save,
            c_maps::callout_delete,
            c_maps::map_set_radar,
            c_maps::map_radar,
            c_maps::lineup_save,
            c_maps::lineup_delete,
            c_maps::strategy_save,
            c_maps::strategy_delete,
            c_maps::strategies_export,
            c_maps::strategies_import,
            // perfil
            c_profile::profile_get,
            c_profile::profile_update,
            c_profile::onboarding_complete,
            c_profile::goals_list,
            c_profile::goal_create,
            c_profile::goal_set_status,
            c_profile::goal_delete,
            c_profile::achievements_list,
            // Data Sync
            c_sync::list_data_sources,
            c_sync::source_update,
            c_sync::sync_now,
            c_sync::sync_runs,
            c_sync::field_changes,
            c_sync::cache_clear,
            c_sync::secrets_status,
            c_sync::secret_set,
            c_sync::secret_delete,
        ])
        .run(tauri::generate_context!())
        .expect("falha ao iniciar o CS2 Companion");
}
