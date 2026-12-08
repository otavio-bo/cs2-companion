//! Integração com o Windows: hardware, Steam/CS2, GSI, jogos e alterações com restauração.
//! Regra: nunca ler nem escrever na memória do processo do jogo.

pub mod changes;
pub mod cs2;
pub mod games;
pub mod gsi;
pub mod hardware;
pub mod steam;
pub mod system_tweaks;
pub mod vdf;

/// Verificação manual na máquina real: `cargo test real_machine -- --ignored --nocapture`
#[cfg(test)]
mod real_machine {
    #[test]
    #[ignore]
    fn real_machine() {
        let st = super::cs2::status();
        println!("steam={:?} cs2={:?} gsi={} contas={}", st.steam_path, st.install.as_ref().map(|i| &i.cfg_dir), st.gsi_installed, st.accounts.len());
        if let Some(acc) = st.accounts.first() {
            let cfg = super::cs2::read_config(acc.account_id).expect("config");
            println!("sens={:?} zoom={:?} res={:?}x{:?} aspect={:?} crosshair_keys={} viewmodel_keys={} arquivos={:?}",
                cfg.sensitivity, cfg.zoom_sensitivity, cfg.resolution_w, cfg.resolution_h, cfg.aspect_ratio, cfg.crosshair.len(), cfg.viewmodel.len(), cfg.files_read);
        }
        let games = super::games::detect();
        println!("jogos detectados: {}", games.len());
        let hw = super::hardware::HwMonitor::new();
        std::thread::sleep(std::time::Duration::from_millis(500));
        let s = hw.sample();
        let info = hw.static_info();
        println!("cpu={} ({:?}c/{}t) ram={}MB gpus={:?} os={}", info.cpu_name, info.cpu_cores, info.cpu_threads, info.ram_total_mb, info.gpus.iter().map(|g| (&g.name, g.vram_mb)).collect::<Vec<_>>(), info.os);
        println!("amostra: cpu={:.1}% ram={:.1}% gpu={:?}% vram_usada={:?}MB gpu_temp={:?} gpu_disp={} discos={}", s.cpu_pct, s.ram_pct, s.gpu_pct, s.gpu_mem_used_mb, s.gpu_temp, info.gpu_usage_available, info.disks.len());
        let p = hw.processes(false, 3);
        println!("top cpu: {:?}", p.iter().map(|p| (&p.name, p.cpu_pct)).collect::<Vec<_>>());
        println!("planos: {:?}", super::system_tweaks::power_plans().unwrap().iter().map(|p| (&p.name, p.active)).collect::<Vec<_>>());
        println!("modo de jogo={} hags={:?} inicializacao={}", super::system_tweaks::game_mode_enabled(), super::system_tweaks::hags_enabled(), super::system_tweaks::startup_apps().len());
    }
}
