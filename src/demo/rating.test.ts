import { describe, expect, it } from 'vitest';
import { rateMatch } from './rating';
import type { PlayerStats } from './analyze.ts';

const player = (steamid: string, o: Partial<PlayerStats> = {}): PlayerStats => ({
  steamid, name: steamid, team: 'A', rounds: 20, roundsWon: 10, kills: 15, deaths: 15, assists: 4, flashAssists: 0,
  headshots: 6, teamKills: 0, damage: 1600, damageTaken: 1600, kastRounds: 14, tradeKills: 2, tradedDeaths: 2,
  firstKills: 2, firstDeaths: 2, multikills: { k1: 8, k2: 2, k3: 1, k4: 0, k5: 0 }, clutches: [],
  utility: { he: 0, flash: 0, smoke: 0, molotov: 0, damage: 0, enemiesFlashed: 0, teammatesFlashed: 0, blindTime: 0 },
  sides: { CT: { rounds: 10, roundsWon: 5, kills: 7, deaths: 7, damage: 800 }, T: { rounds: 10, roundsWon: 5, kills: 8, deaths: 8, damage: 800 } },
  weapons: {}, killPlaces: {}, deathPlaces: {}, adr: 80, kd: 1, hsPct: 40, kastPct: 70, kpr: 0.75, dpr: 0.75, rating1: 1,
  ...o,
});

describe('Rating CS2C', () => {
  it('dá 1.00 a quem joga exatamente na média da partida', () => {
    const r = rateMatch([player('a'), player('b'), player('c')]);
    expect(r.get('a')!.rating).toBe(1);
    expect(r.get('a')!.components.every((c) => c.value === 1)).toBe(true);
  });

  it('premia quem abate, causa dano, sobrevive e decide rounds', () => {
    const star = player('star', {
      kills: 28, deaths: 9, damage: 2700, kastRounds: 18, firstKills: 6, firstDeaths: 1, tradeKills: 4,
      multikills: { k1: 6, k2: 5, k3: 3, k4: 1, k5: 0 }, clutches: [{ round: 7, vs: 2, won: true, kills: 2 }],
    });
    const weak = player('weak', { kills: 6, deaths: 19, damage: 700, kastRounds: 8, firstKills: 0, firstDeaths: 5, tradeKills: 0, multikills: { k1: 6, k2: 0, k3: 0, k4: 0, k5: 0 } });
    const r = rateMatch([star, player('m1'), player('m2'), weak]);
    expect(r.get('star')!.rating).toBeGreaterThan(1.3);
    expect(r.get('weak')!.rating).toBeLessThan(0.7);
    expect(r.get('m1')!.rating).toBeGreaterThan(r.get('weak')!.rating);
  });

  it('limita um componente isolado e ignora jogadores sem rounds', () => {
    const ace = player('ace', { multikills: { k1: 0, k2: 0, k3: 0, k4: 0, k5: 1 } });
    const none = { k1: 0, k2: 0, k3: 0, k4: 0, k5: 0 };
    const r = rateMatch([ace, ...['b', 'c', 'd', 'e'].map((id) => player(id, { multikills: none })), player('spec', { rounds: 0 })]);
    expect(r.get('ace')!.components.find((c) => c.key === 'multikill')!.value).toBe(2.5);
    expect(r.has('spec')).toBe(false);
  });
});
