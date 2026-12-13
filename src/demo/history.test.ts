import { describe, expect, it } from 'vitest';
import { forReport, recurringPlayers, summarize, timeline, toMatches, type HistoryInput } from './history';
import type { MatchAnalysis, PlayerStats } from './analyze.ts';

const p = (steamid: string, team: 'A' | 'B', kills: number): PlayerStats => ({
  steamid, name: `n-${steamid}`, team, rounds: 20, roundsWon: 10, kills, deaths: 15, assists: 3, flashAssists: 0, headshots: 5, teamKills: 0,
  damage: kills * 100, damageTaken: 1500, kastRounds: 14, tradeKills: 1, tradedDeaths: 1, firstKills: 2, firstDeaths: 2,
  multikills: { k1: 8, k2: 1, k3: 0, k4: 0, k5: 0 }, clutches: [],
  utility: { he: 1, flash: 2, smoke: 1, molotov: 1, damage: 20, enemiesFlashed: 2, teammatesFlashed: 0, blindTime: 3 },
  sides: { CT: { rounds: 10, roundsWon: 5, kills: kills / 2, deaths: 7, damage: kills * 50 }, T: { rounds: 10, roundsWon: 5, kills: kills / 2, deaths: 8, damage: kills * 50 } },
  weapons: {}, killPlaces: {}, deathPlaces: {}, adr: kills * 5, kd: kills / 15, hsPct: 30, kastPct: 70, kpr: kills / 20, dpr: 0.75, rating1: 1,
});

const match = (id: number, day: string, mates: [string, 'A' | 'B'][], myKills: number, result: 'win' | 'loss'): HistoryInput => {
  const analysis: MatchAnalysis = {
    map: 'de_mirage', server: 'Valve', matchType: 'valve', rounds: [], score: { A: 13, B: 7 }, teamStartSide: { A: 'CT', B: 'T' }, warnings: [],
    players: [p('me', 'A', myKills), ...mates.map(([s, t]) => p(s, t, 15))],
  };
  return { id, mapName: 'de_mirage', playedAt: `2026-12-${day}T20:00:00Z`, result, gameMode: 'valve', raw: { me: 'me', analysis } };
};

describe('histórico de demos', () => {
  const rows = [
    match(2, '05', [['amigo', 'A'], ['rival', 'B']], 25, 'win'),
    match(1, '01', [['amigo', 'A'], ['x', 'B']], 10, 'loss'),
    match(3, '09', [['rival', 'A'], ['y', 'B']], 15, 'win'),
  ];

  it('ordena por data, calcula o rating e ignora partidas sem o usuário', () => {
    const ms = toMatches([...rows, { ...rows[0]!, id: 9, raw: { ...rows[0]!.raw, me: 'ninguem' } }]);
    expect(ms.map((m) => m.id)).toEqual([1, 2, 3]);
    expect(ms[1]!.rating).toBeGreaterThan(ms[0]!.rating);
    const tl = timeline(ms, 2);
    expect(tl[2]!.ratingAvg).toBeCloseTo((ms[1]!.rating + ms[2]!.rating) / 2, 2);
  });

  it('monta as entradas do relatório sem o próprio usuário no lobby', () => {
    const { rows: r, lobby } = forReport(toMatches(rows));
    expect(r.map((x) => x.result)).toEqual(['L', 'W', 'W']);
    expect(lobby.some((x) => x.steamid === 'me')).toBe(false);
    expect(lobby).toHaveLength(6);
  });

  it('soma contagens no resumo e acha jogadores recorrentes', () => {
    const ms = toMatches(rows);
    const s = summarize('tudo', ms);
    expect(s.t.kills).toBe(50);
    expect(s.t.wins).toBe(2);
    const mates = recurringPlayers(ms);
    expect(mates.map((m) => m.steamid).sort()).toEqual(['amigo', 'rival']);
    const amigo = mates.find((m) => m.steamid === 'amigo')!;
    expect(amigo.sameTeam).toBe(2);
    expect(amigo.winsSameTeam).toBe(1);
    const rival = mates.find((m) => m.steamid === 'rival')!;
    expect(rival.sameTeam).toBe(1);
  });
});
