// Espelha as tabelas de DataSync (src-tauri/migrations/0001_initial.sql).

/** Confiabilidade gravada no banco. 'stale' nunca é gravado. */
export type StoredReliability = 'verified' | 'unavailable' | 'demo' | 'user';

/**
 * Confiabilidade efetiva, calculada pelo núcleo (views v_* do SQLite):
 * 'verified' vira 'stale' quando verified_at passa de data_sources.stale_after_hours.
 */
export type Reliability = StoredReliability | 'stale';

export type SourceKind = 'official_api' | 'public_repo' | 'local' | 'licensed_feed' | 'community_feed';

export type SourceAvailability = 'available' | 'requires_key' | 'requires_authorization' | 'not_available';

export type SourceStatus = 'idle' | 'syncing' | 'ok' | 'error' | 'disabled' | 'needs_config';

export interface DataSource {
  id: string;
  name: string;
  kind: SourceKind;
  baseUrl: string | null;
  termsUrl: string | null;
  availability: SourceAvailability;
  availabilityNote: string;
  enabled: boolean;
  status: SourceStatus;
  syncIntervalMinutes: number;
  staleAfterHours: number;
  lastSyncAt: string | null;
  lastSuccessAt: string | null;
  nextSyncAt: string | null;
  consecutiveFailures: number;
  lastError: string | null;
}

/** Bloco de proveniência presente em toda entidade vinda de fonte externa (lido das views v_*). */
export interface Provenance {
  sourceId: string | null;
  sourceName: string | null;
  sourceRef: string | null;
  sourceUrl: string | null;
  fetchedAt: string | null;
  verifiedAt: string | null;
  reliability: StoredReliability;
  /** Use este campo para exibir; nunca recalcule na UI. */
  effectiveReliability: Reliability;
}
