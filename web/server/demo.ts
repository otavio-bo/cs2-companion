// Versão Node: lê a demo do disco com o demoparser2 nativo.
import { createRequire } from 'node:module';
import type { DemoEvents } from '../../src/demo/analyze.ts';
import { extractWith, type Row } from '../../src/demo/extract.ts';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const parser: any = require('@laihoe/demoparser2');

export function extractEvents(path: string): DemoEvents {
  return extractWith({
    parseHeader: () => parser.parseHeader(path) as Row,
    parseEvent: (name, player, other) => parser.parseEvent(path, name, player, other) as Row[],
    parseTicks: (props, ticks) => parser.parseTicks(path, props, ticks) as Row[],
  });
}
