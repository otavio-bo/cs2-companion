// Análise de partida a partir dos eventos de uma demo (.dem).
// Função pura: recebe eventos já extraídos (demo.ts) e devolve estatísticas.
// Nada aqui é estimado: cada número sai de eventos registrados na demo.

export type Side = 'CT' | 'T';

export interface RoundEnd { tick: number; winner: Side; reason: string }
export interface Presence { round: number; steamid: string; name: string; side: Side }
export interface Death {
  tick: number;
  victim: string;
  attacker: string | null;
  assister: string | null;
  flashAssist: boolean;
  headshot: boolean;
  weapon: string;
  victimPlace: string | null;
  attackerPlace: string | null;
}
export interface Hurt { tick: number; victim: string; attacker: string | null; damage: number; healthAfter: number; weapon: string }
export interface Blind { tick: number; victim: string; attacker: string | null; duration: number }
export interface Grenade { tick: number; steamid: string; kind: 'he' | 'flash' | 'smoke' | 'molotov' }

export interface DemoEvents {
  map: string;
  server: string;
  tickrate: number;
  freezeEnds: number[];
  roundEnds: RoundEnd[];
  presence: Presence[];
  deaths: Death[];
  hurts: Hurt[];
  blinds: Blind[];
  grenades: Grenade[];
}

export interface SideStats { rounds: number; roundsWon: number; kills: number; deaths: number; damage: number }
export interface ClutchAttempt { round: number; vs: number; won: boolean; kills: number }

export interface PlayerStats {
  steamid: string;
  name: string;
  team: 'A' | 'B';
  rounds: number;
  roundsWon: number;
  kills: number;
  deaths: number;
  assists: number;
  flashAssists: number;
  headshots: number;
  teamKills: number;
  damage: number;
  damageTaken: number;
  kastRounds: number;
  tradeKills: number;
  tradedDeaths: number;
  firstKills: number;
  firstDeaths: number;
  multikills: { k1: number; k2: number; k3: number; k4: number; k5: number };
  clutches: ClutchAttempt[];
  utility: { he: number; flash: number; smoke: number; molotov: number; damage: number; enemiesFlashed: number; teammatesFlashed: number; blindTime: number };
  sides: { CT: SideStats; T: SideStats };
  weapons: Record<string, number>;
  killPlaces: Record<string, number>;
  deathPlaces: Record<string, number>;
  // derivados
  adr: number;
  kd: number;
  hsPct: number;
  kastPct: number;
  kpr: number;
  dpr: number;
  rating1: number;
}

/** Um abate do round: `t` em segundos desde o fim do freezetime. */
export interface FeedKill { t: number; attacker: string | null; victim: string; weapon: string; headshot: boolean; trade: boolean }
export interface RoundSummary { n: number; winner: Side; reason: string; winnerTeam: 'A' | 'B' | null; feed?: FeedKill[] }

export interface MatchAnalysis {
  map: string;
  server: string;
  matchType: 'valve' | 'faceit' | 'outro';
  rounds: RoundSummary[];
  score: { A: number; B: number };
  teamStartSide: { A: Side; B: Side };
  players: PlayerStats[];
  warnings: string[];
}

/** Constantes públicas do HLTV Rating 1.0 (a fórmula do 2.0 nunca foi publicada). */
const AVG_KPR = 0.679;
const AVG_SPR = 0.317;
const AVG_RMK = 1.277;
/** Janela de troca: morte vingada por um companheiro em até 5 segundos. */
const TRADE_SECONDS = 5;
const UTILITY_WEAPONS = new Set(['hegrenade', 'inferno', 'molotov', 'incgrenade']);

export function rating1(rounds: number, kills: number, deaths: number, mk: PlayerStats['multikills']): number {
  if (rounds <= 0) return 0;
  const killRating = kills / rounds / AVG_KPR;
  const survivalRating = (rounds - deaths) / rounds / AVG_SPR;
  const rmk = (mk.k1 + 4 * mk.k2 + 9 * mk.k3 + 16 * mk.k4 + 25 * mk.k5) / rounds / AVG_RMK;
  return (killRating + 0.7 * survivalRating + rmk) / 2.7;
}

function emptySide(): SideStats {
  return { rounds: 0, roundsWon: 0, kills: 0, deaths: 0, damage: 0 };
}

function newPlayer(steamid: string, name: string, team: 'A' | 'B'): PlayerStats {
  return {
    steamid, name, team,
    rounds: 0, roundsWon: 0, kills: 0, deaths: 0, assists: 0, flashAssists: 0, headshots: 0, teamKills: 0,
    damage: 0, damageTaken: 0, kastRounds: 0, tradeKills: 0, tradedDeaths: 0, firstKills: 0, firstDeaths: 0,
    multikills: { k1: 0, k2: 0, k3: 0, k4: 0, k5: 0 },
    clutches: [],
    utility: { he: 0, flash: 0, smoke: 0, molotov: 0, damage: 0, enemiesFlashed: 0, teammatesFlashed: 0, blindTime: 0 },
    sides: { CT: emptySide(), T: emptySide() },
    weapons: {}, killPlaces: {}, deathPlaces: {},
    adr: 0, kd: 0, hsPct: 0, kastPct: 0, kpr: 0, dpr: 0, rating1: 0,
  };
}

const round2 = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

export function classifyServer(server: string): MatchAnalysis['matchType'] {
  if (/faceit/i.test(server)) return 'faceit';
  if (/^Valve Counter-Strike/i.test(server)) return 'valve';
  return 'outro';
}

export function analyze(ev: DemoEvents): MatchAnalysis {
  const warnings: string[] = [];
  const totalRounds = Math.min(ev.roundEnds.length, ev.freezeEnds.length);
  if (ev.freezeEnds.length > ev.roundEnds.length) warnings.push('A demo termina no meio de um round; esse round foi ignorado.');
  const freeze = ev.freezeEnds.slice(0, totalRounds);

  /** Round (1..N) de um tick: rounds começam no fim do freezetime; o que acontece depois do fim do round conta para ele. */
  const roundOf = (tick: number): number => {
    let lo = 0, hi = freeze.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (freeze[mid]! <= tick) lo = mid + 1; else hi = mid; }
    return lo; // 0 = antes do primeiro round
  };

  // Presença por round
  const sideIn = new Map<number, Map<string, Side>>();
  const names = new Map<string, string>();
  for (const p of ev.presence) {
    if (p.round < 1 || p.round > totalRounds) continue;
    if (!sideIn.has(p.round)) sideIn.set(p.round, new Map());
    sideIn.get(p.round)!.set(p.steamid, p.side);
    names.set(p.steamid, p.name);
  }

  // Times: A = quem começou de CT no primeiro round em que apareceu... decidido pelo lado no round 1 (ou na primeira aparição,
  // convertendo pelo intervalo). Mais simples e robusto: agrupar quem esteve sempre do mesmo lado que outros jogadores.
  const firstSide = new Map<string, { round: number; side: Side }>();
  for (let r = 1; r <= totalRounds; r++) {
    for (const [sid, side] of sideIn.get(r) ?? []) if (!firstSide.has(sid)) firstSide.set(sid, { round: r, side });
  }
  // Lado de A em cada round = lado da maioria dos jogadores que começaram como CT no round 1.
  const r1 = sideIn.get(1) ?? new Map<string, Side>();
  const teamOf = new Map<string, 'A' | 'B'>();
  for (const [sid, side] of r1) teamOf.set(sid, side === 'CT' ? 'A' : 'B');
  const sideOfTeam = (r: number, team: 'A' | 'B'): Side | null => {
    const m = sideIn.get(r);
    if (!m) return null;
    let ct = 0, t = 0;
    for (const [sid, side] of m) if (teamOf.get(sid) === team) side === 'CT' ? ct++ : t++;
    if (ct === t) return null;
    return ct > t ? 'CT' : 'T';
  };
  // Quem entrou depois do round 1: time = o time que estava do mesmo lado naquele round.
  for (const [sid, fs] of firstSide) {
    if (teamOf.has(sid)) continue;
    const a = sideOfTeam(fs.round, 'A');
    teamOf.set(sid, a === null ? (fs.side === 'CT' ? 'A' : 'B') : fs.side === a ? 'A' : 'B');
  }

  const players = new Map<string, PlayerStats>();
  const P = (sid: string) => {
    let p = players.get(sid);
    if (!p) { p = newPlayer(sid, names.get(sid) ?? sid, teamOf.get(sid) ?? 'A'); players.set(sid, p); }
    return p;
  };
  for (const sid of names.keys()) P(sid);

  const byRound = <T extends { tick: number }>(arr: T[]) => {
    const m = new Map<number, T[]>();
    for (const x of [...arr].sort((a, b) => a.tick - b.tick)) {
      const r = roundOf(x.tick);
      if (r < 1 || r > totalRounds) continue;
      if (!m.has(r)) m.set(r, []);
      m.get(r)!.push(x);
    }
    return m;
  };
  const deathsBy = byRound(ev.deaths);
  const hurtsBy = byRound(ev.hurts);
  const blindsBy = byRound(ev.blinds);
  const nadesBy = byRound(ev.grenades);
  const tradeTicks = TRADE_SECONDS * ev.tickrate;

  const rounds: RoundSummary[] = [];
  const score = { A: 0, B: 0 };

  for (let r = 1; r <= totalRounds; r++) {
    const end = ev.roundEnds[r - 1]!;
    const sides = sideIn.get(r) ?? new Map<string, Side>();
    const teamA = sideOfTeam(r, 'A');
    const winnerTeam: 'A' | 'B' | null = teamA === null ? null : end.winner === teamA ? 'A' : 'B';
    if (winnerTeam) score[winnerTeam]++;
    const feed: FeedKill[] = [];
    rounds.push({ n: r, winner: end.winner, reason: end.reason, winnerTeam, feed });

    const alive = new Set(sides.keys());
    const dead = new Set<string>();
    const roundKills = new Map<string, number>();
    const hadAssist = new Set<string>();
    const traded = new Set<string>();
    const recentDeaths: { victim: string; attacker: string; tick: number }[] = [];
    const clutchOf = new Map<Side, ClutchAttempt & { steamid: string }>();
    let firstDone = false;

    for (const d of deathsBy.get(r) ?? []) {
      const vs = sides.get(d.victim);
      const as = d.attacker ? sides.get(d.attacker) : undefined;
      const victim = P(d.victim);
      victim.deaths++;
      if (vs) victim.sides[vs].deaths++;
      if (d.victimPlace) victim.deathPlaces[d.victimPlace] = (victim.deathPlaces[d.victimPlace] ?? 0) + 1;
      dead.add(d.victim);
      alive.delete(d.victim);
      const entry: FeedKill = { t: round2(Math.max(0, d.tick - freeze[r - 1]!) / ev.tickrate, 1), attacker: d.attacker && d.attacker !== d.victim ? d.attacker : null, victim: d.victim, weapon: d.weapon, headshot: d.headshot, trade: false };
      feed.push(entry);

      const enemyKill = !!d.attacker && d.attacker !== d.victim && !!as && !!vs && as !== vs;
      if (d.attacker && d.attacker !== d.victim && as && vs && as === vs) P(d.attacker).teamKills++;
      if (enemyKill) {
        const k = P(d.attacker!);
        k.kills++;
        k.sides[as!].kills++;
        if (d.headshot) k.headshots++;
        k.weapons[d.weapon] = (k.weapons[d.weapon] ?? 0) + 1;
        if (d.attackerPlace) k.killPlaces[d.attackerPlace] = (k.killPlaces[d.attackerPlace] ?? 0) + 1;
        roundKills.set(d.attacker!, (roundKills.get(d.attacker!) ?? 0) + 1);
        if (!firstDone) { firstDone = true; k.firstKills++; victim.firstDeaths++; }
        // troca: o killer agora morto tinha matado um companheiro do atirador há pouco
        for (const prev of recentDeaths) {
          if (prev.attacker === d.victim && d.tick - prev.tick <= tradeTicks && sides.get(prev.victim) === as) {
            if (!traded.has(prev.victim)) { traded.add(prev.victim); P(prev.victim).tradedDeaths++; }
            k.tradeKills++;
            entry.trade = true;
            break;
          }
        }
        recentDeaths.push({ victim: d.victim, attacker: d.attacker!, tick: d.tick });
        // clutch: conta só abates de quem está em clutch
        for (const c of clutchOf.values()) if (c.steamid === d.attacker) c.kills++;
      }
      if (d.assister && d.assister !== d.attacker && sides.get(d.assister) && sides.get(d.assister) !== vs) {
        const a = P(d.assister);
        if (d.flashAssist) a.flashAssists++; else a.assists++;
        hadAssist.add(d.assister);
      }
      // clutch: só durante o round (antes do round_end)
      if (d.tick <= end.tick) {
        for (const side of ['CT', 'T'] as Side[]) {
          if (clutchOf.has(side)) continue;
          const mine = [...alive].filter((s) => sides.get(s) === side);
          const enemies = [...alive].filter((s) => sides.get(s) !== side);
          if (mine.length === 1 && enemies.length >= 1) {
            clutchOf.set(side, { steamid: mine[0]!, round: r, vs: enemies.length, won: false, kills: 0 });
          }
        }
      }
    }
    for (const [side, c] of clutchOf) {
      c.won = end.winner === side;
      const { steamid, ...rest } = c;
      P(steamid).clutches.push(rest);
    }

    // dano: limitado à vida restante (como o placar do jogo)
    const hp = new Map<string, number>();
    for (const h of hurtsBy.get(r) ?? []) {
      const before = hp.get(h.victim) ?? 100;
      const dmg = Math.max(0, Math.min(h.damage, before));
      hp.set(h.victim, h.healthAfter);
      const vs = sides.get(h.victim);
      const as = h.attacker ? sides.get(h.attacker) : undefined;
      if (!h.attacker || h.attacker === h.victim || !as || !vs || as === vs) continue;
      const a = P(h.attacker);
      a.damage += dmg;
      a.sides[as].damage += dmg;
      P(h.victim).damageTaken += dmg;
      if (UTILITY_WEAPONS.has(h.weapon)) a.utility.damage += dmg;
    }
    for (const b of blindsBy.get(r) ?? []) {
      if (!b.attacker || b.attacker === b.victim) continue;
      const as = sides.get(b.attacker), vs = sides.get(b.victim);
      if (!as || !vs) continue;
      const a = P(b.attacker);
      if (as !== vs) { a.utility.enemiesFlashed++; a.utility.blindTime += b.duration; }
      else a.utility.teammatesFlashed++;
    }
    for (const g of nadesBy.get(r) ?? []) {
      if (!sides.has(g.steamid)) continue;
      P(g.steamid).utility[g.kind]++;
    }

    for (const [sid, side] of sides) {
      const p = P(sid);
      p.rounds++;
      p.sides[side].rounds++;
      if (end.winner === side) { p.roundsWon++; p.sides[side].roundsWon++; }
      const k = roundKills.get(sid) ?? 0;
      if (k >= 1) p.multikills[(`k${Math.min(k, 5)}`) as keyof PlayerStats['multikills']]++;
      if (k > 0 || hadAssist.has(sid) || !dead.has(sid) || traded.has(sid)) p.kastRounds++;
    }
  }

  for (const p of players.values()) {
    p.adr = p.rounds ? round2(p.damage / p.rounds, 1) : 0;
    p.kd = p.deaths ? round2(p.kills / p.deaths) : p.kills;
    p.hsPct = p.kills ? round2((p.headshots / p.kills) * 100, 1) : 0;
    p.kastPct = p.rounds ? round2((p.kastRounds / p.rounds) * 100, 1) : 0;
    p.kpr = p.rounds ? round2(p.kills / p.rounds) : 0;
    p.dpr = p.rounds ? round2(p.deaths / p.rounds) : 0;
    p.rating1 = round2(rating1(p.rounds, p.kills, p.deaths, p.multikills));
    p.utility.blindTime = round2(p.utility.blindTime, 1);
  }

  const list = [...players.values()].filter((p) => p.rounds > 0).sort((a, b) => a.team.localeCompare(b.team) || b.rating1 - a.rating1);
  if (list.length < 2) warnings.push('Poucos jogadores encontrados na demo.');
  return {
    map: ev.map,
    server: ev.server,
    matchType: classifyServer(ev.server),
    rounds,
    score,
    teamStartSide: { A: 'CT', B: 'T' },
    players: list,
    warnings,
  };
}
