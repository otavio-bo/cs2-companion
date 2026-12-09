// Arquivo único (web/standalone/index.html): o mesmo site, mas a demo é analisada no navegador
// (demoparser2 em WASM) e o histórico fica no IndexedDB. Sem servidor: dá para arrastar para a Netlify.
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { loadMaps } from './server/content.ts';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const serverApi = here('./client/api.ts');
const localApi = here('./client/local/api.ts');
const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase();

/** Troca client/api.ts pela versão local em todo import, menos dentro da própria versão local. */
function localApiPlugin(): Plugin {
  return {
    name: 'cs2-local-api',
    enforce: 'pre',
    async resolveId(source, importer, opts) {
      if (!importer || norm(importer) === norm(localApi) || !/(^|\/)api(\.ts)?$/.test(source)) return null;
      const r = await this.resolve(source, importer, { ...opts, skipSelf: true });
      return r && norm(r.id) === norm(serverApi) ? localApi : null;
    },
  };
}

/** Mapas e callouts embutidos no build (mesma fonte do app: content/maps.json + migração). */
function mapsPlugin(): Plugin {
  return {
    name: 'cs2-maps',
    resolveId: (id) => (id === 'virtual:maps' ? '\0virtual:maps' : null),
    load: (id) => (id === '\0virtual:maps' ? `export default ${JSON.stringify(loadMaps())};` : null),
  };
}

/** Coloca JS e CSS dentro do HTML: o resultado é um único arquivo. */
function singleFilePlugin(): Plugin {
  return {
    name: 'cs2-single-file',
    enforce: 'post',
    // order 'post': roda depois do vite:build-import-analysis, que troca os marcadores __VITE_PRELOAD__.
    generateBundle: { order: 'post', handler(_opts, bundle) {
      const html = Object.values(bundle).find((f) => f.type === 'asset' && f.fileName.endsWith('.html'));
      if (!html || html.type !== 'asset') return;
      let src = String(html.source);
      for (const [name, f] of Object.entries(bundle)) {
        if (f.type === 'chunk' && f.isEntry) {
          src = src.replace(new RegExp(`<script[^>]*src="[^"]*${f.fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*></script>`),
            () => `<script type="module">${f.code.replace(/<\/script/gi, '<\\/script')}</script>`);
          delete bundle[name];
        } else if (f.type === 'asset' && f.fileName.endsWith('.css')) {
          src = src.replace(new RegExp(`<link[^>]*href="[^"]*${f.fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`),
            () => `<style>${String(f.source)}</style>`);
          delete bundle[name];
        }
      }
      const icon = readFileSync(here('./client/public/favicon.svg'), 'utf8');
      src = src.replace('href="/favicon.svg"', () => `href="data:image/svg+xml,${encodeURIComponent(icon)}"`);
      html.source = src;
    } },
  };
}

export default defineConfig({
  root: here('./client'),
  publicDir: false,
  plugins: [localApiPlugin(), mapsPlugin(), react(), singleFilePlugin()],
  resolve: { alias: { '@': here('../src') }, dedupe: ['react', 'react-dom'] },
  worker: { format: 'es', rolldownOptions: { output: { codeSplitting: false } } },
  build: {
    outDir: here('./standalone'),
    emptyOutDir: true,
    assetsInlineLimit: () => true,
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
