// Cliente da API do site. Tipos espelham web/server (as estatísticas vêm direto da análise da demo).
import type { MatchAnalysis, PlayerStats } from '../../src/demo/analyze.ts';
import type { Insight, Totals } from '../../src/demo/insights.ts';
import type { Vrs } from '../server/vrs.ts';
import type { MapInfo } from '../server/content.ts';

export type { MatchAnalysis, PlayerStats, Insight, Totals, Vrs, MapInfo };

export interface User { steamid: string; name: string; avatar: string | null; public: number; created_at: string }
export interface MatchMeta {
  id: string; map: string; server: string; match_type: string; played_at: string; played_at_source: 'arquivo' | 'envio';
  rounds: number; score_a: number; score_b: number; uploaded_by: string | null; parser: string; created_at: string;
}
export interface Match extends MatchMeta { analysis: MatchAnalysis; publicProfiles: string[] }
export interface MapRow {
  map: string; matches: number; wins: number; losses: number; winRate: number; rating1: number; adr: number; kastPct: number;
  ctRoundWin: number; tRoundWin: number; ctRounds: number; tRounds: number; ctAdr: number; tAdr: number;
}
export interface PlayerMatch { id: string; map: string; type: string; playedAt: string; result: string; kills: number; deaths: number; assists: number; adr: number; hsPct: number; kastPct: number; rating1: number }
export interface Player {
  user: User; isMe: boolean;
  filters: { from?: string; to?: string; map?: string; type?: string };
  available: { maps: string[]; types: string[]; total: number };
  totals: Totals;
  maps: MapRow[];
  matches: PlayerMatch[];
  report: {
    insights: Insight[];
    lobby: Totals | null;
    comparison: { n: number; recent: Totals; before: Totals } | null;
    consistency: { mean: number; stdev: number; cv: number } | null;
  };
  places: { place: string; kills: number; deaths: number }[];
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'same-origin', ...init });
  const body = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new Error(body?.error ?? `Erro ${res.status}`);
  return body as T;
}
const json = (method: string, data?: unknown): RequestInit => ({ method, headers: data === undefined ? {} : { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });

export interface RecentMatch { id: string; map: string; match_type: string; played_at: string; score_a: number; score_b: number; rounds: number }

/** Contrato usado pelas páginas. O site (servidor) e o arquivo único (local) implementam o mesmo. */
export interface SiteApi {
  me(): Promise<{ user: User | null; devLogin: boolean }>;
  logout(): Promise<unknown>;
  setPublic(pub: boolean): Promise<unknown>;
  deleteAccount(): Promise<unknown>;
  stats(): Promise<{ matches: number; users: number }>;
  recent(): Promise<RecentMatch[]>;
  match(id: string): Promise<Match>;
  deleteMatch(id: string): Promise<unknown>;
  player(steamid: string, f: Record<string, string | undefined>): Promise<Player>;
  ranking(): Promise<Vrs>;
  maps(): Promise<MapInfo[]>;
  upload(file: File, onProgress: (pct: number) => void): Promise<{ id: string; duplicate: boolean }>;
  /** Só no modo local: define qual jogador das demos é você. */
  setMe?(steamid: string): void;
}

/** 'server' = site com login Steam; 'local' = arquivo único que analisa no navegador. */
export const MODE: 'server' | 'local' = 'server';

export const api: SiteApi = {
  me: () => req<{ user: User | null; devLogin: boolean }>('/api/me'),
  logout: () => req('/api/auth/logout', json('POST')),
  setPublic: (pub: boolean) => req('/api/me/public', json('POST', { public: pub })),
  deleteAccount: () => req('/api/me', json('DELETE')),
  stats: () => req<{ matches: number; users: number }>('/api/stats'),
  recent: () => req<RecentMatch[]>('/api/matches/recent'),
  match: (id: string) => req<Match>(`/api/matches/${encodeURIComponent(id)}`),
  deleteMatch: (id: string) => req(`/api/matches/${encodeURIComponent(id)}`, json('DELETE')),
  player: (steamid: string, f: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
    return req<Player>(`/api/players/${encodeURIComponent(steamid)}?${q}`);
  },
  ranking: () => req<Vrs>('/api/ranking'),
  maps: () => req<MapInfo[]>('/api/maps'),

  /** Envia a demo com progresso real do upload (XHR expõe o progresso; fetch não). */
  upload(file, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/demos?lastModified=${file.lastModified}`);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => {
        let body: { error?: string; id?: string; duplicate?: boolean } = {};
        try { body = JSON.parse(xhr.responseText); } catch { /* resposta vazia */ }
        if (xhr.status >= 200 && xhr.status < 300 && body.id) resolve({ id: body.id, duplicate: !!body.duplicate });
        else reject(new Error(body.error ?? `Erro ${xhr.status}`));
      };
      xhr.onerror = () => reject(new Error('Falha de conexão durante o envio.'));
      const fd = new FormData();
      fd.append('demo', file);
      xhr.send(fd);
    });
  },
};

export const TYPE_LABEL: Record<string, string> = { valve: 'Valve (Premier/Competitivo)', faceit: 'FACEIT', outro: 'Outro servidor' };
