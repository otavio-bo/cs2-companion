// Frontend do site. Usa o React, os componentes (src/ui) e o design (src/styles) do app desktop.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here('./client'),
  plugins: [react()],
  resolve: { alias: { '@': here('../src') }, dedupe: ['react', 'react-dom'] },
  build: { outDir: here('./dist'), emptyOutDir: true },
  server: { port: 5174, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8787' } },
});
