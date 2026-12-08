import type { SourceAvailability, SourceStatus } from '@/types/datasync';

export const availabilityLabel: Record<SourceAvailability, string> = {
  available: 'Disponível',
  requires_key: 'Requer chave',
  requires_authorization: 'Requer autorização',
  not_available: 'Indisponível',
};

export const statusLabel: Record<SourceStatus, string> = {
  idle: 'Aguardando',
  syncing: 'Sincronizando',
  ok: 'OK',
  error: 'Erro',
  disabled: 'Desativada',
  needs_config: 'Requer configuração',
};

export type Tone = 'positive' | 'warning' | 'danger' | 'neutral';

export function availabilityTone(a: SourceAvailability): Tone {
  return a === 'available' ? 'positive' : a === 'not_available' ? 'danger' : 'warning';
}
