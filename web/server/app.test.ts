import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from './db.ts';
import { buildApp } from './app.ts';
import { analyze, type DemoEvents } from '../../src/demo/analyze.ts';
import { verify } from './steam.ts';
import { parseCalloutSql, loadMaps } from './content.ts';
import { latestFile, parseStandings } from './vrs.ts';

const ME = '76561190000000001';
const OTHER = '76561190000000003';

function fakeAnalysis(map = 'de_mirage') {
  const ev: DemoEvents = {
    map, server: 'Valve Counter-Strike 2 test', tickrate: 64,
    freezeEnds: [1000, 11000], roundEnds: [{ tick: 6000, winner: 'CT', reason: 'x' }, { tick: 16000, winner: 'CT', reason: 'x' }],
    presence: [1, 2].flatMap((round) => [
      { round, steamid: ME, name: 'eu', side: 'CT' as const },
      { round, steamid: OTHER, name: 'outro', side: 'T' as const },
    ]),
    deaths: [{ tick: 2000, victim: OTHER, attacker: ME, assister: null, flashAssist: false, headshot: true, weapon: 'ak47', victimPlace: 'Mid', attackerPlace: 'Connector' }],
    hurts: [], blinds: [], grenades: [],
  };
  return analyze(ev);
}

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'cs2web-'));
  const db = openDb(':memory:');
  let n = 0;
  const app = await buildApp(db, {
    baseUrl: 'http://localhost:8787', dataDir: dir, staticDir: null, devLogin: true, maxUploadMb: 5, uploadsPerHour: 3,
    parse: async () => fakeAnalysis(n++ % 2 ? 'de_nuke' : 'de_mirage'),
  });
  return { app, db, dir };
}

function multipart(content: Buffer, filename = 'partida.dem') {
  const boundary = '----x' + Math.random().toString(16).slice(2);
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="demo"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { payload: body, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}
const demoBytes = (salt: string) => Buffer.concat([Buffer.from('PBDEMS2\0', 'latin1'), Buffer.from(salt)]);

async function login(app: Awaited<ReturnType<typeof setup>>['app'], steamid = ME) {
  const r = await app.inject({ url: `/api/auth/dev?steamid=${steamid}` });
  assert.equal(r.statusCode, 302);
  const c = r.cookies.find((x) => x.name === 'sid')!;
  assert.equal(c.httpOnly, true);
  return { cookie: `sid=${c.value}` };
}

test('upload exige login, valida o formato, deduplica e não guarda a demo', async () => {
  const { app, dir } = await setup();
  const anon = await app.inject({ method: 'POST', url: '/api/demos', ...multipart(demoBytes('a')) });
  assert.equal(anon.statusCode, 401);

  const h = await login(app);
  const notDemo = multipart(Buffer.from('nao e demo'));
  assert.equal((await app.inject({ method: 'POST', url: '/api/demos', payload: notDemo.payload, headers: { ...notDemo.headers, ...h } })).statusCode, 400);
  const wrongExt = multipart(demoBytes('a'), 'partida.zip');
  assert.equal((await app.inject({ method: 'POST', url: '/api/demos', payload: wrongExt.payload, headers: { ...wrongExt.headers, ...h } })).statusCode, 400);

  const ok = multipart(demoBytes('a'));
  const r1 = await app.inject({ method: 'POST', url: '/api/demos?lastModified=' + Date.parse('2026-11-01'), payload: ok.payload, headers: { ...ok.headers, ...h } });
  assert.equal(r1.statusCode, 200, r1.body);
  const { id, duplicate } = r1.json();
  assert.equal(duplicate, false);
  const r2 = await app.inject({ method: 'POST', url: '/api/demos', payload: ok.payload, headers: { ...ok.headers, ...h } });
  assert.deepEqual(r2.json(), { id, duplicate: true });
  assert.deepEqual(readdirSync(join(dir, 'uploads')), []);

  const m = await app.inject({ url: `/api/matches/${id}` });
  assert.equal(m.statusCode, 200);
  const match = m.json();
  assert.equal(match.map, 'de_mirage');
  assert.equal(match.played_at_source, 'arquivo');
  assert.deepEqual(match.publicProfiles, [ME]);
});

test('limite de envios por hora', async () => {
  const { app } = await setup();
  const h = await login(app);
  const codes: number[] = [];
  for (let i = 0; i < 4; i++) {
    const mp = multipart(demoBytes('n' + i));
    codes.push((await app.inject({ method: 'POST', url: '/api/demos', payload: mp.payload, headers: { ...mp.headers, ...h } })).statusCode);
  }
  assert.deepEqual(codes, [200, 200, 200, 429]);
});

test('perfil: filtros, mapas, privacidade', async () => {
  const { app } = await setup();
  const h = await login(app);
  for (const s of ['x', 'y', 'z']) {
    const mp = multipart(demoBytes(s));
    await app.inject({ method: 'POST', url: '/api/demos', payload: mp.payload, headers: { ...mp.headers, ...h } });
  }
  const p = (await app.inject({ url: `/api/players/${ME}` })).json();
  assert.equal(p.totals.matches, 3);
  assert.equal(p.totals.kills, 3);
  assert.equal(p.totals.wins, 3);
  assert.deepEqual(p.available.maps, ['de_mirage', 'de_nuke']);
  assert.equal(p.maps.length, 2);
  const f = (await app.inject({ url: `/api/players/${ME}?map=de_nuke` })).json();
  assert.equal(f.totals.matches, 1);

  // quem nunca entrou no site não tem perfil público
  assert.equal((await app.inject({ url: `/api/players/${OTHER}` })).statusCode, 404);
  // perfil privado: só o dono vê
  await app.inject({ method: 'POST', url: '/api/me/public', payload: { public: false }, headers: h });
  assert.equal((await app.inject({ url: `/api/players/${ME}` })).statusCode, 404);
  assert.equal((await app.inject({ url: `/api/players/${ME}`, headers: h })).statusCode, 200);
});

test('login Steam: só aceita resposta confirmada pela Steam', async () => {
  const base = 'http://localhost:8787';
  const q = {
    'openid.mode': 'id_res', 'openid.op_endpoint': 'https://steamcommunity.com/openid/login',
    'openid.return_to': `${base}/api/auth/steam/callback`, 'openid.claimed_id': `https://steamcommunity.com/openid/id/${ME}`,
  };
  const yes = (async () => new Response('ns:http://specs.openid.net/auth/2.0\nis_valid:true\n')) as unknown as typeof fetch;
  const no = (async () => new Response('ns:http://specs.openid.net/auth/2.0\nis_valid:false\n')) as unknown as typeof fetch;
  assert.equal(await verify(q, base, yes), ME);
  assert.equal(await verify(q, base, no), null);
  assert.equal(await verify({ ...q, 'openid.return_to': 'https://evil.example/api/auth/steam/callback' }, base, yes), null);
  assert.equal(await verify({ ...q, 'openid.claimed_id': 'https://evil.example/openid/id/76561190000000001' }, base, yes), null);
});

test('login de desenvolvimento desligado não existe', async () => {
  const db = openDb(':memory:');
  const app = await buildApp(db, { baseUrl: 'http://x', dataDir: mkdtempSync(join(tmpdir(), 'cs2web-')), staticDir: null, devLogin: false, maxUploadMb: 1, uploadsPerHour: 1 });
  assert.equal((await app.inject({ url: `/api/auth/dev?steamid=${ME}` })).statusCode, 404);
});

test('site estático: rotas do app recebem o HTML, arquivo inexistente dá 404', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cs2web-'));
  const { mkdirSync, writeFileSync } = await import('node:fs');
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(dir, 'assets', 'app-abc.js'), 'console.log(1)');
  const app = await buildApp(openDb(':memory:'), { baseUrl: 'http://x', dataDir: dir, staticDir: dir, devLogin: false, maxUploadMb: 1, uploadsPerHour: 1 });
  const page = await app.inject({ url: '/jogador/123' });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /root/);
  assert.equal(page.headers['cache-control'], 'no-cache');
  const asset = await app.inject({ url: '/assets/app-abc.js' });
  assert.match(String(asset.headers['cache-control']), /immutable/);
  assert.equal((await app.inject({ url: '/assets/velho-123.js' })).statusCode, 404);
  assert.equal((await app.inject({ url: '/api/nada' })).statusCode, 404);
});

test('conteúdo: callouts e ranking', () => {
  const m = parseCalloutSql("INSERT INTO map_callouts (map_id, name, area) VALUES ('de_mirage','Jungle','A'), ('de_mirage','Palace''s','A');");
  assert.deepEqual(m.get('de_mirage'), [{ name: 'Jungle', area: 'A' }, { name: "Palace's", area: 'A' }]);
  const maps = loadMaps();
  assert.ok(maps.filter((x) => x.activeDuty).length >= 5);
  assert.ok(maps.find((x) => x.id === 'de_mirage')!.callouts.length > 5);
  assert.deepEqual(latestFile(['standings_global_2026_11_02.md', 'standings_global_2026_12_07.md', 'x.md']), { asOf: '2026-12-07', file: 'standings_global_2026_12_07.md' });
  const rows = parseStandings('| Standing | Points | Team Name | Roster | Details |\n| 1 | 2000 | MOUZ | a, b, c | [details](x) |\n');
  assert.deepEqual(rows, [{ standing: 1, points: 2000, team: 'MOUZ', roster: ['a', 'b', 'c'] }]);
});
