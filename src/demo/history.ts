// Histórico das partidas importadas de demo: evolução, comparação e jogadores recorrentes.
// Só usa números lidos das demos; médias são feitas somando contagens brutas (ver insights.ts).
import type { MatchAnalysis, PlayerStats } from './analyze.ts';
import { totals, type PlayerMatchRow, type Totals } from './insights.ts';
import { rateMatch } from './rating.ts';

export interface HistoryInput {
  id: number; mapName: string; playedAt: string; result: 'win' | 'loss' | 'tie' | null; gameMode: string | null;
  raw: { me: string; analysis: MatchAnalysis };
}

export interface HistoryMatch {
  id: number; map: string; playedAt: string; result: 'win' | 'loss' | 'tie' | null;
  me: PlayerStats; rating: number; analysis: MatchAnalysis; meId: string;
}

const RESULT = { win: 'W', loss: 'L', tie: 'T' } as const;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Partidas em que o usuário aparece, da mais antiga para a mais recente. */
export function toMatches(rows: HistoryInput[]): HistoryMatch[] {
  const out: HistoryMatch[] = [];
  for (const r of rows) {
    const a = r.raw?.analysis;
    const me = a?.players.find((p) => p.steamid === r.raw.me);
    if (!a || !me || me.rounds === 0) continue;
    const rating = rateMatch(a.players).get(me.steamid)?.rating ?? 0;
    out.push({ id: r.id, map: r.mapName, playedAt: r.playedAt, result: r.result, me, rating, analysis: a, meId: r.raw.me });
  }
  return out.sort((x, y) => x.playedAt.localeCompare(y.playedAt));
}

/** Formato usado pelo relatório de dicas (insights.report): as partidas e os outros jogadores delas. */
export function forReport(ms: HistoryMatch[]): { rows: PlayerMatchRow[]; lobby: PlayerStats[] } {
  return {
    rows: ms.map((m) => ({ match_id: String(m.id), result: m.result ? RESULT[m.result] : 'T', map: m.map, match_type: m.analysis.matchType, played_at: m.playedAt, stats: m.me })),
    lobby: ms.flatMap((m) => m.analysis.players.filter((p) => p.steamid !== m.meId && p.rounds > 0)),
  };
}

/** Uma linha por partida, com a média móvel do Rating CS2C nas últimas `window` partidas. */
export function timeline(ms: HistoryMatch[], window = 10) {
  return ms.map((m, i) => {
    const slice = ms.slice(Math.max(0, i - window + 1), i + 1);
    return {
      id: m.id, playedAt: m.playedAt, map: m.map, rating: m.rating, rating1: m.me.rating1, adr: m.me.adr, kast: m.me.kastPct, hs: m.me.hsPct,
      ratingAvg: r2(slice.reduce((s, x) => s + x.rating, 0) / slice.length),
    };
  });
}

/** Rating CS2C médio e vitórias por mapa (complementa insights.byMap, que traz lados e ADR). */
export function ratingByMap(ms: HistoryMatch[]): Record<string, number> {
  const g = new Map<string, number[]>();
  for (const m of ms) g.set(m.map, [...(g.get(m.map) ?? []), m.rating]);
  return Object.fromEntries([...g].map(([k, v]) => [k, r2(v.reduce((s, x) => s + x, 0) / v.length)]));
}

export interface Summary { label: string; matches: number; rating: number; t: Totals }

/** Resumo de um conjunto de partidas: Rating CS2C médio e totais somados. */
export function summarize(label: string, ms: HistoryMatch[]): Summary {
  return {
    label, matches: ms.length,
    rating: ms.length ? r2(ms.reduce((s, m) => s + m.rating, 0) / ms.length) : 0,
    t: totals(ms.map((m) => m.me), ms.map((m) => (m.result ? RESULT[m.result] : 'T'))),
  };
}

export interface Mate {
  steamid: string; name: string; together: number; sameTeam: number; winsSameTeam: number; decidedSameTeam: number;
  /** Rating CS2C médio dele nas partidas com você. */
  theirRating: number;
  /** Seu Rating CS2C médio quando ele está no seu time. */
  myRatingWith: number | null;
}

/** Jogadores que aparecem em pelo menos `min` das suas partidas (amigos, rivais frequentes). */
export function recurringPlayers(ms: HistoryMatch[], min = 2): Mate[] {
  const acc = new Map<string, { name: string; together: number; sameTeam: number; wins: number; decided: number; theirs: number[]; mine: number[] }>();
  for (const m of ms) {
    const ratings = rateMatch(m.analysis.players);
    for (const p of m.analysis.players) {
      if (p.steamid === m.meId || p.rounds === 0) continue;
      const e = acc.get(p.steamid) ?? { name: p.name, together: 0, sameTeam: 0, wins: 0, decided: 0, theirs: [], mine: [] };
      e.name = p.name;
      e.together++;
      e.theirs.push(ratings.get(p.steamid)?.rating ?? 0);
      if (p.team === m.me.team) {
        e.sameTeam++;
        e.mine.push(m.rating);
        if (m.result === 'win' || m.result === 'loss') { e.decided++; if (m.result === 'win') e.wins++; }
      }
      acc.set(p.steamid, e);
    }
  }
  const avg = (xs: number[]) => r2(xs.reduce((s, x) => s + x, 0) / xs.length);
  return [...acc]
    .filter(([, e]) => e.together >= min)
    .map(([steamid, e]) => ({
      steamid, name: e.name, together: e.together, sameTeam: e.sameTeam, winsSameTeam: e.wins, decidedSameTeam: e.decided,
      theirRating: avg(e.theirs), myRatingWith: e.mine.length ? avg(e.mine) : null,
    }))
    .sort((a, b) => b.together - a.together || b.sameTeam - a.sameTeam);
}
