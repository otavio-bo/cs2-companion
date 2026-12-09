// Web Worker: lê a demo com o demoparser2 compilado para WASM e roda a mesma análise do site.
import init, * as dp from './wasm/demoparser2.js';
import wasmUrl from './wasm/demoparser2_bg.wasm?url';
import { extractWith, type Row } from './extract.ts';
import { analyze } from './analyze.ts';

/** O WASM devolve Map para objetos; o extrator espera objetos simples. */
function plain(v: unknown): unknown {
  if (v instanceof Map) return Object.fromEntries([...v].map(([k, x]) => [k, plain(x)]));
  if (Array.isArray(v)) return v.map(plain);
  return v;
}
const rows = (v: unknown) => plain(v) as Row[];

let ready: Promise<unknown> | null = null;

self.onmessage = async (e: MessageEvent<ArrayBuffer>) => {
  try {
    ready ??= init({ module_or_path: wasmUrl });
    await ready;
    const file = new Uint8Array(e.data);
    const analysis = analyze(extractWith({
      parseHeader: () => plain(dp.parseHeader(file)) as Row,
      parseEvent: (name, player, other) => rows(dp.parseEvent(file, name, player, other)),
      parseTicks: (props, ticks) => rows(dp.parseTicks(file, props, Int32Array.from(ticks))),
    }));
    postMessage({ ok: true, analysis });
  } catch (err) {
    postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
