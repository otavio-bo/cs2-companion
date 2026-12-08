import { describe, expect, it } from 'vitest';
import { isTrustedExternal, reliabilityLabel, reliabilityTone } from './reliability';
import type { Reliability } from '@/types/datasync';

const all: Reliability[] = ['verified', 'stale', 'unavailable', 'demo', 'user'];

describe('reliability', () => {
  it('tem rótulo e tom para todos os estados', () => {
    for (const r of all) {
      expect(reliabilityLabel[r]).toBeTruthy();
      expect(reliabilityTone[r]).toBeTruthy();
    }
  });
  it('dados demonstrativos são sempre identificados como tal', () => {
    expect(reliabilityLabel.demo).toBe('DEMONSTRATIVO');
  });
  it('só verified conta como dado externo confiável', () => {
    expect(all.filter(isTrustedExternal)).toEqual(['verified']);
  });
});
