//! Monitor de hardware: CPU/RAM/discos/processos (sysinfo), GPU via contadores do Windows (PDH, qualquer
//! fabricante) e temperatura de GPU NVIDIA (NVML). Valores que o sistema não expõe ficam `None`.

use std::sync::Mutex;

use nvml_wrapper::enum_wrappers::device::TemperatureSensor;
use nvml_wrapper::Nvml;
use serde::Serialize;
use sysinfo::{Disks, ProcessesToUpdate, System};
use winreg::enums::HKEY_LOCAL_MACHINE;
use winreg::RegKey;

use crate::util::now_iso;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HwSample {
    pub ts: String,
    pub cpu_pct: f32,
    pub ram_pct: f32,
    pub ram_used_mb: u64,
    pub gpu_pct: Option<f32>,
    pub gpu_mem_used_mb: Option<u64>,
    pub gpu_temp: Option<f32>,
    pub cpu_temp: Option<f32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub name: String,
    pub vram_mb: Option<u64>,
    pub driver_version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskInfo {
    pub name: String,
    pub mount: String,
    pub kind: String,
    pub total_gb: f64,
    pub free_gb: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HwStatic {
    pub cpu_name: String,
    pub cpu_cores: Option<usize>,
    pub cpu_threads: usize,
    pub ram_total_mb: u64,
    pub os: String,
    pub hostname: Option<String>,
    pub gpus: Vec<GpuInfo>,
    pub disks: Vec<DiskInfo>,
    pub gpu_usage_available: bool,
    pub gpu_temp_available: bool,
    pub cpu_temp_available: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcInfo {
    pub pid: u32,
    pub name: String,
    pub cpu_pct: f32,
    pub memory_mb: u64,
}

struct Inner {
    sys: System,
    gpu: Option<pdh::GpuCounters>,
    nvml: Option<Nvml>,
}

pub struct HwMonitor {
    inner: Mutex<Inner>,
}

impl HwMonitor {
    pub fn new() -> Self {
        let mut sys = System::new();
        sys.refresh_cpu_all();
        sys.refresh_memory();
        Self { inner: Mutex::new(Inner { sys, gpu: pdh::GpuCounters::open(), nvml: Nvml::init().ok() }) }
    }

    pub fn sample(&self) -> HwSample {
        let mut g = self.inner.lock().expect("monitor de hardware");
        g.sys.refresh_cpu_usage();
        g.sys.refresh_memory();
        let total = g.sys.total_memory().max(1);
        let used = g.sys.used_memory();
        let (gpu_pct, gpu_mem) = g.gpu.as_mut().map(|c| c.read()).unwrap_or((None, None));
        let gpu_temp = g.nvml.as_ref().and_then(|n| {
            let d = n.device_by_index(0).ok()?;
            d.temperature(TemperatureSensor::Gpu).ok().map(|t| t as f32)
        });
        HwSample {
            ts: now_iso(),
            cpu_pct: g.sys.global_cpu_usage(),
            ram_pct: used as f32 * 100.0 / total as f32,
            ram_used_mb: used / 1_048_576,
            gpu_pct,
            gpu_mem_used_mb: gpu_mem,
            gpu_temp,
            cpu_temp: None,
        }
    }

    pub fn static_info(&self) -> HwStatic {
        let mut g = self.inner.lock().expect("monitor de hardware");
        g.sys.refresh_memory();
        let cpu_name = g.sys.cpus().first().map(|c| c.brand().trim().to_string()).unwrap_or_default();
        let disks = Disks::new_with_refreshed_list()
            .iter()
            .map(|d| DiskInfo {
                name: d.name().to_string_lossy().to_string(),
                mount: d.mount_point().to_string_lossy().to_string(),
                kind: format!("{:?}", d.kind()),
                total_gb: d.total_space() as f64 / 1e9,
                free_gb: d.available_space() as f64 / 1e9,
            })
            .collect();
        HwStatic {
            cpu_name,
            cpu_cores: System::physical_core_count(),
            cpu_threads: g.sys.cpus().len(),
            ram_total_mb: g.sys.total_memory() / 1_048_576,
            os: System::long_os_version().unwrap_or_else(|| "Windows".into()),
            hostname: System::host_name(),
            gpus: gpus_from_registry(),
            disks,
            gpu_usage_available: g.gpu.is_some(),
            gpu_temp_available: g.nvml.is_some(),
            cpu_temp_available: false,
        }
    }

    /// Processos ordenados por CPU ou memória. Faz duas leituras para medir o uso de CPU.
    pub fn processes(&self, sort_by_memory: bool, limit: usize) -> Vec<ProcInfo> {
        let threads = {
            let mut g = self.inner.lock().expect("monitor de hardware");
            g.sys.refresh_processes(ProcessesToUpdate::All, true);
            g.sys.cpus().len().max(1) as f32
        };
        std::thread::sleep(std::time::Duration::from_millis(300));
        let mut g = self.inner.lock().expect("monitor de hardware");
        g.sys.refresh_processes(ProcessesToUpdate::All, true);
        let mut list: Vec<ProcInfo> = g
            .sys
            .processes()
            .values()
            .filter(|p| p.pid().as_u32() != 0)
            .map(|p| ProcInfo {
                pid: p.pid().as_u32(),
                name: p.name().to_string_lossy().to_string(),
                cpu_pct: p.cpu_usage() / threads,
                memory_mb: p.memory() / 1_048_576,
            })
            .collect();
        if sort_by_memory {
            list.sort_by(|a, b| b.memory_mb.cmp(&a.memory_mb));
        } else {
            list.sort_by(|a, b| b.cpu_pct.total_cmp(&a.cpu_pct));
        }
        list.truncate(limit);
        list
    }

    pub fn is_process_running(&self, exe_name: &str) -> bool {
        let mut g = self.inner.lock().expect("monitor de hardware");
        g.sys.refresh_processes(ProcessesToUpdate::All, false);
        g.sys.processes().values().any(|p| p.name().to_string_lossy().eq_ignore_ascii_case(exe_name))
    }
}

/// Placas de vídeo pela chave de classe de vídeo do registro (não exige admin).
fn gpus_from_registry() -> Vec<GpuInfo> {
    const CLASS: &str = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";
    let Ok(class) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(CLASS) else { return vec![] };
    let mut out: Vec<GpuInfo> = class
        .enum_keys()
        .flatten()
        .filter(|k| k.chars().all(|c| c.is_ascii_digit()))
        .filter_map(|k| class.open_subkey(&k).ok())
        .filter_map(|k| {
            let name: String = k.get_value("DriverDesc").ok()?;
            let vram = k
                .get_raw_value("HardwareInformation.qwMemorySize")
                .ok()
                .and_then(|v| v.bytes.get(..8).map(|b| u64::from_le_bytes(b.try_into().unwrap())))
                .or_else(|| k.get_value::<u32, _>("HardwareInformation.MemorySize").ok().map(u64::from));
            Some(GpuInfo { name, vram_mb: vram.map(|b| b / 1_048_576), driver_version: k.get_value("DriverVersion").ok() })
        })
        .filter(|g| !g.name.contains("Basic Display") && !g.name.contains("Remote Display"))
        .collect();
    out.dedup_by(|a, b| a.name == b.name);
    out
}

/// Contadores de desempenho do Windows para GPU (Windows 10 1709+).
mod pdh {
    use windows::core::w;
    use windows::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW,
        PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY,
    };

    const PDH_MORE_DATA: u32 = 0x8000_07D2;

    pub struct GpuCounters {
        query: PDH_HQUERY,
        util: PDH_HCOUNTER,
        mem: PDH_HCOUNTER,
    }

    // Os handles PDH só são usados sob o Mutex do monitor.
    unsafe impl Send for GpuCounters {}

    impl GpuCounters {
        pub fn open() -> Option<Self> {
            unsafe {
                let mut query = PDH_HQUERY::default();
                if PdhOpenQueryW(None, 0, &mut query) != 0 {
                    return None;
                }
                let mut util = PDH_HCOUNTER::default();
                let mut mem = PDH_HCOUNTER::default();
                let ok_util = PdhAddEnglishCounterW(query, w!("\\GPU Engine(*engtype_3D)\\Utilization Percentage"), 0, &mut util) == 0;
                let ok_mem = PdhAddEnglishCounterW(query, w!("\\GPU Adapter Memory(*)\\Dedicated Usage"), 0, &mut mem) == 0;
                if !ok_util {
                    PdhCloseQuery(query);
                    return None;
                }
                PdhCollectQueryData(query);
                Some(Self { query, util, mem: if ok_mem { mem } else { PDH_HCOUNTER::default() } })
            }
        }

        /// (uso % do motor 3D, memória dedicada em MB)
        pub fn read(&mut self) -> (Option<f32>, Option<u64>) {
            unsafe {
                if PdhCollectQueryData(self.query) != 0 {
                    return (None, None);
                }
                let util = sum(self.util).map(|v| v.clamp(0.0, 100.0) as f32);
                let mem = if self.mem.is_invalid() { None } else { sum(self.mem).map(|b| (b / 1_048_576.0) as u64) };
                (util, mem)
            }
        }
    }

    impl Drop for GpuCounters {
        fn drop(&mut self) {
            unsafe {
                PdhCloseQuery(self.query);
            }
        }
    }

    unsafe fn sum(counter: PDH_HCOUNTER) -> Option<f64> {
        let mut size = 0u32;
        let mut count = 0u32;
        let r = PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut count, None);
        if r != PDH_MORE_DATA || size == 0 {
            return None;
        }
        // buffer alinhado para os itens + as strings que o PDH grava depois deles
        let items = (size as usize).div_ceil(std::mem::size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>());
        let mut buf: Vec<PDH_FMT_COUNTERVALUE_ITEM_W> = Vec::with_capacity(items);
        let r = PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut count, Some(buf.as_mut_ptr()));
        if r != 0 {
            return None;
        }
        buf.set_len(count as usize);
        Some(buf.iter().filter(|i| i.FmtValue.CStatus == 0).map(|i| i.FmtValue.Anonymous.doubleValue).sum())
    }
}
