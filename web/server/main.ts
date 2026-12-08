// Sobe o site. Configuração só por variáveis de ambiente (nenhum segredo no código):
//   PORT (8787), HOST (127.0.0.1), BASE_URL (http://localhost:PORT), DATA_DIR (web/data),
//   STEAM_API_KEY (opcional: nome e avatar), DEV_LOGIN=1 (só desenvolvimento), MAX_UPLOAD_MB (600)
import { fileURLToPath } from 'node:url';
import { openDb } from './db.ts';
import { buildApp } from './app.ts';
import * as vrs from './vrs.ts';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';
const baseUrl = (process.env.BASE_URL ?? `http://localhost:${port}`).replace(/\/$/, '');
const dataDir = process.env.DATA_DIR ?? fileURLToPath(new URL('../data', import.meta.url));
const production = process.env.NODE_ENV === 'production';
const devLogin = process.env.DEV_LOGIN === '1' && !production;

const db = openDb(`${dataDir}/site.db`);
const app = await buildApp(db, {
  baseUrl,
  dataDir,
  staticDir: fileURLToPath(new URL('../dist', import.meta.url)),
  devLogin,
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB ?? 600),
  uploadsPerHour: Number(process.env.UPLOADS_PER_HOUR ?? 20),
});
vrs.schedule(db, (m) => app.log.info(m));
await app.listen({ port, host });
