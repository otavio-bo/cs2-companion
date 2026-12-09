// Banco do site (SQLite embutido no Node: node:sqlite).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { MatchAnalysis, PlayerStats } from '../../src/demo/analyze.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  steamid    TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  avatar     TEXT,
  public     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  steamid    TEXT NOT NULL REFERENCES users(steamid) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS matches (
  id               TEXT PRIMARY KEY,
  sha256           TEXT NOT NULL UNIQUE,
  map              TEXT NOT NULL,
  server           TEXT NOT NULL,
  match_type       TEXT NOT NULL,
  played_at        TEXT NOT NULL,
  played_at_source TEXT NOT NULL,
  rounds           INTEGER NOT NULL,
  score_a          INTEGER NOT NULL,
  score_b          INTEGER NOT NULL,
  uploaded_by      TEXT REFERENCES users(steamid) ON DELETE SET NULL,
  parser           TEXT NOT NULL,
  analysis_json    TEXT NOT NULL,
  created_at       TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS match_players (
  match_id   TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  steamid    TEXT NOT NULL,
  name       TEXT NOT NULL,
  team       TEXT NOT NULL,
  result     TEXT NOT NULL,
  rounds     INTEGER NOT NULL,
  kills      INTEGER NOT NULL,
  deaths     INTEGER NOT NULL,
  assists    INTEGER NOT NULL,
  adr        REAL NOT NULL,
  hs_pct     REAL NOT NULL,
  kast_pct   REAL NOT NULL,
  rating1    REAL NOT NULL,
  stats_json TEXT NOT NULL,
  PRIMARY KEY (match_id, steamid)
);
CREATE INDEX IF NOT EXISTS idx_mp_steamid ON match_players(steamid);
CREATE TABLE IF NOT EXISTS cache (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
`;

export type Db = ReturnType<typeof openDb>;

export function openDb(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);

  const now = () => new Date().toISOString();

  function tx<T>(fn: () => T): T {
    db.exec('BEGIN');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  return {
    raw: db,
    tx,

    upsertUser(steamid: string, name: string, avatar: string | null) {
      db.prepare(`INSERT INTO users (steamid, name, avatar, created_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(steamid) DO UPDATE SET name = excluded.name, avatar = COALESCE(excluded.avatar, users.avatar)`).run(steamid, name, avatar, now());
    },
    getUser(steamid: string) {
      return db.prepare('SELECT steamid, name, avatar, public, created_at FROM users WHERE steamid = ?').get(steamid) as
        | { steamid: string; name: string; avatar: string | null; public: number; created_at: string } | undefined;
    },
    setPublic(steamid: string, pub: boolean) {
      db.prepare('UPDATE users SET public = ? WHERE steamid = ?').run(pub ? 1 : 0, steamid);
    },
    deleteUser(steamid: string) {
      db.prepare('DELETE FROM users WHERE steamid = ?').run(steamid);
    },

    createSession(token: string, steamid: string, days: number) {
      const exp = new Date(Date.now() + days * 86400_000).toISOString();
      db.prepare('INSERT INTO sessions (token, steamid, expires_at) VALUES (?, ?, ?)').run(token, steamid, exp);
    },
    sessionUser(token: string) {
      return db.prepare('SELECT steamid FROM sessions WHERE token = ? AND expires_at > ?').get(token, now()) as { steamid: string } | undefined;
    },
    deleteSession(token: string) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    },

    matchBySha(sha: string) {
      return db.prepare('SELECT id FROM matches WHERE sha256 = ?').get(sha) as { id: string } | undefined;
    },
    insertMatch(m: { id: string; sha256: string; playedAt: string; playedAtSource: string; uploadedBy: string | null; parser: string; analysis: MatchAnalysis }) {
      const a = m.analysis;
      tx(() => {
        db.prepare(`INSERT INTO matches (id, sha256, map, server, match_type, played_at, played_at_source, rounds, score_a, score_b, uploaded_by, parser, analysis_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
          m.id, m.sha256, a.map, a.server, a.matchType, m.playedAt, m.playedAtSource, a.rounds.length, a.score.A, a.score.B, m.uploadedBy, m.parser, JSON.stringify(a), now(),
        );
        const ins = db.prepare(`INSERT INTO match_players (match_id, steamid, name, team, result, rounds, kills, deaths, assists, adr, hs_pct, kast_pct, rating1, stats_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        for (const p of a.players) {
          const mine = p.team === 'A' ? a.score.A : a.score.B;
          const theirs = p.team === 'A' ? a.score.B : a.score.A;
          const result = mine > theirs ? 'W' : mine < theirs ? 'L' : 'T';
          ins.run(m.id, p.steamid, p.name, p.team, result, p.rounds, p.kills, p.deaths, p.assists, p.adr, p.hsPct, p.kastPct, p.rating1, JSON.stringify(p));
        }
      });
    },
    getMatch(id: string) {
      const row = db.prepare('SELECT id, map, server, match_type, played_at, played_at_source, rounds, score_a, score_b, uploaded_by, parser, analysis_json, created_at FROM matches WHERE id = ?').get(id) as
        | Record<string, unknown> & { analysis_json: string } | undefined;
      if (!row) return undefined;
      const { analysis_json, ...meta } = row;
      return { ...meta, analysis: JSON.parse(analysis_json) as MatchAnalysis };
    },
    deleteMatch(id: string, steamid: string) {
      return db.prepare('DELETE FROM matches WHERE id = ? AND uploaded_by = ?').run(id, steamid).changes > 0;
    },
    recentMatches(limit: number) {
      return db.prepare('SELECT id, map, match_type, played_at, score_a, score_b, rounds FROM matches ORDER BY created_at DESC LIMIT ?').all(limit);
    },
    playerMatches(steamid: string) {
      const rows = db.prepare(`SELECT mp.match_id, mp.result, mp.stats_json, m.map, m.match_type, m.played_at, m.score_a, m.score_b
        FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.steamid = ? ORDER BY m.played_at ASC`).all(steamid) as
        { match_id: string; result: string; stats_json: string; map: string; match_type: string; played_at: string; score_a: number; score_b: number }[];
      return rows.map((r) => ({ ...r, stats: JSON.parse(r.stats_json) as PlayerStats }));
    },
    /** Estatísticas dos outros jogadores das mesmas partidas (base de comparação real). */
    lobbyStats(matchIds: string[], exclude: string) {
      if (!matchIds.length) return [];
      const q = `SELECT stats_json FROM match_players WHERE steamid <> ? AND match_id IN (${matchIds.map(() => '?').join(',')})`;
      return (db.prepare(q).all(exclude, ...matchIds) as { stats_json: string }[]).map((r) => JSON.parse(r.stats_json) as PlayerStats);
    },
    lastName(steamid: string) {
      return (db.prepare(`SELECT mp.name FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.steamid = ? ORDER BY m.played_at DESC LIMIT 1`).get(steamid) as { name: string } | undefined)?.name;
    },
    counts() {
      return db.prepare('SELECT (SELECT count(*) FROM matches) AS matches, (SELECT count(*) FROM users) AS users').get() as { matches: number; users: number };
    },

    cacheGet(key: string) {
      return db.prepare('SELECT value, fetched_at FROM cache WHERE key = ?').get(key) as { value: string; fetched_at: string } | undefined;
    },
    cacheSet(key: string, value: string) {
      db.prepare('INSERT INTO cache (key, value, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at').run(key, value, now());
    },
  };
}
