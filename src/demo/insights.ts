// Agregação do histórico de um jogador: totais, mapas, evolução, comparação de períodos e relatório.
// Regras: somar contagens brutas (nunca média de médias); comparar só com dados reais
// (as próprias partidas e os outros jogadores das mesmas partidas); dizer quando faltam dados.
import { rating1, type PlayerStats } from './analyze.ts';

export interface PlayerMatchRow {
  match_id: string;
  result: string;
  map: string;
  match_type: string;
  played_at: string;
  stats: PlayerStats;
}

export interface Filters { from?: string; to?: string; map?: string; type?: string }

export interface Totals {
  matches: number; wins: number; losses: number; ties: number; winRate: number;
  rounds: number; kills: number; deaths: number; assists: number; flashAssists: number; headshots: number;
  damage: number; damageTaken: number; kastRounds: number; firstKills: number; firstDeaths: number;
  tradeKills: number; tradedDeaths: number;
  multikills: PlayerStats['multikills'];
  clutches: { vs: number; attempts: number; won: number }[];
  utility: PlayerStats['utility'];
  sides: PlayerStats['sides'];
  adr: number; kd: number; hsPct: number; kastPct: number; kpr: number; dpr: number; rating1: number;
  openingSuccess: number; utilityPerRound: number;
}

const r1 = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const pct = (a: number, b: number) => (b ? r1((a / b) * 100) : 0);

export function applyFilters(rows: PlayerMatchRow[], f: Filters): PlayerMatchRow[] {
  return rows.filter((r) =>
    (!f.from || r.played_at >= f.from) &&
    (!f.to || r.played_at <= f.to + 'T23:59:59.999Z') &&
    (!f.map || r.map === f.map) &&
    (!f.type || r.match_type === f.type));
}

export function totals(stats: PlayerStats[], results: string[] = []): Totals {
  const t: Totals = {
    matches: stats.length, wins: 0, losses: 0, ties: 0, winRate: 0,
    rounds: 0, kills: 0, deaths: 0, assists: 0, flashAssists: 0, headshots: 0, damage: 0, damageTaken: 0, kastRounds: 0,
    firstKills: 0, firstDeaths: 0, tradeKills: 0, tradedDeaths: 0,
    multikills: { k1: 0, k2: 0, k3: 0, k4: 0, k5: 0 },
    clutches: [1, 2, 3, 4, 5].map((vs) => ({ vs, attempts: 0, won: 0 })),
    utility: { he: 0, flash: 0, smoke: 0, molotov: 0, damage: 0, enemiesFlashed: 0, teammatesFlashed: 0, blindTime: 0 },
    sides: { CT: { rounds: 0, roundsWon: 0, kills: 0, deaths: 0, damage: 0 }, T: { rounds: 0, roundsWon: 0, kills: 0, deaths: 0, damage: 0 } },
    adr: 0, kd: 0, hsPct: 0, kastPct: 0, kpr: 0, dpr: 0, rating1: 0, openingSuccess: 0, utilityPerRound: 0,
  };
  for (const r of results) r === 'W' ? t.wins++ : r === 'L' ? t.losses++ : t.ties++;
  for (const s of stats) {
    for (const k of ['rounds', 'kills', 'deaths', 'assists', 'flashAssists', 'headshots', 'damage', 'damageTaken', 'kastRounds', 'firstKills', 'firstDeaths', 'tradeKills', 'tradedDeaths'] as const) t[k] += s[k];
    for (const k of Object.keys(t.multikills) as (keyof Totals['multikills'])[]) t.multikills[k] += s.multikills[k];
    for (const k of Object.keys(t.utility) as (keyof Totals['utility'])[]) t.utility[k] += s.utility[k];
    for (const side of ['CT', 'T'] as const) for (const k of Object.keys(t.sides[side]) as (keyof Totals['sides']['CT'])[]) t.sides[side][k] += s.sides[side][k];
    for (const c of s.clutches) { const slot = t.clutches[Math.min(c.vs, 5) - 1]; if (!slot) continue; slot.attempts++; if (c.won) slot.won++; }
  }
  t.winRate = pct(t.wins, t.wins + t.losses + t.ties);
  t.adr = t.rounds ? r1(t.damage / t.rounds) : 0;
  t.kd = t.deaths ? r1(t.kills / t.deaths, 2) : t.kills;
  t.hsPct = pct(t.headshots, t.kills);
  t.kastPct = pct(t.kastRounds, t.rounds);
  t.kpr = t.rounds ? r1(t.kills / t.rounds, 2) : 0;
  t.dpr = t.rounds ? r1(t.deaths / t.rounds, 2) : 0;
  t.rating1 = r1(rating1(t.rounds, t.kills, t.deaths, t.multikills), 2);
  t.openingSuccess = pct(t.firstKills, t.firstKills + t.firstDeaths);
  t.utilityPerRound = t.rounds ? r1((t.utility.he + t.utility.flash + t.utility.smoke + t.utility.molotov) / t.rounds, 2) : 0;
  t.utility.blindTime = r1(t.utility.blindTime);
  return t;
}

export function byMap(rows: PlayerMatchRow[]) {
  const groups = new Map<string, PlayerMatchRow[]>();
  for (const r of rows) { if (!groups.has(r.map)) groups.set(r.map, []); groups.get(r.map)!.push(r); }
  return [...groups].map(([map, rs]) => {
    const t = totals(rs.map((r) => r.stats), rs.map((r) => r.result));
    return {
      map, matches: t.matches, wins: t.wins, losses: t.losses, winRate: t.winRate, rating1: t.rating1, adr: t.adr, kastPct: t.kastPct,
      ctRoundWin: pct(t.sides.CT.roundsWon, t.sides.CT.rounds), tRoundWin: pct(t.sides.T.roundsWon, t.sides.T.rounds),
      ctRounds: t.sides.CT.rounds, tRounds: t.sides.T.rounds,
      ctAdr: t.sides.CT.rounds ? r1(t.sides.CT.damage / t.sides.CT.rounds) : 0, tAdr: t.sides.T.rounds ? r1(t.sides.T.damage / t.sides.T.rounds) : 0,
    };
  }).sort((a, b) => b.matches - a.matches || b.winRate - a.winRate);
}

function mean(xs: number[]) { return xs.reduce((a, b) => a + b, 0) / (xs.length || 1); }
function stdev(xs: number[]) { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); }

export interface Insight { kind: 'forte' | 'fraco' | 'tendencia' | 'consistencia' | 'aviso'; title: string; detail: string; training?: string }

/** Mínimo de partidas para conclusões; abaixo disso o relatório avisa em vez de concluir. */
export const MIN_MATCHES = 3;

export function report(rows: PlayerMatchRow[], lobby: PlayerStats[]) {
  const out: Insight[] = [];
  const me = totals(rows.map((r) => r.stats), rows.map((r) => r.result));
  if (rows.length < MIN_MATCHES) {
    out.push({ kind: 'aviso', title: 'Poucos dados', detail: `São ${rows.length} partida(s) no filtro. Envie pelo menos ${MIN_MATCHES} demos para o relatório tirar conclusões.` });
    return { insights: out, lobby: null, comparison: null, consistency: null };
  }
  const lb = totals(lobby);
  const cmp = (label: string, mine: number, theirs: number, higherIsBetter: boolean, unit: string, training: string, tolerance: number) => {
    const diff = mine - theirs;
    if (Math.abs(diff) < tolerance) return;
    const good = higherIsBetter ? diff > 0 : diff < 0;
    out.push({
      kind: good ? 'forte' : 'fraco',
      title: `${label}: ${good ? 'acima' : 'abaixo'} dos outros jogadores das suas partidas`,
      detail: `Você: ${r1(mine)}${unit} · média deles: ${r1(theirs)}${unit} (${rows.length} partidas, ${lobby.length} registros de outros jogadores).`,
      training: good ? undefined : training,
    });
  };
  cmp('ADR', me.adr, lb.adr, true, '', 'Busque trocar dano antes de recuar e use granadas no início dos rounds para causar dano sem se expor.', 8);
  cmp('KAST', me.kastPct, lb.kastPct, true, '%', 'Jogue mais perto de um companheiro para ser trocado quando morrer e evite duelos isolados sem informação.', 5);
  cmp('Headshot', me.hsPct, lb.hsPct, true, '%', 'Treine posicionamento da mira na altura da cabeça (pré-mira) e tiros de toque em mapas de aim.', 6);
  cmp('Abertura de round', me.openingSuccess, lb.openingSuccess, true, '% de duelos de abertura vencidos', 'Você perde muitos duelos de abertura: evite dar o primeiro pico sem flash ou sem um companheiro pronto para trocar.', 8);
  cmp('Dano com utilitária por round', me.rounds ? me.utility.damage / me.rounds : 0, lb.rounds ? lb.utility.damage / lb.rounds : 0, true, '', 'Aprenda 2 ou 3 granadas HE e molotovs de execução por mapa (veja a aba de mapas).', 2);
  cmp('Mortes por round', me.dpr, lb.dpr, false, '', 'Você morre em muitos rounds: priorize sobreviver com informação e jogue o pós-plant com calma.', 0.06);

  if (me.utility.teammatesFlashed > me.utility.enemiesFlashed && me.utility.flash >= 5) {
    out.push({ kind: 'fraco', title: 'Flashes cegando o próprio time', detail: `Cegou ${me.utility.teammatesFlashed} companheiros e ${me.utility.enemiesFlashed} inimigos.`, training: 'Treine pop-flashes (lançadas por cima de paredes) e avise o time antes de jogar.' });
  }
  const clutchTotal = me.clutches.reduce((a, c) => a + c.attempts, 0);
  const clutchWon = me.clutches.reduce((a, c) => a + c.won, 0);
  const lbClutchT = lb.clutches.reduce((a, c) => a + c.attempts, 0);
  const lbClutchW = lb.clutches.reduce((a, c) => a + c.won, 0);
  if (clutchTotal >= 5 && lbClutchT >= 5) cmp('Clutches vencidos', pct(clutchWon, clutchTotal), pct(lbClutchW, lbClutchT), true, '%', 'Em clutch, use o tempo e o som: isole um inimigo por vez em vez de ir para duelos duplos.', 8);

  const ct = pct(me.sides.CT.roundsWon, me.sides.CT.rounds), t = pct(me.sides.T.roundsWon, me.sides.T.rounds);
  if (me.sides.CT.rounds >= 24 && me.sides.T.rounds >= 24 && Math.abs(ct - t) >= 10) {
    const worse = ct < t ? 'CT' : 'TR';
    out.push({ kind: 'fraco', title: `Lado ${worse} mais fraco`, detail: `Rounds vencidos: CT ${ct}% · TR ${t}%.`, training: worse === 'CT' ? 'Revise posições de defesa e retakes do seu mapa mais jogado.' : 'Revise execuções e o uso de utilitária no ataque.' });
  }

  // Tendência: últimas N contra as N anteriores
  let comparison = null;
  if (rows.length >= 4) {
    const n = Math.min(10, Math.floor(rows.length / 2));
    const recent = totals(rows.slice(-n).map((r) => r.stats), rows.slice(-n).map((r) => r.result));
    const before = totals(rows.slice(-2 * n, -n).map((r) => r.stats), rows.slice(-2 * n, -n).map((r) => r.result));
    comparison = { n, recent, before };
    const d = recent.rating1 - before.rating1;
    if (Math.abs(d) >= 0.08) {
      out.push({ kind: 'tendencia', title: d > 0 ? 'Em evolução' : 'Em queda', detail: `Rating 1.0 nas últimas ${n} partidas: ${recent.rating1} (antes: ${before.rating1}). ADR ${recent.adr} (antes: ${before.adr}).` });
    }
  }

  // Consistência: variação do rating partida a partida
  let consistency = null;
  if (rows.length >= 5) {
    const ratings = rows.map((r) => r.stats.rating1);
    const sd = stdev(ratings), m = mean(ratings);
    const cv = m ? sd / m : 0;
    consistency = { mean: r1(m, 2), stdev: r1(sd, 2), cv: r1(cv, 2) };
    if (cv >= 0.35) {
      out.push({ kind: 'consistencia', title: 'Desempenho inconsistente', detail: `O rating varia muito entre partidas (média ${r1(m, 2)}, desvio ${r1(sd, 2)}).`, training: 'Mantenha a mesma rotina antes de jogar (aquecimento, config) e observe em que mapas e lados as partidas ruins se concentram.' });
    } else if (cv <= 0.2) {
      out.push({ kind: 'consistencia', title: 'Desempenho consistente', detail: `O rating varia pouco entre partidas (média ${r1(m, 2)}, desvio ${r1(sd, 2)}).` });
    }
  }

  const maps = byMap(rows).filter((m) => m.matches >= 2);
  if (maps.length >= 2) {
    const sorted = [...maps].sort((a, b) => b.winRate - a.winRate || b.rating1 - a.rating1);
    const best = sorted[0]!, worst = sorted[sorted.length - 1]!;
    if (best.map !== worst.map) {
      out.push({ kind: 'forte', title: `Melhor mapa: ${best.map}`, detail: `${best.winRate}% de vitórias em ${best.matches} partidas, rating ${best.rating1}.` });
      out.push({ kind: 'fraco', title: `Mapa mais difícil: ${worst.map}`, detail: `${worst.winRate}% de vitórias em ${worst.matches} partidas, rating ${worst.rating1}.`, training: 'Estude os callouts e as estratégias desse mapa na aba de mapas antes da próxima partida nele.' });
    }
  }

  return { insights: out, lobby: lb, comparison, consistency };
}

/** Regiões do mapa (nomes da própria demo) onde o jogador mais abate e morre. */
export function aggregatePlaces(stats: { killPlaces: Record<string, number>; deathPlaces: Record<string, number> }[]) {
  const m = new Map<string, { place: string; kills: number; deaths: number }>();
  for (const s of stats) {
    for (const [p, n] of Object.entries(s.killPlaces)) { const e = m.get(p) ?? { place: p, kills: 0, deaths: 0 }; e.kills += n; m.set(p, e); }
    for (const [p, n] of Object.entries(s.deathPlaces)) { const e = m.get(p) ?? { place: p, kills: 0, deaths: 0 }; e.deaths += n; m.set(p, e); }
  }
  return [...m.values()].sort((a, b) => b.kills + b.deaths - (a.kills + a.deaths)).slice(0, 15);
}
