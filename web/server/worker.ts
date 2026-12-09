// Roda o parser fora da thread principal (demos grandes não travam o servidor).
import { parentPort, workerData } from 'node:worker_threads';
import { extractEvents } from './demo.ts';
import { analyze } from '../../src/demo/analyze.ts';

try {
  const analysis = analyze(extractEvents(workerData.path as string));
  parentPort!.postMessage({ ok: true, analysis });
} catch (e) {
  parentPort!.postMessage({ ok: false, error: e instanceof Error ? e.message : String(e) });
}
