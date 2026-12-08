import type { Tone } from '@/integrations/sourceLabels';
import type { Reliability } from '@/types/datasync';

// Somente apresentação. O cálculo de 'stale' é feito no núcleo (views v_* do SQLite).

export const reliabilityLabel: Record<Reliability, string> = {
  verified: 'Verificado',
  stale: 'Desatualizado',
  unavailable: 'Indisponível',
  demo: 'DEMONSTRATIVO',
  user: 'Seu dado',
};

export const reliabilityTone: Record<Reliability, Tone> = {
  verified: 'positive',
  stale: 'warning',
  unavailable: 'danger',
  demo: 'warning',
  user: 'neutral',
};

/** Pode ser apresentado como dado real de uma fonte externa? Só 'verified'. */
export function isTrustedExternal(r: Reliability): boolean {
  return r === 'verified';
}
