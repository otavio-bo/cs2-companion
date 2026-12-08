// Gera o latest.json que o atualizador do app lê na release mais recente do GitHub.
// Uso: node scripts/make-latest-json.mjs <pasta-do-bundle-nsis> <arquivo-de-notas.md> <saida.json>
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [nsisDir, notesFile, out] = process.argv.slice(2);
if (!nsisDir || !out) {
  console.error('uso: node scripts/make-latest-json.mjs <pasta-nsis> <notas.md> <saida.json>');
  process.exit(1);
}
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const setup = readdirSync(nsisDir).find((f) => f.endsWith(`${version}_x64-setup.exe`));
if (!setup) throw new Error(`instalador da versão ${version} não encontrado em ${nsisDir}`);
const signature = readFileSync(join(nsisDir, `${setup}.sig`), 'utf8').trim();
// O GitHub troca espaços por pontos no nome dos arquivos da release.
const asset = setup.replaceAll(' ', '.');
const latest = {
  version,
  notes: notesFile ? readFileSync(notesFile, 'utf8').trim() : '',
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature,
      url: `https://github.com/otavio-bo/cs2-companion/releases/download/v${version}/${asset}`,
    },
  },
};
writeFileSync(out, JSON.stringify(latest, null, 2) + '\n');
console.log(`latest.json da versão ${version} -> ${out}`);
