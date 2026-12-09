// Análise de uma demo no app: sha256 do arquivo + parser WASM num Web Worker (não trava a janela).
import type { MatchAnalysis } from './analyze.ts';

export async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Analisa os bytes de uma demo. O buffer é transferido para o worker e fica inutilizável aqui. */
export function analyzeDemo(buf: ArrayBuffer): Promise<MatchAnalysis> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./parser.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ ok: true; analysis: MatchAnalysis } | { ok: false; error: string }>) => {
      w.terminate();
      if (e.data.ok) resolve(e.data.analysis);
      else reject(new Error(e.data.error));
    };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message || 'Falha ao ler a demo.')); };
    w.postMessage(buf, [buf]);
  });
}
