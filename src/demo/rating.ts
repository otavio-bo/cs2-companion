// Rating CS2C: nota de desempenho por partida, no espírito do HLTV Rating 3.0 (vários componentes, 1.00 = média).
// A fórmula da HLTV não é pública, então esta é própria e aberta. Cada componente compara o jogador com a média
// dos jogadores DESTA partida (1.00 = média do lobby), usando só números lidos da demo. Nada é estimado.
import type { PlayerStats } from './analyze.ts';

export type ComponentKey = 'kills' | 'damage' | 'survival' | 'kast' | 'multikill' | 'impact';

export interface RatingComponent { key: ComponentKey; label: string; hint: string; weight: number; value: number }
export interface PlayerRating { steamid: string; rating: number; components: RatingComponent[] }

const DEF: { key: ComponentKey; label: string; hint: string; weight: number; raw: (p: PlayerStats) => number }[] = [
  { key: 'kills', label: 'Abates', hint: 'abates por round', weight: 1, raw: (p) => p.kills / p.rounds },
  { key: 'damage', label: 'Dano', hint: 'dano por round (ADR)', weight: 1, raw: (p) => p.damage / p.rounds },
  { key: 'survival', label: 'Sobrevivência', hint: 'rounds em que sobreviveu', weight: 0.7, raw: (p) => Math.max(0, p.rounds - p.deaths) / p.rounds },
  { key: 'kast', label: 'KAST', hint: 'rounds com abate, assistência, sobrevivência ou morte trocada', weight: 0.7, raw: (p) => p.kastRounds / p.rounds },
  {
    key: 'multikill', label: 'Multikills', hint: 'rounds com 2+ abates, pesando mais os de 3, 4 e 5', weight: 0.6,
    raw: (p) => (p.multikills.k2 * 4 + p.multikills.k3 * 9 + p.multikills.k4 * 16 + p.multikills.k5 * 25) / p.rounds,
  },
  {
    // Lances que decidem rounds: abrir o round, trocar o colega, vencer clutch. Morrer primeiro desconta.
    key: 'impact', label: 'Impacto', hint: 'aberturas, trocas e clutches vencidos; morrer primeiro desconta', weight: 1,
    raw: (p) => Math.max(0, 1 + p.firstKills - 0.5 * p.firstDeaths + 0.5 * p.tradeKills + p.clutches.filter((c) => c.won).reduce((s, c) => s + c.vs, 0)) / p.rounds,
  },
];

const WEIGHTS = DEF.reduce((s, d) => s + d.weight, 0);
/** Um único componente não domina a nota (ex.: o único jogador com um 4k). */
const CAP = 2.5;
const r2 = (n: number) => Math.round(n * 100) / 100;

export const RATING_COMPONENTS = DEF.map(({ key, label, hint, weight }) => ({ key, label, hint, weight }));

/** Rating CS2C de todos os jogadores da partida. Jogadores sem rounds ficam de fora. */
export function rateMatch(players: PlayerStats[]): Map<string, PlayerRating> {
  const ps = players.filter((p) => p.rounds > 0);
  const out = new Map<string, PlayerRating>();
  if (!ps.length) return out;
  const means = DEF.map((d) => ps.reduce((s, p) => s + d.raw(p), 0) / ps.length);
  for (const p of ps) {
    const components = DEF.map((d, i) => ({
      key: d.key, label: d.label, hint: d.hint, weight: d.weight,
      value: r2((means[i] ?? 0) > 0 ? Math.min(CAP, d.raw(p) / (means[i] ?? 1)) : 1),
    }));
    const rating = r2(components.reduce((s, c) => s + c.weight * c.value, 0) / WEIGHTS);
    out.set(p.steamid, { steamid: p.steamid, rating, components });
  }
  return out;
}
