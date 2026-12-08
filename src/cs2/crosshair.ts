// Modelo de mira baseado nas convars do CS2 (cl_crosshair*). Códigos de compartilhamento
// são lidos/gerados pela biblioteca csgo-sharecode (MIT); qualquer formato vira convars.
import { crosshairToConVars, decodeCrosshairShareCode, encodeCrosshair, type CrosshairLegacyV1 } from 'csgo-sharecode';

export interface Xhair {
  style: number;          // cl_crosshairstyle (0–5; 4 = estático clássico)
  size: number;           // cl_crosshairsize
  thickness: number;      // cl_crosshairthickness
  gap: number;            // cl_crosshairgap
  dot: boolean;           // cl_crosshairdot
  tStyle: boolean;        // cl_crosshair_t
  outline: boolean;       // cl_crosshair_drawoutline
  outlineThickness: number; // cl_crosshair_outlinethickness
  color: number;          // cl_crosshaircolor (5 = personalizada)
  r: number; g: number; b: number;
  useAlpha: boolean;      // cl_crosshairusealpha
  alpha: number;          // cl_crosshairalpha
  followRecoil: boolean;  // cl_crosshair_recoil
  gapUseWeapon: boolean;  // cl_crosshairgap_useweaponvalue
  splitDistance: number; innerSplitAlpha: number; outerSplitAlpha: number; splitSizeRatio: number; fixedGap: number;
}

export const DEFAULT_XHAIR: Xhair = {
  style: 4, size: 2, thickness: 0.5, gap: -2, dot: false, tStyle: false, outline: true, outlineThickness: 1,
  color: 1, r: 50, g: 250, b: 50, useAlpha: true, alpha: 255, followRecoil: false, gapUseWeapon: false,
  splitDistance: 7, innerSplitAlpha: 0, outerSplitAlpha: 1, splitSizeRatio: 1, fixedGap: 3,
};

/** Cores pré-definidas do jogo (cl_crosshaircolor 0–4). */
export const PRESET_COLORS: [number, number, number][] = [[250, 50, 50], [50, 250, 50], [250, 250, 50], [50, 50, 250], [50, 250, 250]];
export const STYLE_LABELS = ['Padrão (dinâmica)', 'Padrão estática', 'Clássica', 'Clássica dinâmica', 'Clássica estática', 'Clássica (legado)'];

export function rgbOf(x: Xhair): [number, number, number] {
  return x.color >= 0 && x.color <= 4 ? PRESET_COLORS[x.color]! : [x.r, x.g, x.b];
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const n = (v: string | undefined, d: number) => (v === undefined || v.trim() === '' || Number.isNaN(Number(v)) ? d : Number(v));
const bool = (v: string | undefined, d: boolean) => (v === undefined ? d : v.trim() === '1' || v.trim().toLowerCase() === 'true');

export function fromConvars(c: Record<string, string>): Xhair {
  const d = DEFAULT_XHAIR;
  return {
    style: clamp(Math.round(n(c.cl_crosshairstyle, d.style)), 0, 5),
    size: n(c.cl_crosshairsize, d.size),
    thickness: n(c.cl_crosshairthickness, d.thickness),
    gap: n(c.cl_crosshairgap, d.gap),
    dot: bool(c.cl_crosshairdot, d.dot),
    tStyle: bool(c.cl_crosshair_t, d.tStyle),
    outline: bool(c.cl_crosshair_drawoutline, d.outline),
    outlineThickness: n(c.cl_crosshair_outlinethickness, d.outlineThickness),
    color: clamp(Math.round(n(c.cl_crosshaircolor, d.color)), 0, 5),
    r: clamp(Math.round(n(c.cl_crosshaircolor_r, d.r)), 0, 255),
    g: clamp(Math.round(n(c.cl_crosshaircolor_g, d.g)), 0, 255),
    b: clamp(Math.round(n(c.cl_crosshaircolor_b, d.b)), 0, 255),
    useAlpha: bool(c.cl_crosshairusealpha, d.useAlpha),
    alpha: clamp(Math.round(n(c.cl_crosshairalpha, d.alpha)), 0, 255),
    followRecoil: bool(c.cl_crosshair_recoil, d.followRecoil),
    gapUseWeapon: bool(c.cl_crosshairgap_useweaponvalue, d.gapUseWeapon),
    splitDistance: n(c.cl_crosshair_dynamic_splitdist, d.splitDistance),
    innerSplitAlpha: n(c.cl_crosshair_dynamic_splitalpha_innermod, d.innerSplitAlpha),
    outerSplitAlpha: n(c.cl_crosshair_dynamic_splitalpha_outermod, d.outerSplitAlpha),
    splitSizeRatio: n(c.cl_crosshair_dynamic_maxdist_splitratio, d.splitSizeRatio),
    fixedGap: n(c.cl_fixedcrosshairgap, d.fixedGap),
  };
}

const f = (v: number) => String(Math.round(v * 1000) / 1000);
const b = (v: boolean) => (v ? '1' : '0');

export function toConvars(x: Xhair): Record<string, string> {
  return {
    cl_crosshairstyle: f(x.style), cl_crosshairsize: f(x.size), cl_crosshairthickness: f(x.thickness), cl_crosshairgap: f(x.gap),
    cl_crosshairdot: b(x.dot), cl_crosshair_t: b(x.tStyle), cl_crosshair_drawoutline: b(x.outline), cl_crosshair_outlinethickness: f(x.outlineThickness),
    cl_crosshaircolor: f(x.color), cl_crosshaircolor_r: f(x.r), cl_crosshaircolor_g: f(x.g), cl_crosshaircolor_b: f(x.b),
    cl_crosshairusealpha: b(x.useAlpha), cl_crosshairalpha: f(x.alpha), cl_crosshair_recoil: b(x.followRecoil),
    cl_crosshairgap_useweaponvalue: b(x.gapUseWeapon), cl_crosshair_dynamic_splitdist: f(x.splitDistance),
    cl_crosshair_dynamic_splitalpha_innermod: f(x.innerSplitAlpha), cl_crosshair_dynamic_splitalpha_outermod: f(x.outerSplitAlpha),
    cl_crosshair_dynamic_maxdist_splitratio: f(x.splitSizeRatio), cl_fixedcrosshairgap: f(x.fixedGap),
  };
}

export function parseConvarText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^([A-Za-z0-9_]+)\s+"?([^"]*)"?\s*$/);
    if (m) out[m[1]!.toLowerCase()] = m[2]!;
  }
  return out;
}

/** Lê qualquer código (CSGO-… ou formato novo). Lança erro com mensagem amigável se inválido. */
export function fromShareCode(code: string): Xhair {
  try {
    const decoded = decodeCrosshairShareCode(code.trim());
    return fromConvars(parseConvarText(crosshairToConVars(decoded)));
  } catch {
    throw new Error('Código de mira inválido. Copie o código pelo menu de mira do CS2 (Compartilhar ou importar).');
  }
}

/** Gera um código CSGO-… (formato aceito pela importação de mira do CS2). */
export function toShareCode(x: Xhair): string {
  const c: CrosshairLegacyV1 = {
    format: 'legacy-v1',
    length: clamp(x.size, 0, 10), red: x.r, green: x.g, blue: x.b, gap: clamp(x.gap, -12.8, 12.7),
    alphaEnabled: x.useAlpha, alpha: x.alpha, outlineEnabled: x.outline, outline: clamp(x.outlineThickness, 0, 3),
    color: x.color, thickness: clamp(x.thickness, 0, 6.3), centerDotEnabled: x.dot, splitDistance: clamp(Math.round(x.splitDistance), 0, 127),
    followRecoil: x.followRecoil, fixedCrosshairGap: clamp(x.fixedGap, -12.8, 12.7), innerSplitAlpha: clamp(x.innerSplitAlpha, 0, 1),
    outerSplitAlpha: clamp(x.outerSplitAlpha, 0, 1), splitSizeRatio: clamp(x.splitSizeRatio, 0, 1), tStyleEnabled: x.tStyle,
    deployedWeaponGapEnabled: x.gapUseWeapon, style: x.style,
  };
  return encodeCrosshair(c);
}

/**
 * Desenha uma prévia aproximada (1080p, escala `zoom`). O jogo usa a altura da tela como base:
 * 1 unidade de cl_crosshairsize ≈ altura/480 px. A prévia não substitui o teste no jogo.
 */
export function drawCrosshair(ctx: CanvasRenderingContext2D, x: Xhair, cx: number, cy: number, zoom: number) {
  const unit = (1080 / 480) * zoom;
  const len = Math.max(0, x.size * unit);
  const thick = Math.max(zoom, Math.round(x.thickness * unit / 2) * 2 || zoom);
  const gap = (x.gap + 4) * (unit / 2);
  const [r, g, bl] = rgbOf(x);
  const alpha = x.useAlpha ? x.alpha / 255 : 1;
  const ol = x.outline ? Math.max(zoom, x.outlineThickness * zoom) : 0;
  const rects: [number, number, number, number][] = [];
  if (len > 0) {
    rects.push([cx + gap, cy - thick / 2, len, thick]);            // direita
    rects.push([cx - gap - len, cy - thick / 2, len, thick]);      // esquerda
    rects.push([cx - thick / 2, cy + gap, thick, len]);            // baixo
    if (!x.tStyle) rects.push([cx - thick / 2, cy - gap - len, thick, len]); // cima
  }
  if (x.dot) rects.push([cx - thick / 2, cy - thick / 2, thick, thick]);
  ctx.save();
  if (ol > 0) {
    ctx.fillStyle = `rgba(0,0,0,${alpha})`;
    for (const [rx, ry, w, h] of rects) ctx.fillRect(Math.round(rx - ol), Math.round(ry - ol), Math.round(w + ol * 2), Math.round(h + ol * 2));
  }
  ctx.fillStyle = `rgba(${r},${g},${bl},${alpha})`;
  for (const [rx, ry, w, h] of rects) ctx.fillRect(Math.round(rx), Math.round(ry), Math.round(w), Math.round(h));
  ctx.restore();
}
