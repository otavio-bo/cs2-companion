import { extractEvents } from '../server/demo.ts';
import { analyze } from '../server/analyze.ts';
const t = Date.now();
const ev = extractEvents(process.argv[2] ?? '');
const a = analyze(ev);
console.log('ms', Date.now()-t, a.map, a.matchType, a.score, a.rounds.length, a.warnings);
for (const p of a.players) console.log(p.team, p.name.padEnd(24), p.kills, p.deaths, p.assists, 'fa', p.flashAssists, 'adr', p.adr, 'hs', p.hsPct, 'kast', p.kastPct, 'r1', p.rating1, 'fk', p.firstKills, p.firstDeaths, 'mk', JSON.stringify(p.multikills), 'cl', p.clutches.length, 'ef', p.utility.enemiesFlashed);
