// Extrai os eventos de uma demo CS2 a partir das funções do demoparser2 (MIT, github.com/LaihoE/demoparser).
// Sem dependência de Node: o site usa a versão nativa e o arquivo único usa a versão WASM.
import type { DemoEvents, Side } from './analyze.ts';

export type Row = Record<string, unknown>;
const OTHER = ['total_rounds_played', 'is_warmup_period'];

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' && v !== '0' ? v : null);
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0);
const isPlayer = (v: unknown): v is string => typeof v === 'string' && /^7656\d{13}$/.test(v);
const sideOf = (team: unknown): Side | null => (team === 3 ? 'CT' : team === 2 ? 'T' : null);

/** O que o extrator precisa de um parser: a versão Node (arquivo) e a WASM (navegador) expõem as mesmas funções. */
export interface ParserApi {
  parseHeader(): Row;
  parseEvent(name: string, playerProps: string[], otherProps: string[]): Row[];
  parseTicks(props: string[], ticks: number[]): Row[];
}

export function extractWith(parser: ParserApi): DemoEvents {
  const header = parser.parseHeader();
  const events = (name: string, player: string[] = []): Row[] => {
    try { return parser.parseEvent(name, player, OTHER); } catch { return []; }
  };

  // A partida válida começa no último begin_new_match (descarta aquecimento e reinícios).
  const begins = events('begin_new_match').map((e) => num(e.tick));
  const start = begins.length ? Math.max(...begins) : 0;
  const live = (rows: Row[]) => rows.filter((e) => num(e.tick) >= start && !e.is_warmup_period);

  const freezeEnds = live(events('round_freeze_end')).map((e) => num(e.tick)).sort((a, b) => a - b);
  const roundEnds = live(events('round_end'))
    .filter((e) => e.winner === 'CT' || e.winner === 'T' || e.winner === 3 || e.winner === 2)
    .map((e) => ({
      tick: num(e.tick),
      winner: (e.winner === 'CT' || e.winner === 3 ? 'CT' : 'T') as Side,
      reason: String(e.reason ?? ''),
    }))
    .sort((a, b) => a.tick - b.tick);

  const presence: DemoEvents['presence'] = [];
  if (freezeEnds.length) {
    const rows = parser.parseTicks(['team_num', 'name'], freezeEnds);
    const idx = new Map(freezeEnds.map((t, i) => [t, i + 1]));
    for (const row of rows) {
      const side = sideOf(row.team_num);
      const round = idx.get(num(row.tick));
      if (!side || !round || !isPlayer(row.steamid)) continue;
      presence.push({ round, steamid: row.steamid, name: String(row.name ?? row.steamid), side });
    }
  }

  const deaths = live(events('player_death', ['last_place_name']))
    .filter((e) => isPlayer(e.user_steamid))
    .map((e) => ({
      tick: num(e.tick),
      victim: e.user_steamid as string,
      attacker: isPlayer(e.attacker_steamid) ? e.attacker_steamid : null,
      assister: isPlayer(e.assister_steamid) ? e.assister_steamid : null,
      flashAssist: e.assistedflash === true,
      headshot: e.headshot === true,
      weapon: String(e.weapon ?? ''),
      victimPlace: str(e.user_last_place_name),
      attackerPlace: str(e.attacker_last_place_name),
    }));

  const hurts = live(events('player_hurt'))
    .filter((e) => isPlayer(e.user_steamid))
    .map((e) => ({
      tick: num(e.tick),
      victim: e.user_steamid as string,
      attacker: isPlayer(e.attacker_steamid) ? e.attacker_steamid : null,
      damage: num(e.dmg_health),
      healthAfter: num(e.health),
      weapon: String(e.weapon ?? ''),
    }));

  const blinds = live(events('player_blind'))
    .filter((e) => isPlayer(e.user_steamid))
    .map((e) => ({
      tick: num(e.tick),
      victim: e.user_steamid as string,
      attacker: isPlayer(e.attacker_steamid) ? e.attacker_steamid : null,
      duration: num(e.blind_duration),
    }));

  const grenades: DemoEvents['grenades'] = [];
  const kinds: [string, DemoEvents['grenades'][number]['kind']][] = [
    ['hegrenade_detonate', 'he'], ['flashbang_detonate', 'flash'], ['smokegrenade_detonate', 'smoke'], ['inferno_startburn', 'molotov'],
  ];
  for (const [name, kind] of kinds) {
    for (const e of live(events(name))) if (isPlayer(e.user_steamid)) grenades.push({ tick: num(e.tick), steamid: e.user_steamid, kind });
  }

  return {
    map: String(header.map_name ?? 'desconhecido'),
    server: String(header.server_name ?? ''),
    tickrate: 64,
    freezeEnds,
    roundEnds,
    presence,
    deaths,
    hurts,
    blinds,
    grenades,
  };
}
