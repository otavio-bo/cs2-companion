import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { analyze, rating1, type DemoEvents, type Death } from './analyze.ts';

// Dois times de 2: A = a1,a2 (CT no 1º round), B = b1,b2.
const ID = { a1: '76561190000000001', a2: '76561190000000002', b1: '76561190000000003', b2: '76561190000000004' };

function base(rounds: number, winners: ('CT' | 'T')[]): DemoEvents {
  const freezeEnds = Array.from({ length: rounds }, (_, i) => 1000 + i * 10000);
  const presence: DemoEvents['presence'] = [];
  for (let r = 1; r <= rounds; r++) {
    const swap = r > 1 && rounds >= 2 && r > rounds / 2; // troca de lado na metade
    presence.push(
      { round: r, steamid: ID.a1, name: 'a1', side: swap ? 'T' : 'CT' },
      { round: r, steamid: ID.a2, name: 'a2', side: swap ? 'T' : 'CT' },
      { round: r, steamid: ID.b1, name: 'b1', side: swap ? 'CT' : 'T' },
      { round: r, steamid: ID.b2, name: 'b2', side: swap ? 'CT' : 'T' },
    );
  }
  return {
    map: 'de_mirage', server: 'Valve Counter-Strike 2 test', tickrate: 64,
    freezeEnds,
    roundEnds: winners.map((w, i) => ({ tick: freezeEnds[i]! + 5000, winner: w, reason: 'test' })),
    presence, deaths: [], hurts: [], blinds: [], grenades: [],
  };
}
const death = (tick: number, victim: string, attacker: string | null, extra: Partial<Death> = {}): Death => ({
  tick, victim, attacker, assister: null, flashAssist: false, headshot: false, weapon: 'ak47', victimPlace: null, attackerPlace: null, ...extra,
});

test('troca de lado mantém os times e o placar', () => {
  const ev = base(2, ['CT', 'CT']);
  const a = analyze(ev);
  assert.deepEqual(a.score, { A: 1, B: 1 });
  assert.equal(a.players.find((p) => p.name === 'a1')!.sides.CT.rounds, 1);
  assert.equal(a.players.find((p) => p.name === 'a1')!.sides.T.rounds, 1);
  assert.equal(a.matchType, 'valve');
});

test('dano limitado à vida restante (ADR)', () => {
  const ev = base(1, ['CT']);
  ev.hurts = [
    { tick: 1100, victim: ID.b1, attacker: ID.a1, damage: 40, healthAfter: 60, weapon: 'ak47' },
    { tick: 1200, victim: ID.b1, attacker: ID.a1, damage: 199, healthAfter: 0, weapon: 'awp' },
    { tick: 1300, victim: ID.a2, attacker: ID.a1, damage: 30, healthAfter: 70, weapon: 'ak47' }, // fogo amigo: fora
    { tick: 1400, victim: ID.b2, attacker: ID.a1, damage: 20, healthAfter: 80, weapon: 'hegrenade' },
  ];
  const a1 = analyze(ev).players.find((p) => p.name === 'a1')!;
  assert.equal(a1.damage, 120);
  assert.equal(a1.utility.damage, 20);
  assert.equal(a1.adr, 120);
});

test('first kill, troca, KAST e multikill', () => {
  const ev = base(1, ['CT']);
  ev.deaths = [
    death(1100, ID.a1, ID.b1, { headshot: true }), // b1 abre o round
    death(1200, ID.b1, ID.a2), // a2 troca a1 (100 ticks < 5 s)
    death(1300, ID.b2, ID.a2, { assister: ID.a1 }),
  ];
  const a = analyze(ev);
  const g = (n: string) => a.players.find((p) => p.name === n)!;
  assert.equal(g('b1').firstKills, 1);
  assert.equal(g('a1').firstDeaths, 1);
  assert.equal(g('a2').tradeKills, 1);
  assert.equal(g('a1').tradedDeaths, 1);
  assert.equal(g('a1').kastPct, 100); // morreu, mas foi trocado
  assert.equal(g('b2').kastPct, 0);
  assert.equal(g('a2').multikills.k2, 1);
  assert.equal(g('b1').hsPct, 100);
});

test('clutch 1v2 vencido', () => {
  const ev = base(1, ['CT']);
  ev.deaths = [
    death(1100, ID.a1, ID.b1), // a2 fica 1v2
    death(1200, ID.b1, ID.a2),
    death(1300, ID.b2, ID.a2),
  ];
  const a2 = analyze(ev).players.find((p) => p.name === 'a2')!;
  assert.deepEqual(a2.clutches, [{ round: 1, vs: 2, won: true, kills: 2 }]);
});

test('demo cortada no meio do round gera aviso e ignora o round', () => {
  const ev = base(2, ['CT', 'T']);
  ev.roundEnds = ev.roundEnds.slice(0, 1);
  const a = analyze(ev);
  assert.equal(a.rounds.length, 1);
  assert.equal(a.warnings.length, 1);
});

test('rating 1.0 segue a fórmula pública', () => {
  // jogador médio: KPR 0.679, sobrevive 31.7% ... valor perto de 1
  assert.equal(rating1(0, 0, 0, { k1: 0, k2: 0, k3: 0, k4: 0, k5: 0 }), 0);
  const r = rating1(100, 68, 68, { k1: 40, k2: 10, k3: 2, k4: 0, k5: 0 });
  assert.ok(r > 0.8 && r < 1.2, String(r));
});

// Validação contra uma partida real (fixture pública do awpy, números do csstats.gg).
// Rode com: DEMO_FIXTURE=/caminho/valve-de_mirage-472514809.dem npm test
const fixture = process.env.DEMO_FIXTURE;
test('fixture real: valve de_mirage 13-0', { skip: !fixture || !existsSync(fixture) }, async () => {
  const { extractEvents } = await import('./demo.ts');
  const a = analyze(extractEvents(fixture!));
  assert.equal(a.map, 'de_mirage');
  assert.equal(a.rounds.length, 13);
  assert.deepEqual([a.score.A, a.score.B].sort(), [0, 13]);
  const p = (n: string) => a.players.find((x) => x.name === n)!;
  const o = p('organner.pl free trial');
  assert.deepEqual([o.kills, o.deaths, o.assists], [27, 1, 2]);
  assert.ok(Math.abs(o.adr - 183.2) <= 1);
  assert.ok(Math.abs(o.hsPct - 41) <= 1);
  assert.ok(Math.abs(o.utility.enemiesFlashed - 6) <= 1);
  const b = p('bargota22');
  assert.deepEqual([b.kills, b.deaths, b.assists], [4, 13, 0]);
  assert.ok(Math.abs(b.adr - 34.7) <= 5); // mesma tolerância do awpy
  assert.ok(Math.abs(b.kastPct - 23.1) <= 0.5);
  assert.equal(b.hsPct, 25);
});
