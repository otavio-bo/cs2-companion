// Formas dos dados devolvidos pelo núcleo (camelCase). Espelham as consultas em src-tauri/src/commands.
import type { DataSource, Reliability } from './datasync';
import type { MatchAnalysis } from '@/demo/analyze.ts';

export interface SteamAccount { steamId64: string; accountId: number; accountName: string; personaName: string; mostRecent: boolean; }
export interface Cs2Install { installPath: string; cfgDir: string; exe: string; }
export interface Cs2Status {
  steamFound: boolean; steamPath: string | null; install: Cs2Install | null; accounts: SteamAccount[];
  gsiInstalled: boolean; companionCfgPresent: boolean; autoexecHasCompanion: boolean;
}
export interface CurrentConfig {
  accountId: number; filesRead: string[]; sensitivity: number | null; zoomSensitivity: number | null;
  resolutionW: number | null; resolutionH: number | null; aspectRatio: string | null;
  crosshair: Record<string, string>; viewmodel: Record<string, string>; video: Record<string, string>; modifiedAt: string | null;
}
export interface ApplyResult { changeId: number; path: string; cs2Running: boolean; autoexecHasCompanion: boolean; }
export interface LiveState {
  connected: boolean; lastUpdate: string | null; map: string | null; mode: string | null; phase: string | null; round: number | null;
  scoreCt: number; scoreT: number; team: string | null; kills: number; deaths: number; assists: number; mvps: number; damage: number;
  headshotKills: number; lastSavedMatchId: number | null;
}

export interface HwSample { ts: string; cpuPct: number; ramPct: number; ramUsedMb: number; gpuPct: number | null; gpuMemUsedMb: number | null; gpuTemp: number | null; cpuTemp: number | null; }
export interface GpuInfo { name: string; vramMb: number | null; driverVersion: string | null; }
export interface DiskInfo { name: string; mount: string; kind: string; totalGb: number; freeGb: number; }
export interface HwStatic {
  cpuName: string; cpuCores: number | null; cpuThreads: number; ramTotalMb: number; os: string; hostname: string | null;
  gpus: GpuInfo[]; disks: DiskInfo[]; gpuUsageAvailable: boolean; gpuTempAvailable: boolean; cpuTempAvailable: boolean;
}
export interface ProcInfo { pid: number; name: string; cpuPct: number; memoryMb: number; }
export interface HwHistoryRow { ts: string; cpuPct: number | null; gpuPct: number | null; ramPct: number | null; cpuTemp: number | null; gpuTemp: number | null; }

export interface PowerPlan { guid: string; name: string; active: boolean; }
export interface StartupApp { name: string; command: string; enabled: boolean; scope: 'user' | 'machine'; canToggle: boolean; }
export type Action =
  | { type: 'power_plan'; guid: string }
  | { type: 'game_mode'; enabled: boolean }
  | { type: 'gpu_preference'; exe: string; pref: number }
  | { type: 'startup_app'; name: string; enabled: boolean };
export interface Suggestion { id: string; title: string; detail: string; action: Action | null; }
export interface Diagnostics {
  powerPlans: PowerPlan[]; gameMode: boolean; hags: boolean | null; cs2Exe: string | null; cs2GpuPreference: number | null;
  startupApps: StartupApp[]; suggestions: Suggestion[];
}
export interface ChangeRow { id: number; kind: string; target: string; description: string; beforeValue: string | null; afterValue: string | null; profileId: number | null; appliedAt: string; revertedAt: string | null; }
export interface PerfProfile { id: number; gameId: number | null; gameName: string | null; name: string; description: string | null; actions: Action[]; activeChanges: number; createdAt: string; updatedAt: string; }
export interface Benchmark { id: number; gameId: number; gameName: string; label: string; profileId: number | null; profileName: string | null; startedAt: string; durationS: number; avgFps: number; p1LowFps: number | null; p01LowFps: number | null; frametimeMs: number | null; tool: string; notes: string | null; }
export interface Game { id: number; slug: string; name: string; launcher: string; launcherAppId: string | null; installPath: string | null; executable: string | null; firstClass: number; favorite: number; profiles: number; benchmarks: number; lastSeenAt: string | null; }

export interface ProRow {
  id: number; nickname: string; realName: string | null; countryCode: string | null; teamId: number | null; teamName: string | null; teamStanding: number | null;
  sourceName: string | null; sourceUrl: string | null; verifiedAt: string | null; effectiveReliability: Reliability;
  dpi: number | null; sensitivity: number | null; edpi: number | null; zoomSensitivity: number | null; resolutionW: number | null; resolutionH: number | null;
  aspectRatio: string | null; scalingMode: string | null; crosshairCode: string | null; settingsReliability: Reliability | null; settingsSourceName: string | null; favorite: number;
}
export interface ProSettings {
  playerId: number; dpi: number | null; sensitivity: number | null; edpi: number | null; zoomSensitivity: number | null; pollingRateHz: number | null;
  resolutionW: number | null; resolutionH: number | null; aspectRatio: string | null; scalingMode: string | null; refreshRateHz: number | null;
  crosshairCode: string | null; viewmodel: Record<string, unknown> | null; videoSettings: Record<string, unknown> | null; launchOptions: string | null;
  sourceName: string | null; sourceUrl: string | null; verifiedAt: string | null; effectiveReliability: Reliability;
}
export interface ProGear { id: number; gearType: string; productName: string; sourceName: string | null; sourceUrl: string | null; effectiveReliability: Reliability; }
export interface FieldChange { id: number; entityType: string; entityId: number; entityName?: string | null; field: string; oldValue: string | null; newValue: string | null; sourceName: string | null; changedAt: string; }
export interface ProDetail { player: ProRow; settings: ProSettings | null; gear: ProGear[]; history: FieldChange[]; teammates: { id: number; nickname: string }[]; }
export interface RankingRow { standing: number; points: number; sourceUrl: string | null; teamId: number; name: string; effectiveReliability: Reliability; verifiedAt: string | null; roster: string | null; previousStanding: number | null; }
export interface CommunityRepo { id: number; fullName: string; description: string | null; htmlUrl: string; stars: number; license: string | null; topics: string[]; pushedAt: string | null; verifiedAt: string; }

export interface CrosshairRow { id: number; name: string; shareCode: string | null; params: Record<string, unknown>; origin: 'user' | 'pro' | 'library' | 'imported'; playerNickname: string | null; effectiveReliability: Reliability; sourceName: string | null; favorite: number; updatedAt: string; }
export interface ProCrosshair { playerId: number; nickname: string; teamName: string | null; crosshairCode: string; sourceName: string | null; sourceUrl: string | null; verifiedAt: string | null; effectiveReliability: Reliability; }

export interface MatchRow {
  id: number; sourceId: string | null; sourceName: string | null; sourceUrl: string | null; mapName: string | null; gameMode: string | null; playedAt: string;
  durationS: number | null; result: 'win' | 'loss' | 'tie' | null; scoreOwn: number | null; scoreEnemy: number | null; kills: number | null; deaths: number | null;
  assists: number | null; damage: number | null; rounds: number | null; headshotKills: number | null; mvps: number | null; adr: number | null; hsPct: number | null;
  effectiveReliability: Reliability;
}
export interface DemoFile { path: string; name: string; size: number; modifiedAt: string | null; imported: boolean; }
export interface DemoFolder { dir: string | null; files: DemoFile[]; }
export interface MatchDetail {
  id: number; mapName: string | null; playedAt: string; result: 'win' | 'loss' | 'tie' | null; scoreOwn: number | null; scoreEnemy: number | null;
  gameMode: string | null; sourceName: string | null; effectiveReliability: Reliability;
  /** Gravado na importação (só partidas vindas de demo). */
  raw: { file: { name: string; size: number }; me: string; analysis: MatchAnalysis } | null;
}
/** Partida de demo com a análise completa (histórico para evolução, dicas e comparação). */
export interface DemoHistoryRow {
  id: number; mapName: string; playedAt: string; result: 'win' | 'loss' | 'tie' | null; gameMode: string | null;
  raw: { file: { name: string; size: number }; me: string; analysis: MatchAnalysis };
}
export interface MatchFilter { source?: string | null; map?: string | null; from?: string | null; to?: string | null; includeDemo?: boolean; }
export interface StatsSummary { matches: number; wins: number | null; losses: number | null; ties: number | null; kills: number | null; deaths: number | null; assists: number | null; mvps: number | null; demoMatches: number | null; kd: number | null; adr: number | null; hsPct: number | null; winRate: number | null; }
export interface MapStat { mapName: string; matches: number; wins: number; decided: number; kd: number | null; adr: number | null; hsPct: number | null; }
export interface TimelinePoint { id: number; playedAt: string; mapName: string | null; result: string | null; kills: number | null; deaths: number | null; kd: number | null; adr: number | null; hsPct: number | null; effectiveReliability: Reliability; }
export interface Stats { summary: StatsSummary; byMap: MapStat[]; timeline: TimelinePoint[]; }

export interface MapRow { id: string; displayName: string; activeDuty: number; radarAsset: string | null; callouts: number; calloutsPlaced: number; lineups: number; strategies: number; }
export interface Callout { id: number; mapId: string; name: string; area: string | null; x: number | null; y: number | null; }
export interface Lineup { id: number; mapId: string; utilityType: 'smoke' | 'flash' | 'molotov' | 'he'; side: 'T' | 'CT'; site: string | null; title: string; fromX: number | null; fromY: number | null; toX: number | null; toY: number | null; throwType: string | null; instructions: string | null; origin: string; favorite: number; }
export interface Strategy { id: number; mapId: string; side: 'T' | 'CT'; site: string | null; title: string; description: string | null; steps: string[]; lineupIds: number[]; origin: string; author: string | null; favorite: number; }
export interface MapDetail { map: MapRow; callouts: Callout[]; lineups: Lineup[]; strategies: Strategy[]; }

export interface UserProfile { id: 1; nickname: string | null; avatarPath: string | null; steamId64: string | null; faceitId: string | null; faceitNickname: string | null; onboardedAt: string | null; }
export interface Goal { id: number; metric: string; title: string; target: number; baseline: number | null; startsOn: string; endsOn: string | null; status: string; current: number | null; progressPct: number | null; }
export interface Achievement { key: string; title: string; description: string; unlockedAt: string | null; }
export interface Notification { id: number; level: 'info' | 'success' | 'warning' | 'error'; category: string; title: string; body: string | null; link: string | null; createdAt: string; readAt: string | null; }
export interface Activity { id: number; type: string; payload: Record<string, unknown> | null; createdAt: string; }

export interface SourceView extends DataSource { readiness: string | null; hasAdapter: boolean; recordCount: number; }
export interface SyncReport { itemsChecked: number; itemsCreated: number; itemsUpdated: number; itemsUnchanged: number; highlights: string[]; }
export interface SyncRun { id: number; sourceId: string; sourceName: string; trigger: string; startedAt: string; finishedAt: string | null; status: string; itemsChecked: number; itemsCreated: number; itemsUpdated: number; itemsUnchanged: number; error: string | null; }
export interface SecretStatus { name: string; set: boolean; }
