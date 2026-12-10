// Fluxo de importação de uma demo, usado pela tela "Importar demos" e pela vigia da pasta de replays.
import { api } from '@/services/api';
import { analyzeDemo, sha256Hex } from './run';
import type { MatchAnalysis } from './analyze.ts';

export type Me = { me: string; remember: boolean };
export type Stage = 'reading' | 'analyzing' | 'saving';
export interface Imported { id: number; duplicate: boolean; replacedGsi: number | null }

/** Conta do usuário na partida, se o perfil ou as contas Steam deste PC resolverem sem perguntar. */
export async function knownMe(a: MatchAnalysis): Promise<Me | null> {
  const ids = new Set(a.players.map((p) => p.steamid));
  const [profile, cs2] = await Promise.all([api.profile().catch(() => null), api.cs2Status().catch(() => null)]);
  const id = [profile?.steamId64, ...(cs2?.accounts ?? []).map((x) => x.steamId64)].find((x) => x && ids.has(x));
  return id ? { me: id, remember: !profile?.steamId64 } : null;
}

/**
 * Lê, analisa e grava uma demo. `whoAmI` decide quem é o usuário; devolve null para pular.
 * `auto` marca importações feitas sem o usuário pedir (o núcleo cria uma notificação).
 */
export async function importDemoFile(path: string, whoAmI: (a: MatchAnalysis) => Promise<Me | null>, opts: { auto?: boolean; onStage?: (s: Stage) => void } = {}): Promise<Imported | null> {
  opts.onStage?.('reading');
  const buf = await api.demoRead(path);
  const sha256 = await sha256Hex(buf);
  opts.onStage?.('analyzing');
  const analysis = await analyzeDemo(buf);
  const who = await whoAmI(analysis);
  if (!who) return null;
  opts.onStage?.('saving');
  return api.demoImport({ sha256, me: who.me, path, rememberMe: who.remember, auto: opts.auto ?? false, analysis });
}
