// Modo local (arquivo único): a demo é lida no navegador por um Web Worker com o demoparser2 em WASM
// e o histórico fica no IndexedDB deste navegador. Mesmo contrato do site (SiteApi), sem servidor.
import { aggregatePlaces, applyFilters, byMap, report, totals, type PlayerMatchRow } from '../../../src/demo/insights.ts';
import { latestFile, parseStandings, type Vrs } from '../../server/vrs.ts';
import type { MatchAnalysis } from '../../../src/demo/analyze.ts';
import type { Match, MapInfo, Player, RecentMatch, SiteApi, User } from '../api';
import ParserWorker from '../../../src/demo/parser.worker.ts?worker&inline';
import MAPS from 'virtual:maps';

export * from '../api';
export const MODE: 'server' | 'local' = 'local';

const PARSER = 'demoparser2 (WASM, no navegador) + analyze v1';
const ME_KEY = 'cs2c.me';
const VRS_KEY = 'cs2c.vrs';
const DEMO_MAGIC = 'PBDEMS2\0';

interface Stored { id: string; sha256: string; played_at: string; played_at_source: 'arquivo' | 'envio'; created_at: string; analysis: MatchAnalysis }

// ---- IndexedDB
let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('cs2-companion', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('matches', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}
async function store<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction('matches', mode).objectStore('matches'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const all = () => store<Stored[]>('readonly', (s) => s.getAll());
const get = (id: string) => store<Stored | undefined>('readonly', (s) => s.get(id));

function toMatch(m: Stored): Match {
  const a = m.analysis;
  return {
    id: m.id, map: a.map, server: a.server, match_type: a.matchType, played_at: m.played_at, played_at_source: m.played_at_source,
    rounds: a.rounds.length, score_a: a.score.A, score_b: a.score.B, uploaded_by: 'local', parser: PARSER, created_at: m.created_at,
    analysis: a, publicProfiles: a.players.map((p) => p.steamid),
  };
}

function rowsFor(list: Stored[], steamid: string): PlayerMatchRow[] {
  const rows: PlayerMatchRow[] = [];
  for (const m of list) {
    const p = m.analysis.players.find((x) => x.steamid === steamid);
    if (!p) continue;
    const mine = p.team === 'A' ? m.analysis.score.A : m.analysis.score.B;
    const theirs = p.team === 'A' ? m.analysis.score.B : m.analysis.score.A;
    rows.push({ match_id: m.id, result: mine > theirs ? 'W' : mine < theirs ? 'L' : 'T', map: m.analysis.map, match_type: m.analysis.matchType, played_at: m.played_at, stats: p });
  }
  return rows.sort((a, b) => a.played_at.localeCompare(b.played_at));
}

function nameOf(list: Stored[], steamid: string): string | null {
  const latest = [...list].sort((a, b) => b.played_at.localeCompare(a.played_at));
  for (const m of latest) { const p = m.analysis.players.find((x) => x.steamid === steamid); if (p) return p.name; }
  return null;
}

async function sha256(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parse(buf: ArrayBuffer): Promise<MatchAnalysis> {
  return new Promise((resolve, reject) => {
    const w = new ParserWorker();
    w.onmessage = (e: MessageEvent<{ ok: boolean; analysis?: MatchAnalysis; error?: string }>) => {
      w.terminate();
      if (e.data.ok) resolve(e.data.analysis!); else reject(new Error(e.data.error));
    };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message || 'Falha ao analisar a demo.')); };
    w.postMessage(buf, [buf]);
  });
}

async function fetchVrs(): Promise<Vrs> {
  const REPO = 'ValveSoftware/counter-strike_regional_standings';
  const cached = (() => { try { return JSON.parse(localStorage.getItem(VRS_KEY) ?? 'null') as Vrs | null; } catch { return null; } })();
  if (cached && Date.now() - Date.parse(cached.fetchedAt) < 6 * 3600_000) return cached;
  try {
    const year = new Date().getUTCFullYear();
    for (const y of [year, year - 1]) {
      const res = await fetch(`https://api.github.com/repos/${REPO}/contents/live/${y}`, { headers: { accept: 'application/vnd.github+json' } });
      if (!res.ok) continue;
      const latest = latestFile(((await res.json()) as { name: string }[]).map((x) => x.name));
      if (!latest) continue;
      const raw = await fetch(`https://raw.githubusercontent.com/${REPO}/main/live/${y}/${latest.file}`);
      if (!raw.ok) throw new Error(`HTTP ${raw.status}`);
      const rows = parseStandings(await raw.text());
      if (rows.length < 10) throw new Error('o formato do ranking mudou');
      let previous = cached?.previous;
      if (cached && cached.asOf !== latest.asOf) previous = Object.fromEntries(cached.rows.map((r) => [r.team, r.standing]));
      const v: Vrs = { asOf: latest.asOf, sourceUrl: `https://github.com/${REPO}/blob/main/live/${y}/${latest.file}`, fetchedAt: new Date().toISOString(), rows: rows.slice(0, 100), previous };
      localStorage.setItem(VRS_KEY, JSON.stringify(v));
      return v;
    }
    throw new Error('nenhum arquivo de ranking encontrado');
  } catch (e) {
    if (cached) return cached; // sem internet: mostra a última edição baixada
    throw new Error(`Não foi possível baixar o ranking da Valve (${e instanceof Error ? e.message : e}).`);
  }
}

export const api: SiteApi = {
  async me() {
    const steamid = localStorage.getItem(ME_KEY);
    if (!steamid) return { user: null, devLogin: false };
    const name = nameOf(await all(), steamid);
    const user: User = { steamid, name: name ?? 'Você', avatar: null, public: 1, created_at: '' };
    return { user, devLogin: false };
  },
  setMe(steamid: string) { localStorage.setItem(ME_KEY, steamid); },
  async logout() { localStorage.removeItem(ME_KEY); },
  async setPublic() { /* sem perfis públicos no modo local */ },
  async deleteAccount() {
    localStorage.removeItem(ME_KEY);
    localStorage.removeItem(VRS_KEY);
    await store('readwrite', (s) => s.clear());
  },
  async stats() {
    const list = await all();
    return { matches: list.length, users: new Set(list.flatMap((m) => m.analysis.players.map((p) => p.steamid))).size };
  },
  async recent(): Promise<RecentMatch[]> {
    return (await all()).sort((a, b) => b.played_at.localeCompare(a.played_at)).slice(0, 20).map((m) => ({
      id: m.id, map: m.analysis.map, match_type: m.analysis.matchType, played_at: m.played_at, score_a: m.analysis.score.A, score_b: m.analysis.score.B, rounds: m.analysis.rounds.length,
    }));
  },
  async match(id) {
    const m = await get(id);
    if (!m) throw new Error('Partida não encontrada neste navegador.');
    return toMatch(m);
  },
  async deleteMatch(id) { await store('readwrite', (s) => s.delete(id)); },
  async player(steamid, f): Promise<Player> {
    const list = await all();
    const allRows = rowsFor(list, steamid);
    const name = nameOf(list, steamid);
    if (!name) throw new Error('Nenhuma partida deste jogador neste navegador.');
    const rows = applyFilters(allRows, { from: f.from, to: f.to, map: f.map, type: f.type });
    const ids = new Set(rows.map((r) => r.match_id));
    const lobby = list.filter((m) => ids.has(m.id)).flatMap((m) => m.analysis.players.filter((p) => p.steamid !== steamid));
    return {
      user: { steamid, name, avatar: null, public: 1, created_at: '' },
      isMe: localStorage.getItem(ME_KEY) === steamid,
      filters: f,
      available: { maps: [...new Set(allRows.map((r) => r.map))].sort(), types: [...new Set(allRows.map((r) => r.match_type))].sort(), total: allRows.length },
      totals: totals(rows.map((r) => r.stats), rows.map((r) => r.result)),
      maps: byMap(rows),
      matches: rows.map((r) => ({
        id: r.match_id, map: r.map, type: r.match_type, playedAt: r.played_at, result: r.result,
        kills: r.stats.kills, deaths: r.stats.deaths, assists: r.stats.assists, adr: r.stats.adr, hsPct: r.stats.hsPct, kastPct: r.stats.kastPct, rating1: r.stats.rating1,
      })).reverse(),
      report: report(rows, lobby),
      places: aggregatePlaces(rows.map((r) => r.stats)),
    };
  },
  ranking: fetchVrs,
  async maps(): Promise<MapInfo[]> { return MAPS; },
  async upload(file, onProgress) {
    onProgress(10);
    const buf = await file.arrayBuffer();
    if (new TextDecoder('latin1').decode(new Uint8Array(buf, 0, 8)) !== DEMO_MAGIC) throw new Error('Não é uma demo de CS2 (formato PBDEMS2).');
    const sha = await sha256(buf);
    const id = sha.slice(0, 12);
    if (await get(id)) return { id, duplicate: true };
    onProgress(100); // leitura concluída: a página passa a mostrar "Analisando…"
    let analysis: MatchAnalysis;
    try { analysis = await parse(buf); } catch (e) {
      throw new Error(`Não foi possível ler esta demo. Ela pode estar corrompida ou ser de outro jogo. (${e instanceof Error ? e.message : e})`);
    }
    if (analysis.rounds.length === 0 || analysis.players.length < 2) throw new Error('A demo não tem rounds completos para analisar.');
    const valid = file.lastModified > Date.parse('2023-09-01') && file.lastModified <= Date.now() + 86400_000;
    const now = new Date().toISOString();
    await store('readwrite', (s) => s.put({ id, sha256: sha, played_at: valid ? new Date(file.lastModified).toISOString() : now, played_at_source: valid ? 'arquivo' : 'envio', created_at: now, analysis } satisfies Stored));
    return { id, duplicate: false };
  },
};
