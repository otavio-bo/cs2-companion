// Atualização automática do app (tauri-plugin-updater). A atualização é assinada:
// o app só instala pacotes assinados com a chave do projeto.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { Download, X } from 'lucide-react';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { Button, useUi } from '@/ui';

type Status =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'none'; at: Date }
  | { kind: 'available'; update: Update }
  | { kind: 'downloading'; version: string; pct: number | null }
  | { kind: 'error'; message: string };

interface UpdaterCtx {
  status: Status;
  checkNow: () => Promise<Update | null>;
  install: () => Promise<void>;
}

const Ctx = createContext<UpdaterCtx | null>(null);
export const useUpdater = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('UpdaterProvider ausente');
  return c;
};

const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export function UpdaterProvider({ children }: { children: ReactNode }) {
  const { settings, ready } = useApp();
  const { confirm, toast } = useUi();
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const started = useRef(false);

  const checkNow = useCallback(async (): Promise<Update | null> => {
    if (!inTauri()) return null;
    setStatus({ kind: 'checking' });
    try {
      const update = await check();
      setStatus(update ? { kind: 'available', update } : { kind: 'none', at: new Date() });
      return update;
    } catch {
      setStatus({ kind: 'error', message: 'sem conexão com o GitHub agora. O app tenta de novo na próxima vez que abrir.' });
      return null;
    }
  }, []);

  /** Baixa, instala e reabre. O pacote só é aceito se a assinatura bater com a chave do projeto. */
  const apply = useCallback(async (update: Update) => {
    let total = 0;
    let got = 0;
    setStatus({ kind: 'downloading', version: update.version, pct: null });
    try {
      await update.downloadAndInstall((ev) => {
        if (ev.event === 'Started') total = ev.data.contentLength ?? 0;
        if (ev.event === 'Progress') {
          got += ev.data.chunkLength;
          setStatus({ kind: 'downloading', version: update.version, pct: total ? Math.round((got / total) * 100) : null });
        }
      });
      await relaunch();
    } catch (e) {
      setStatus({ kind: 'available', update });
      toast('error', 'Não foi possível atualizar', String(e));
    }
  }, [toast]);

  const install = useCallback(async () => {
    if (status.kind !== 'available') return;
    const { update } = status;
    const ok = await confirm({
      title: `Instalar a versão ${update.version}?`,
      body: 'O app baixa a atualização, fecha, instala e abre de novo sozinho. Seus dados, configs e estratégias continuam como estão.',
      confirmLabel: 'Atualizar agora',
    });
    if (ok) await apply(update);
  }, [status, confirm, apply]);

  // Ao abrir: procura versão nova e, se a instalação automática estiver ligada, instala sozinho.
  // Com o CS2 aberto, não interrompe: só mostra o aviso e instala na próxima vez.
  useEffect(() => {
    if (!ready || started.current || settings['updates.auto_check'] === false) return;
    started.current = true;
    const t = setTimeout(async () => {
      const update = await checkNow();
      if (!update || settings['updates.auto_install'] === false) return;
      const gameOpen = await api.cs2Running().catch(() => false);
      if (gameOpen) return;
      await apply(update);
    }, 3000);
    return () => clearTimeout(t);
  }, [ready, settings, checkNow, apply]);

  return <Ctx.Provider value={{ status, checkNow, install }}>{children}</Ctx.Provider>;
}

/** Faixa no topo do conteúdo quando há versão nova. */
export function UpdateBanner() {
  const { status, install } = useUpdater();
  const [hidden, setHidden] = useState<string | null>(null);
  if (status.kind === 'downloading') {
    return (
      <div className="alert info update-banner">
        <Download size={16} />
        <div style={{ flex: 1 }}>
          Atualizando para a versão {status.version}
          {status.pct != null ? ` (${status.pct}%)` : ''}… o app vai fechar, instalar e abrir de novo sozinho.
        </div>
      </div>
    );
  }
  if (status.kind !== 'available' || hidden === status.update.version) return null;
  const u = status.update;
  return (
    <div className="alert info update-banner">
      <Download size={16} />
      <div style={{ flex: 1 }}>
        <b>Versão {u.version} disponível.</b> Você está na {u.currentVersion}.
        {u.body ? <div className="small muted" style={{ marginTop: 4, whiteSpace: 'pre-line' }}>{u.body.split('\n').slice(0, 4).join('\n')}</div> : null}
      </div>
      <Button variant="primary" size="sm" onClick={() => void install()}>Atualizar agora</Button>
      <Button variant="ghost" size="sm" iconOnly icon={<X size={16} />} aria-label="Depois" title="Depois" onClick={() => setHidden(u.version)} />
    </div>
  );
}
