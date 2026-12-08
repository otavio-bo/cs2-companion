// Aplica todas as migrações num banco em memória e roda verificações básicas.
// Uso: node scripts/check-schema.mjs
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? join(import.meta.dirname, '..', 'src-tauri', 'migrations');
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON');
for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  db.exec(readFileSync(join(dir, f), 'utf8'));
  console.log('aplicada', f);
}
let failures = 0;
const check = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e) { failures++; console.log('FAIL', name, '-', e.message); } };
const expectThrow = (fn) => { try { fn(); } catch { return; } throw new Error('deveria ter falhado'); };
const one = (sql, ...p) => db.prepare(sql).get(...p);

check('integrity_check', () => { if (one('PRAGMA integrity_check').integrity_check !== 'ok') throw new Error('integridade'); });
check('foreign_key_check', () => { if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('FK'); });
check('10 fontes semeadas', () => { if (one('SELECT count(*) c FROM data_sources').c !== 10) throw new Error(); });
check('8 mapas, 7 no Active Duty', () => { if (one('SELECT count(*) c FROM maps').c !== 8 || one('SELECT count(*) c FROM maps WHERE active_duty = 1').c !== 7) throw new Error(); });
check('eDPI gerado', () => {
  db.exec("INSERT INTO pro_players (id,nickname,reliability) VALUES (1,'demo_player','demo')");
  db.exec("INSERT INTO pro_player_settings (player_id,dpi,sensitivity,reliability) VALUES (1,800,1.25,'demo')");
  if (one('SELECT edpi FROM pro_player_settings WHERE player_id=1').edpi !== 1000) throw new Error();
});
check('ADR/HS% gerados', () => {
  db.exec("INSERT INTO matches (source_id,source_ref,played_at,kills,deaths,damage,rounds,headshot_kills,reliability) VALUES ('gsi','t1','2026-12-01T00:00:00Z',20,10,2400,24,10,'user')");
  const r = one("SELECT adr, hs_pct FROM matches WHERE source_ref='t1'");
  if (r.adr !== 100 || r.hs_pct !== 50) throw new Error(JSON.stringify(r));
});
check('dedupe de partidas', () => expectThrow(() => db.exec("INSERT INTO matches (source_id,source_ref,played_at,reliability) VALUES ('gsi','t1','x','user')")));

// ── Proveniência ──────────────────────────────────────────────
const PROVENANCE = ['source_id', 'source_ref', 'source_url', 'fetched_at', 'verified_at', 'reliability', 'content_hash'];
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
const withReliability = tables.filter((t) => db.prepare(`PRAGMA table_xinfo(${t})`).all().some((c) => c.name === 'reliability'));
check(`tabelas com dados externos: ${withReliability.join(', ')}`, () => { if (withReliability.length !== 6) throw new Error(`esperado 6, achei ${withReliability.length}`); });
for (const t of withReliability) {
  const cols = db.prepare(`PRAGMA table_xinfo(${t})`).all().map((c) => c.name);
  check(`${t}: bloco de proveniência completo`, () => {
    const missing = PROVENANCE.filter((c) => !cols.includes(c));
    if (missing.length) throw new Error('faltando ' + missing.join(', '));
  });
  check(`${t}: view v_${t} com effective_reliability`, () => {
    const vcols = db.prepare(`PRAGMA table_xinfo(v_${t})`).all().map((c) => c.name);
    if (!vcols.includes('effective_reliability') || !vcols.includes('source_name')) throw new Error('view ausente ou incompleta');
  });
  check(`${t}: 'stale' não pode ser gravado`, () => {
    const sql = one("SELECT sql FROM sqlite_master WHERE name=?", t).sql;
    if (/'stale'/.test(sql)) throw new Error('CHECK ainda aceita stale');
  });
  check(`${t}: 'verified' exige fonte e data`, () => {
    const sql = one("SELECT sql FROM sqlite_master WHERE name=?", t).sql;
    if (!sql.includes("reliability <> 'verified' OR (source_id IS NOT NULL AND verified_at IS NOT NULL)")) throw new Error('CHECK ausente');
  });
}
check('verified sem fonte é rejeitado', () => expectThrow(() => db.exec("INSERT INTO teams (name,reliability) VALUES ('x','verified')")));
check('verified sem data é rejeitado', () => expectThrow(() => db.exec("INSERT INTO teams (name,source_id,reliability) VALUES ('x','github','verified')")));
check('mira de pro sem fonte é rejeitada', () => expectThrow(() => db.exec(`INSERT INTO crosshairs (name,params,origin) VALUES ('x','{}','pro')`)));
check('mira de pro demonstrativa é aceita', () => db.exec(`INSERT INTO crosshairs (name,params,origin,reliability) VALUES ('x','{}','pro','demo')`));
check('mira do usuário não exige fonte', () => db.exec(`INSERT INTO crosshairs (name,params,origin) VALUES ('minha','{}','user')`));
check('stale calculado pela idade (github: 336 h)', () => {
  db.exec(`INSERT INTO teams (name,source_id,source_ref,verified_at,reliability) VALUES
    ('recente','github','r1',strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day'),'verified'),
    ('antiga','github','r2',strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days'),'verified'),
    ('exemplo',NULL,NULL,NULL,'demo')`);
  const eff = (n) => one('SELECT effective_reliability e FROM v_teams WHERE name=?', n).e;
  const got = [eff('recente'), eff('antiga'), eff('exemplo')].join(',');
  if (got !== 'verified,stale,demo') throw new Error(got);
});
check('limite de stale vem da fonte (valve_vrs ajustado para 1 h)', () => {
  db.exec("UPDATE data_sources SET stale_after_hours=1 WHERE id='valve_vrs'");
  db.exec(`INSERT INTO teams (name,source_id,source_ref,verified_at,reliability) VALUES ('vrs','valve_vrs','v1',strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 hours'),'verified')`);
  if (one("SELECT effective_reliability e FROM v_teams WHERE name='vrs'").e !== 'stale') throw new Error();
});
check('reliability inválida rejeitada', () => expectThrow(() => db.exec("INSERT INTO teams (name,reliability) VALUES ('x','fake')")));
check('SteamID inválido rejeitado', () => expectThrow(() => db.exec("UPDATE user_profile SET steam_id64='123'")));
check('SteamID válido aceito', () => db.exec("UPDATE user_profile SET steam_id64='76561197960287930'"));
check('JSON inválido rejeitado', () => expectThrow(() => db.exec("INSERT INTO app_settings (key,value) VALUES ('k','{bad')")));
check('perfil é linha única', () => expectThrow(() => db.exec('INSERT INTO user_profile (id) VALUES (2)')));
check('intervalo mínimo de sync', () => expectThrow(() => db.exec("UPDATE data_sources SET sync_interval_minutes=1 WHERE id='github'")));
check('cascade jogador → settings', () => {
  db.exec('DELETE FROM pro_players WHERE id=1');
  if (one('SELECT count(*) c FROM pro_player_settings').c !== 0) throw new Error();
});
console.log(failures ? `\n${failures} falha(s)` : '\nschema ok');
process.exit(failures ? 1 : 0);
