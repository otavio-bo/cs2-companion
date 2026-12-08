// Conteúdo de mapas: o mesmo do app (content/maps.json + callouts da migração 0002), sem duplicar dados.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));

export interface MapInfo {
  id: string; name: string; activeDuty: boolean;
  callouts: { name: string; area: string }[];
  strategies: { side: string; site: string; title: string; description: string }[];
}

export function parseCalloutSql(sql: string): Map<string, { name: string; area: string }[]> {
  const out = new Map<string, { name: string; area: string }[]>();
  const block = sql.split(/INSERT INTO map_callouts[^;]*?VALUES/i).slice(1).map((b) => b.split(';')[0]).join('\n');
  for (const m of block.matchAll(/\('(de_[a-z0-9_]+)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)'\)/g)) {
    const [, id = '', name = '', area = ''] = m;
    const list = out.get(id) ?? [];
    list.push({ name: name.replace(/''/g, "'"), area: area.replace(/''/g, "'") });
    out.set(id, list);
  }
  return out;
}

export function loadMaps(): MapInfo[] {
  const json = JSON.parse(readFileSync(root('content/maps.json'), 'utf8')) as {
    maps: { id: string; display_name: string; active_duty: boolean; callouts?: { name: string; area: string }[]; strategies?: MapInfo['strategies'] }[];
  };
  const sqlCallouts = parseCalloutSql(readFileSync(root('src-tauri/migrations/0002_rankings_and_maps.sql'), 'utf8'));
  return json.maps.map((m) => {
    const fromJson = m.callouts ?? [];
    const extra = (sqlCallouts.get(m.id) ?? []).filter((c) => !fromJson.some((j) => j.name === c.name));
    return { id: m.id, name: m.display_name, activeDuty: m.active_duty, callouts: [...fromJson, ...extra], strategies: m.strategies ?? [] };
  }).sort((a, b) => Number(b.activeDuty) - Number(a.activeDuty) || a.name.localeCompare(b.name));
}
