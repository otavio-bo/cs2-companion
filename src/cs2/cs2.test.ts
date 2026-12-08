import { describe, expect, it } from 'vitest';
import { DEFAULT_XHAIR, fromConvars, fromShareCode, parseConvarText, toConvars, toShareCode } from './crosshair';
import { buildCfg } from './cfg';

describe('crosshair', () => {
  it('lê um código real do formato CSGO', () => {
    const x = fromShareCode('CSGO-O4Jsi-V36wY-rTMGK-9w7qF-jQ8WB');
    expect(x.style).toBe(2);
    expect(x.size).toBeCloseTo(7.4);
    expect(x.dot).toBe(true);
    expect(x.tStyle).toBe(true);
  });

  it('gera um código que volta ao mesmo modelo', () => {
    const x = { ...DEFAULT_XHAIR, size: 3, gap: -3, color: 5, r: 0, g: 255, b: 255, dot: true };
    const code = toShareCode(x);
    expect(code).toMatch(/^CSGO(-[A-Za-z0-9]{5}){5}$/);
    const back = fromShareCode(code);
    expect(back.size).toBeCloseTo(3);
    expect(back.gap).toBeCloseTo(-3);
    expect([back.r, back.g, back.b]).toEqual([0, 255, 255]);
    expect(back.dot).toBe(true);
  });

  it('rejeita código inválido com mensagem amigável', () => {
    expect(() => fromShareCode('CSGO-xxxxx')).toThrow(/inválido/);
  });

  it('convars ida e volta', () => {
    const x = { ...DEFAULT_XHAIR, thickness: 1.5, outline: false };
    expect(fromConvars(toConvars(x))).toEqual(x);
    expect(parseConvarText('cl_crosshairsize "2.5"\ncl_crosshairgap -1')).toEqual({ cl_crosshairsize: '2.5', cl_crosshairgap: '-1' });
  });
});

describe('cfg', () => {
  it('só emite linhas convar valor seguras', () => {
    const cfg = buildCfg({
      sensitivity: 1.25, zoomSensitivity: 1, crosshair: { cl_crosshairsize: '2', cl_bad: 'quit; rm', 'x;y': '1' },
      viewmodel: { viewmodel_fov: 68, viewmodel_offset_x: 2.5, bind: 'exec' },
    });
    expect(cfg).toContain('sensitivity "1.25"');
    expect(cfg).toContain('cl_crosshairsize "2"');
    expect(cfg).toContain('viewmodel_fov "68"');
    expect(cfg).not.toContain('quit');
    expect(cfg).not.toContain('bind');
    for (const l of cfg.split('\n')) expect(l).toMatch(/^(\/\/.*|[a-z0-9_]+ "-?[0-9.]+")$/);
  });
});
