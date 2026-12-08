// Rotas HTTP do site. main.ts só lê a configuração e sobe o servidor; os testes usam buildApp direto.
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { Worker } from 'node:worker_threads';
import type { Db } from './db.ts';
import type { MatchAnalysis } from './analyze.ts';
import { applyFilters, byMap, report, totals, type Filters } from './insights.ts';
import * as steam from './steam.ts';
import * as vrs from './vrs.ts';
import { loadMaps } from './content.ts';

export interface Config {
  baseUrl: string;
  dataDir: string;
  staticDir: string | null;
  devLogin: boolean;
  maxUploadMb: number;
  uploadsPerHour: number;
  parse?: (path: string) => Promise<MatchAnalysis>;
  verifySteam?: typeof steam.verify;
}

export const PARSER = 'demoparser2 + analyze v1';
const SESSION_COOKIE = 'sid';
const DEMO_MAGIC = 'PBDEMS2\0';

function parseInWorker(path: string): Promise<MatchAnalysis> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { workerData: { path } });
    w.once('message', (m: { ok: boolean; analysis?: MatchAnalysis; error?: string }) => (m.ok ? resolve(m.analysis!) : reject(new Error(m.error))));
    w.once('error', reject);
  });
}

export async function buildApp(db: Db, cfg: Config) {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, trustProxy: true, bodyLimit: 1_000_000 });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: cfg.maxUploadMb * 1024 * 1024, files: 1, fields: 5 } });
  const secure = cfg.baseUrl.startsWith('https://');
  const parse = cfg.parse ?? parseInWorker;
  const verifySteam = cfg.verifySteam ?? steam.verify;
  const uploadDir = join(cfg.dataDir, 'uploads');
  mkdirSync(uploadDir, { recursive: true });
  const maps = loadMaps();
  const uploadLog = new Map<string, number[]>();

  const userOf = (req: FastifyRequest) => {
    const t = req.cookies[SESSION_COOKIE];
    return t ? db.sessionUser(t)?.steamid ?? null : null;
  };
  const requireUser = (req: FastifyRequest, reply: FastifyReply) => {
    const u = userOf(req);
    if (!u) { void reply.code(401).send({ error: 'Entre com a Steam para continuar.' }); return null; }
    return u;
  };
  const startSession = async (reply: FastifyReply, steamid: string) => {
    const p = await steam.profile(steamid);
    db.upsertUser(steamid, p?.name ?? db.lastName(steamid) ?? `Jogador ${steamid.slice(-4)}`, p?.avatar ?? null);
    const token = randomBytes(32).toString('hex');
    db.createSession(token, steamid, 30);
    reply.setCookie(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure, maxAge: 30 * 86400 });
  };

  // Cabeçalhos básicos de segurança
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'strict-origin-when-cross-origin');
    reply.header('x-frame-options', 'DENY');
  });

  // ---- autenticação
  app.get('/api/auth/steam', async (_req, reply) => reply.redirect(steam.loginUrl(cfg.baseUrl)));
  app.get('/api/auth/steam/callback', async (req, reply) => {
    const steamid = await verifySteam(req.query as Record<string, string>, cfg.baseUrl).catch(() => null);
    if (!steamid) return reply.redirect('/?login=falhou');
    await startSession(reply, steamid);
    return reply.redirect(`/jogador/${steamid}`);
  });
  if (cfg.devLogin) {
    app.log.warn('DEV_LOGIN ativo: login sem Steam habilitado (só para desenvolvimento).');
    app.get('/api/auth/dev', async (req, reply) => {
      const steamid = String((req.query as Record<string, string>).steamid ?? '');
      if (!/^7656\d{13}$/.test(steamid)) return reply.code(400).send({ error: 'steamid inválido' });
      await startSession(reply, steamid);
      return reply.redirect(`/jogador/${steamid}`);
    });
  }
  app.post('/api/auth/logout', async (req, reply) => {
    const t = req.cookies[SESSION_COOKIE];
    if (t) db.deleteSession(t);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });
  app.get('/api/me', async (req) => {
    const u = userOf(req);
    return { user: u ? db.getUser(u) ?? null : null, devLogin: cfg.devLogin };
  });
  app.post('/api/me/public', async (req, reply) => {
    const u = requireUser(req, reply); if (!u) return;
    db.setPublic(u, Boolean((req.body as { public?: boolean } | null)?.public));
    return { ok: true };
  });
  app.delete('/api/me', async (req, reply) => {
    const u = requireUser(req, reply); if (!u) return;
    db.deleteUser(u);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  // ---- demos
  app.post('/api/demos', async (req, reply) => {
    const u = requireUser(req, reply); if (!u) return;
    const now = Date.now();
    const recent = (uploadLog.get(u) ?? []).filter((t) => now - t < 3600_000);
    if (recent.length >= cfg.uploadsPerHour) return reply.code(429).send({ error: `Limite de ${cfg.uploadsPerHour} envios por hora. Tente mais tarde.` });
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'Nenhum arquivo enviado.' });
    if (!/\.dem$/i.test(file.filename)) { file.file.resume(); return reply.code(400).send({ error: 'Envie um arquivo .dem do CS2.' }); }

    const tmp = join(uploadDir, `${randomBytes(12).toString('hex')}.dem`);
    const hash = createHash('sha256');
    try {
      await pipeline(file.file, new Transform({ transform(chunk, _e, cb) { hash.update(chunk); cb(null, chunk); } }), createWriteStream(tmp));
      if (file.file.truncated) return reply.code(413).send({ error: `Arquivo acima de ${cfg.maxUploadMb} MB.` });
      const fh = await open(tmp, 'r');
      const head = Buffer.alloc(8);
      await fh.read(head, 0, 8, 0);
      await fh.close();
      if (head.toString('latin1') !== DEMO_MAGIC) return reply.code(400).send({ error: 'Não é uma demo de CS2 (formato PBDEMS2).' });
      const sha = hash.digest('hex');
      const existing = db.matchBySha(sha);
      if (existing) return { id: existing.id, duplicate: true };

      uploadLog.set(u, [...recent, now]);
      const analysis = await parse(tmp);
      if (analysis.rounds.length === 0 || analysis.players.length < 2) return reply.code(422).send({ error: 'A demo não tem rounds completos para analisar.' });
      const q = req.query as Record<string, string>;
      const fileDate = q.lastModified && !Number.isNaN(Number(q.lastModified)) ? new Date(Number(q.lastModified)) : null;
      const valid = fileDate && fileDate.getTime() > Date.parse('2023-09-01') && fileDate.getTime() <= now + 86400_000;
      const id = randomBytes(6).toString('base64url');
      db.insertMatch({
        id, sha256: sha,
        playedAt: valid ? fileDate!.toISOString() : new Date(now).toISOString(),
        playedAtSource: valid ? 'arquivo' : 'envio',
        uploadedBy: u, parser: PARSER, analysis,
      });
      return { id, duplicate: false };
    } catch (e) {
      req.log.error(e);
      return reply.code(422).send({ error: 'Não foi possível ler esta demo. Ela pode estar corrompida ou ser de outro jogo.' });
    } finally {
      await rm(tmp, { force: true }); // a demo não é guardada: só as estatísticas
    }
  });

  app.get('/api/matches/recent', async () => db.recentMatches(12));
  app.get('/api/matches/:id', async (req, reply) => {
    const m = db.getMatch((req.params as { id: string }).id);
    if (!m) return reply.code(404).send({ error: 'Partida não encontrada.' });
    const publicIds = new Set(m.analysis.players.filter((p) => db.getUser(p.steamid)?.public).map((p) => p.steamid));
    return { ...m, publicProfiles: [...publicIds] };
  });
  app.delete('/api/matches/:id', async (req, reply) => {
    const u = requireUser(req, reply); if (!u) return;
    if (!db.deleteMatch((req.params as { id: string }).id, u)) return reply.code(404).send({ error: 'Só quem enviou a demo pode apagar a partida.' });
    return { ok: true };
  });

  // ---- jogadores
  app.get('/api/players/:steamid', async (req, reply) => {
    const { steamid } = req.params as { steamid: string };
    const me = userOf(req);
    const user = db.getUser(steamid);
    if (!user || (!user.public && me !== steamid)) return reply.code(404).send({ error: 'Perfil não encontrado ou privado. Perfis aparecem quando o jogador entra no site com a Steam.' });
    const q = req.query as Record<string, string>;
    const filters: Filters = { from: q.from || undefined, to: q.to || undefined, map: q.map || undefined, type: q.type || undefined };
    const all = db.playerMatches(steamid);
    const rows = applyFilters(all, filters);
    const lobby = db.lobbyStats(rows.map((r) => r.match_id), steamid);
    return {
      user, isMe: me === steamid, filters,
      available: { maps: [...new Set(all.map((r) => r.map))].sort(), types: [...new Set(all.map((r) => r.match_type))].sort(), total: all.length },
      totals: totals(rows.map((r) => r.stats), rows.map((r) => r.result)),
      maps: byMap(rows),
      matches: rows.map((r) => ({
        id: r.match_id, map: r.map, type: r.match_type, playedAt: r.played_at, result: r.result,
        kills: r.stats.kills, deaths: r.stats.deaths, assists: r.stats.assists, adr: r.stats.adr, hsPct: r.stats.hsPct, kastPct: r.stats.kastPct, rating1: r.stats.rating1,
      })).reverse(),
      report: report(rows, lobby),
      places: aggregatePlaces(rows.map((r) => r.stats)),
    };
  });

  // ---- conteúdo
  app.get('/api/ranking', async (_req, reply) => {
    const v = vrs.current(db);
    if (!v) return reply.code(503).send({ error: 'Ranking ainda não carregado. Tente em alguns instantes.' });
    return v;
  });
  app.get('/api/maps', async () => maps);
  app.get('/api/stats', async () => db.counts());

  if (cfg.staticDir && existsSync(cfg.staticDir)) {
    // Arquivos com hash no nome (assets/) nunca mudam: cache longo. O index.html sempre revalida,
    // senão um navegador com o HTML antigo pede assets que não existem mais depois de um deploy.
    await app.register(fastifyStatic, {
      root: cfg.staticDir, wildcard: false, cacheControl: false,
      setHeaders: (res: { header: (k: string, v: string) => unknown }, path: string) => res.header('cache-control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'),
    });
    app.setNotFoundHandler((req, reply) => {
      const path = req.url.split('?')[0] ?? '';
      if (path.startsWith('/api/') || /\.[a-z0-9]+$/i.test(path)) return reply.code(404).send({ error: 'Não encontrado.' });
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
    });
  }
  return app;
}

function aggregatePlaces(stats: { killPlaces: Record<string, number>; deathPlaces: Record<string, number> }[]) {
  const m = new Map<string, { place: string; kills: number; deaths: number }>();
  for (const s of stats) {
    for (const [p, n] of Object.entries(s.killPlaces)) { const e = m.get(p) ?? { place: p, kills: 0, deaths: 0 }; e.kills += n; m.set(p, e); }
    for (const [p, n] of Object.entries(s.deathPlaces)) { const e = m.get(p) ?? { place: p, kills: 0, deaths: 0 }; e.deaths += n; m.set(p, e); }
  }
  return [...m.values()].sort((a, b) => b.kills + b.deaths - (a.kills + a.deaths)).slice(0, 15);
}
