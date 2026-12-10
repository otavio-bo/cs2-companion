// Vigia a pasta de replays do CS2 e importa sozinho cada demo nova (opção cs2.demo_auto_import, ligada por padrão).
// O CS2 só grava a demo quando o usuário a baixa em "Assistir → Suas partidas"; a vigia pega a partir daí.
import { useEffect, useRef } from 'react';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { useUi } from '@/ui';
import { importDemoFile, knownMe } from '@/demo/importer';

const EVERY_MS = 45_000;
/** Um download em andamento ainda está mudando: só importa arquivos parados há esse tempo e com o mesmo tamanho. */
const SETTLE_MS = 20_000;

export function DemoWatcher() {
  const { settings, bumpData } = useApp();
  const { toast } = useUi();
  const enabled = settings['cs2.demo_auto_import'] !== false;
  const sizes = useRef(new Map<string, number>());
  const skip = useRef(new Set<string>());
  const busy = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const tick = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        const { files } = await api.demoList();
        const now = Date.now();
        for (const f of files) {
          if (stopped) break;
          const before = sizes.current.get(f.path);
          sizes.current.set(f.path, f.size);
          if (f.imported || skip.current.has(f.path) || before !== f.size) continue;
          if (!f.modifiedAt || now - Date.parse(f.modifiedAt) < SETTLE_MS) continue;
          try {
            const r = await importDemoFile(f.path, knownMe, { auto: true });
            if (!r) {
              skip.current.add(f.path);
              toast('info', 'Demo não importada', `${f.name}: sua conta Steam não está nesta partida. Use "Importar demos" em Partidas para escolher o jogador.`);
            } else if (!r.duplicate) {
              bumpData();
              toast('success', 'Demo importada', `${f.name}${r.replacedGsi ? ' (substituiu o registro do GSI)' : ''}`);
            }
          } catch (e) {
            skip.current.add(f.path);
            toast('warning', 'Falha ao importar demo', `${f.name}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      } catch {
        // CS2 ausente ou pasta inacessível: tenta de novo no próximo ciclo
      } finally {
        busy.current = false;
      }
    };
    void tick();
    const id = setInterval(() => void tick(), EVERY_MS);
    return () => { stopped = true; clearInterval(id); };
  }, [enabled, bumpData, toast]);

  return null;
}
