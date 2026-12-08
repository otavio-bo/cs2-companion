/** eDPI = DPI × sensibilidade in-game. Retorna null para entradas inválidas. */
export function edpi(dpi: number | null | undefined, sensitivity: number | null | undefined): number | null {
  if (!dpi || !sensitivity || dpi <= 0 || sensitivity <= 0) return null;
  return Math.round(dpi * sensitivity * 100) / 100;
}

/** Sensibilidade equivalente ao trocar de DPI mantendo o mesmo eDPI. */
export function convertSensitivity(sensitivity: number, fromDpi: number, toDpi: number): number {
  if (sensitivity <= 0 || fromDpi <= 0 || toDpi <= 0) throw new RangeError('valores devem ser positivos');
  return Math.round(((sensitivity * fromDpi) / toDpi) * 1000) / 1000;
}

/** Distância em cm para um giro de 360° no CS2 (yaw = 0.022°/count). */
export function cmPer360(dpi: number, sensitivity: number): number | null {
  if (dpi <= 0 || sensitivity <= 0) return null;
  const countsPer360 = 360 / (0.022 * sensitivity);
  return Math.round((countsPer360 / dpi) * 2.54 * 100) / 100;
}
