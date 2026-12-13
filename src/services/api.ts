import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '@/native/runtime';
import type { AppInfo } from '@/types/app';
import type * as M from '@/types/models';

export class NotInTauriError extends Error {
  constructor() {
    super('Recurso nativo indisponível: a interface está rodando fora do app desktop.');
    this.name = 'NotInTauriError';
  }
}

/** Erro serializado pelo núcleo Rust (src-tauri/src/error.rs). */
export interface CoreError { kind: string; message: string; }

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) throw new NotInTauriError();
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    const err = e as Partial<CoreError>;
    throw new Error(err?.message ?? String(e));
  }
}

export const api = {
  // núcleo
  appInfo: () => call<AppInfo>('app_info'),
  getSettings: () => call<Record<string, unknown>>('get_settings'),
  setSetting: (key: string, value: unknown) => call<void>('set_setting', { key, value }),
  notifications: (unreadOnly = false) => call<M.Notification[]>('list_notifications', { unreadOnly }),
  markNotificationsRead: (id?: number) => call<void>('mark_notifications_read', { id: id ?? null }),
  clearNotifications: () => call<void>('clear_notifications'),
  activity: (limit = 50) => call<M.Activity[]>('list_activity', { limit }),
  backupDatabase: (path: string) => call<string>('backup_database', { path }),
  restoreDatabase: (path: string) => call<void>('restore_database', { path }),
  toggleFavorite: (entityType: string, entityId: number) => call<boolean>('toggle_favorite', { entityType, entityId }),

  // CS2
  cs2Status: () => call<M.Cs2Status>('cs2_status'),
  cs2ReadConfig: (accountId?: number) => call<M.CurrentConfig>('cs2_read_config', { accountId: accountId ?? null }),
  cs2ValidateCfg: (body: string) => call<void>('cs2_validate_cfg', { body }),
  cs2ApplyCfg: (title: string, body: string) => call<M.ApplyResult>('cs2_apply_cfg', { title, body }),
  cs2AddAutoexec: () => call<number>('cs2_add_autoexec'),
  cs2InstallGsi: () => call<number>('cs2_install_gsi'),
  gsiState: () => call<M.LiveState>('gsi_state'),
  cs2Running: () => call<boolean>('cs2_running'),

  // miras
  crosshairs: () => call<M.CrosshairRow[]>('crosshairs_list'),
  crosshairsProCodes: () => call<M.ProCrosshair[]>('crosshairs_pro_codes'),
  crosshairSave: (input: { id?: number; name: string; shareCode: string | null; params: Record<string, unknown>; origin?: string }) =>
    call<number>('crosshair_save', { input }),
  crosshairDelete: (id: number) => call<void>('crosshair_delete', { id }),

  // hardware e otimizador
  hwStatic: () => call<M.HwStatic>('hw_static'),
  hwSample: () => call<M.HwSample>('hw_sample'),
  hwProcesses: (sortByMemory = true, limit = 25) => call<M.ProcInfo[]>('hw_processes', { sortByMemory, limit }),
  hwHistory: (minutes = 60) => call<M.HwHistoryRow[]>('hw_history', { minutes }),
  diagnostics: () => call<M.Diagnostics>('opt_diagnostics'),
  applyAction: (action: M.Action) => call<number>('opt_apply', { action }),
  changes: (limit = 100) => call<M.ChangeRow[]>('changes_list', { limit }),
  revertChange: (id: number) => call<void>('change_revert', { id }),
  profiles: () => call<M.PerfProfile[]>('profiles_list'),
  profileSave: (input: { id?: number; name: string; description?: string | null; gameId?: number | null; actions: M.Action[] }) =>
    call<number>('profile_save', { input }),
  profileDelete: (id: number) => call<void>('profile_delete', { id }),
  profileApply: (id: number) => call<{ applied: number[]; errors: string[] }>('profile_apply', { id }),
  profileRevert: (id: number) => call<number>('profile_revert', { id }),
  benchmarkImport: (path: string, label: string, gameId: number, profileId?: number | null, notes?: string | null) =>
    call<number>('benchmark_import', { path, label, gameId, profileId: profileId ?? null, notes: notes ?? null }),
  benchmarks: (gameId?: number) => call<M.Benchmark[]>('benchmarks_list', { gameId: gameId ?? null }),
  benchmarkDelete: (id: number) => call<void>('benchmark_delete', { id }),
  gamesScan: () => call<number>('games_scan'),
  games: () => call<M.Game[]>('games_list'),

  // profissionais
  proList: (filter: Record<string, unknown>) => call<{ items: M.ProRow[]; total: number }>('pro_list', { filter }),
  proDetail: (id: number) => call<M.ProDetail>('pro_detail', { id }),
  rankings: (limit = 30) => call<{ asOf: string | null; items: M.RankingRow[] }>('rankings', { limit }),
  communityRepos: () => call<M.CommunityRepo[]>('community_repos'),
  demoLoad: () => call<void>('demo_load'),
  demoClear: () => call<void>('demo_clear'),

  // partidas
  matches: (filter: M.MatchFilter, limit = 200) => call<M.MatchRow[]>('matches_list', { filter, limit }),
  stats: (filter: M.MatchFilter) => call<M.Stats>('matches_stats', { filter }),
  matchAdd: (m: Record<string, unknown>) => call<number>('match_add_manual', { m }),
  matchDelete: (id: number) => call<void>('match_delete', { id }),
  demoList: () => call<M.DemoFolder>('demo_list'),
  /** Bytes da demo (o núcleo só aceita .dem com cabeçalho do CS2). */
  demoRead: (path: string) => call<ArrayBuffer>('demo_read', { path }),
  demoImport: (input: { sha256: string; me: string; path: string; rememberMe: boolean; auto: boolean; analysis: unknown }) =>
    call<{ id: number; duplicate: boolean; replacedGsi: number | null }>('demo_import', { input }),
  matchDetail: (id: number) => call<M.MatchDetail>('match_detail', { id }),
  demoHistory: (map: string | null, from: string | null) => call<M.DemoHistoryRow[]>('demo_history', { map, from }),

  // mapas
  maps: () => call<M.MapRow[]>('maps_list'),
  mapDetail: (id: string) => call<M.MapDetail>('map_detail', { id }),
  calloutSave: (c: { id?: number | null; mapId: string; name: string; area?: string | null; x?: number | null; y?: number | null }) =>
    call<number>('callout_save', { id: c.id ?? null, mapId: c.mapId, name: c.name, area: c.area ?? null, x: c.x ?? null, y: c.y ?? null }),
  calloutDelete: (id: number) => call<void>('callout_delete', { id }),
  mapSetRadar: (mapId: string, path: string) => call<void>('map_set_radar', { mapId, path }),
  mapRadar: (mapId: string) => call<string | null>('map_radar', { mapId }),
  lineupSave: (l: Record<string, unknown>) => call<number>('lineup_save', { l }),
  lineupDelete: (id: number) => call<void>('lineup_delete', { id }),
  strategySave: (s: Record<string, unknown>) => call<number>('strategy_save', { s }),
  strategyDelete: (id: number) => call<void>('strategy_delete', { id }),
  strategiesExport: (ids: number[], path: string) => call<number>('strategies_export', { ids, path }),
  strategiesImport: (path: string) => call<number>('strategies_import', { path }),

  // perfil
  profile: () => call<M.UserProfile>('profile_get'),
  profileUpdate: (p: { nickname?: string | null; steamId64?: string | null; faceitNickname?: string | null }) => call<void>('profile_update', { p }),
  onboardingComplete: () => call<void>('onboarding_complete'),
  goals: () => call<M.Goal[]>('goals_list'),
  goalCreate: (g: { metric: string; title: string; target: number; startsOn: string; endsOn?: string | null }) => call<number>('goal_create', { g }),
  goalSetStatus: (id: number, status: string) => call<void>('goal_set_status', { id, status }),
  goalDelete: (id: number) => call<void>('goal_delete', { id }),
  achievements: () => call<M.Achievement[]>('achievements_list'),

  // Data Sync
  listDataSources: () => call<M.SourceView[]>('list_data_sources'),
  sourceUpdate: (id: string, enabled?: boolean, intervalMinutes?: number) =>
    call<void>('source_update', { id, enabled: enabled ?? null, intervalMinutes: intervalMinutes ?? null }),
  syncNow: (id: string) => call<M.SyncReport>('sync_now', { id }),
  syncRuns: (sourceId?: string, limit = 50) => call<M.SyncRun[]>('sync_runs', { sourceId: sourceId ?? null, limit }),
  fieldChanges: (limit = 100) => call<M.FieldChange[]>('field_changes', { limit }),
  cacheClear: () => call<number>('cache_clear'),
  secretsStatus: () => call<M.SecretStatus[]>('secrets_status'),
  secretSet: (name: string, value: string) => call<void>('secret_set', { name, value }),
  secretDelete: (name: string) => call<void>('secret_delete', { name }),
};
