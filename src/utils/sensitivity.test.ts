import { describe, expect, it } from 'vitest';
import { cmPer360, convertSensitivity, edpi } from './sensitivity';

describe('sensitivity', () => {
  it('calcula eDPI', () => {
    expect(edpi(800, 1.25)).toBe(1000);
    expect(edpi(400, 2.2)).toBe(880);
    expect(edpi(0, 1)).toBeNull();
    expect(edpi(800, null)).toBeNull();
  });
  it('converte sensibilidade entre DPIs', () => {
    expect(convertSensitivity(2, 400, 800)).toBe(1);
    expect(() => convertSensitivity(1, 0, 800)).toThrow(RangeError);
  });
  it('calcula cm/360', () => {
    expect(cmPer360(800, 1.25)).toBeCloseTo(41.56, 1);
    expect(cmPer360(0, 1)).toBeNull();
  });
});
