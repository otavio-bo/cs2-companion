// Ranking oficial da Valve (VRS), publicado em github.com/ValveSoftware/counter-strike_regional_standings.
// Mesma lógica do app desktop (src-tauri/src/datasync/adapters/valve_vrs.rs).
import type { Db } from './db.ts';

const REPO = 'ValveSoftware/counter-strike_regional_standings';
const CACHE_KEY = 'valve_vrs';
const REFRESH_MS = 6 * 3600_000;

export interface VrsRow { standing: number; points: number; team: string; roster: string[] }
export interface Vrs { asOf: string; sourceUrl: string; fetchedAt: string; rows: VrsRow[]; previous?: Record<string, number> }

export function parseStandings(md: string): VrsRow[] {
  const rows: VrsRow[] = [];
  for (const line of md.split('\n')) {
    const cols = line.split('|').map((c) => c.trim());
    if (cols.length < 6) continue;
    const standing = Number(cols[1]), points = Number(cols[2]);
    if (!Number.isInteger(standing) || !Number.isFinite(points) || !cols[3]) continue;
    rows.push({ standing, points, team: cols[3], roster: (cols[4] ?? '').split(',').map((s) => s.trim()).filter(Boolean) });
  }
  return rows;
}

export function latestFile(names: string[]): { asOf: string; file: string } | null {
  let best: { asOf: string; file: string } | null = null;
  for (const n of names) {
    const m = /^standings_global_(\d{4})_(\d{2})_(\d{2})\.md$/.exec(n);
    if (!m) continue;
    const asOf = `${m[1]}-${m[2]}-${m[3]}`;
    if (!best || asOf > best.asOf) best = { asOf, file: n };
  }
  return best;
}

async function getJson(url: string) {
  const res = await fetch(url, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'cs2-companion-web' }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  return res.json();
}

export async function refresh(db: Db): Promise<Vrs> {
  const year = new Date().getUTCFullYear();
  for (const y of [year, year - 1]) {
    let list: { name: string }[];
    try { list = (await getJson(`https://api.github.com/repos/${REPO}/contents/live/${y}`)) as { name: string }[]; } catch { continue; }
    const latest = latestFile(list.map((x) => x.name));
    if (!latest) continue;
    const raw = await fetch(`https://raw.githubusercontent.com/${REPO}/main/live/${y}/${latest.file}`, { signal: AbortSignal.timeout(15_000) });
    if (!raw.ok) throw new Error(`HTTP ${raw.status} ao baixar o ranking`);
    const rows = parseStandings(await raw.text());
    if (rows.length < 10) throw new Error('o formato do ranking mudou: menos de 10 equipes lidas');
    const old = current(db);
    let previous = old?.previous;
    if (old && old.asOf !== latest.asOf) previous = Object.fromEntries(old.rows.map((r) => [r.team, r.standing]));
    const vrs: Vrs = { asOf: latest.asOf, sourceUrl: `https://github.com/${REPO}/blob/main/live/${y}/${latest.file}`, fetchedAt: new Date().toISOString(), rows: rows.slice(0, 100), previous };
    db.cacheSet(CACHE_KEY, JSON.stringify(vrs));
    return vrs;
  }
  throw new Error('nenhum arquivo de ranking encontrado no repositório da Valve');
}

export function current(db: Db): Vrs | null {
  const c = db.cacheGet(CACHE_KEY);
  return c ? (JSON.parse(c.value) as Vrs) : null;
}

/** Atualiza ao iniciar e a cada 6 horas; falhas só ficam no log (o último ranking continua no ar). */
export function schedule(db: Db, log: (msg: string) => void) {
  const run = () => refresh(db).then((v) => log(`ranking VRS: edição ${v.asOf}`)).catch((e) => log(`ranking VRS: ${e.message}`));
  const c = db.cacheGet(CACHE_KEY);
  if (!c || Date.now() - Date.parse(c.fetched_at) > REFRESH_MS) void run();
  return setInterval(run, REFRESH_MS).unref();
}
