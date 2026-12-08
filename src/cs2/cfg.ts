// Monta o conteúdo do cs2companion.cfg. O núcleo valida de novo antes de gravar (só `convar valor`).

export interface CfgParts {
  sensitivity?: number | null;
  zoomSensitivity?: number | null;
  crosshair?: Record<string, string> | null;
  viewmodel?: Record<string, unknown> | null;
}

const VIEWMODEL_KEYS = ['viewmodel_fov', 'viewmodel_offset_x', 'viewmodel_offset_y', 'viewmodel_offset_z', 'viewmodel_presetpos', 'cl_righthand'];
const SAFE_VALUE = /^-?[0-9]+(\.[0-9]+)?$/;

export function buildCfg(p: CfgParts): string {
  const lines: string[] = [];
  if (p.sensitivity != null && p.sensitivity > 0 && p.sensitivity < 100) {
    lines.push('// Sensibilidade', `sensitivity "${round(p.sensitivity)}"`);
  }
  if (p.zoomSensitivity != null && p.zoomSensitivity > 0 && p.zoomSensitivity < 10) {
    lines.push(`zoom_sensitivity_ratio "${round(p.zoomSensitivity)}"`);
  }
  if (p.crosshair && Object.keys(p.crosshair).length) {
    lines.push('// Mira');
    for (const [k, v] of Object.entries(p.crosshair)) if (/^cl_[a-z0-9_]+$/.test(k) && SAFE_VALUE.test(v)) lines.push(`${k} "${v}"`);
  }
  if (p.viewmodel) {
    const vm = Object.entries(p.viewmodel).filter(([k, v]) => VIEWMODEL_KEYS.includes(k) && SAFE_VALUE.test(String(v)));
    if (vm.length) {
      lines.push('// Viewmodel');
      for (const [k, v] of vm) lines.push(`${k} "${v}"`);
    }
  }
  return lines.join('\n');
}

function round(v: number): string {
  return String(Math.round(v * 10000) / 10000);
}
