import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlayerStats } from '../../src/demo/analyze.ts';
import { applyFilters, byMap, report, totals, type PlayerMatchRow } from '../../src/demo/insights.ts';

function stats(o: Partial<PlayerStats> = {}): PlayerStats {
  return {
    steamid: '1', name: 'x', team: 'A', rounds: 20, roundsWon: 10, kills: 15, deaths: 15, assists: 3, flashAssists: 0, headshots: 7, teamKills: 0,
    damage: 1600, damageTaken: 1600, kastRounds: 14, tradeKills: 2, tradedDeaths: 2, firstKills: 2, firstDeaths: 2,
    multikills: { k1: 8, k2: 3, k3: 0, k4: 0, k5: 0 }, clutches: [],
    utility: { he: 4, flash: 6, smoke: 5, molotov: 3, damage: 60, enemiesFlashed: 5, teammatesFlashed: 1, blindTime: 9 },
    sides: { CT: { rounds: 10, roundsWon: 5, kills: 8, deaths: 7, damage: 800 }, T: { rounds: 10, roundsWon: 5, kills: 7, deaths: 8, damage: 800 } },
    weapons: {}, killPlaces: {}, deathPlaces: {}, adr: 80, kd: 1, hsPct: 46.7, kastPct: 70, kpr: 0.75, dpr: 0.75, rating1: 1, ...o,
  };
}
const row = (i: number, s: PlayerStats, map = 'de_mirage', result = 'W'): PlayerMatchRow => ({
  match_id: `m${i}`, result, map, match_type: 'valve', played_at: new Date(Date.UTC(2026, 10, i + 1)).toISOString(), stats: s,
});

test('totais somam contagens brutas, não médias', () => {
  const t = totals([stats({ rounds: 10, damage: 1000 }), stats({ rounds: 30, damage: 1000 })], ['W', 'L']);
  assert.equal(t.adr, 50); // 2000 / 40, e não (100 + 33.3) / 2
  assert.equal(t.winRate, 50);
  assert.equal(t.matches, 2);
});

test('filtros por período, mapa e tipo', () => {
  const rows = [row(0, stats()), row(10, stats(), 'de_nuke'), row(20, stats())];
  assert.equal(applyFilters(rows, { map: 'de_nuke' }).length, 1);
  assert.equal(applyFilters(rows, { from: '2026-11-05' }).length, 2);
  assert.equal(applyFilters(rows, { to: '2026-11-01' }).length, 1);
  assert.equal(applyFilters(rows, { type: 'faceit' }).length, 0);
  assert.equal(byMap(rows).length, 2);
});

test('relatório avisa quando há poucas partidas', () => {
  const r = report([row(0, stats())], []);
  assert.equal(r.insights[0]?.kind, 'aviso');
});

test('relatório aponta dificuldades e tendência com números reais', () => {
  const weak = stats({ headshots: 2, firstKills: 1, firstDeaths: 6, rating1: 0.7 });
  const strong = stats({ kills: 24, deaths: 10, multikills: { k1: 8, k2: 5, k3: 2, k4: 0, k5: 0 }, rating1: 1.3 });
  const rows = [row(0, weak), row(1, weak), row(2, weak), row(3, strong), row(4, strong), row(5, strong)];
  const lobby = Array.from({ length: 30 }, () => stats());
  const r = report(rows, lobby);
  const titles = r.insights.map((i) => i.title).join(' | ');
  assert.match(titles, /Headshot: abaixo/);
  assert.match(titles, /Abertura de round: abaixo/);
  assert.match(titles, /Em evolução/);
  assert.ok(r.insights.filter((i) => i.kind === 'fraco').every((i) => i.training));
  assert.equal(r.comparison?.n, 3);
  assert.ok(r.consistency);
});
