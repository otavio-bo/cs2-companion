import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { listen } from '@tauri-apps/api/event';
import { api } from '@/services/api';
import { isTauri } from '@/native/runtime';
import type { HwSample, LiveState, UserProfile } from '@/types/models';

interface AppCtx {
  settings: Record<string, unknown>;
  setSetting: (key: string, value: unknown) => Promise<void>;
  profile: UserProfile | null;
  reloadProfile: () => void;
  hw: HwSample | null;
  live: LiveState | null;
  unread: number;
  refreshUnread: () => void;
  /** Incrementa quando a sincronização altera dados: telas usam como dependência para recarregar. */
  dataVersion: number;
  /** Avisa as telas que dados mudaram fora da sincronização (ex.: demo importada em segundo plano). */
  bumpData: () => void;
  ready: boolean;
}

const Ctx = createContext<AppCtx | null>(null);

/** Assina um evento do núcleo enquanto o componente estiver montado. */
export function useTauriEvent<T>(name: string, cb: (payload: T) => void) {
  useEffect(() => {
    if (!isTauri()) return;
    let off: (() => void) | undefined;
    let alive = true;
    listen<T>(name, (e) => cb(e.payload)).then((u) => (alive ? (off = u) : u()));
    return () => { alive = false; off?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [hw, setHw] = useState<HwSample | null>(null);
  const [live, setLive] = useState<LiveState | null>(null);
  const [unread, setUnread] = useState(0);
  const [dataVersion, setDataVersion] = useState(0);
  const [ready, setReady] = useState(false);

  const refreshUnread = useCallback(() => { api.notifications(true).then((n) => setUnread(n.length)).catch(() => {}); }, []);
  const reloadProfile = useCallback(() => { api.profile().then(setProfile).catch(() => {}); }, []);

  useEffect(() => {
    if (!isTauri()) { setReady(true); return; }
    Promise.all([api.getSettings().then(setSettings), api.profile().then(setProfile), api.gsiState().then(setLive)])
      .catch(() => {})
      .finally(() => setReady(true));
    refreshUnread();
  }, [refreshUnread]);

  useTauriEvent<HwSample>('hw://sample', setHw);
  useTauriEvent<LiveState>('gsi://state', setLive);
  useTauriEvent<number>('gsi://match-saved', () => { setDataVersion((v) => v + 1); refreshUnread(); });
  useTauriEvent<string>('datasync://changed', () => { setDataVersion((v) => v + 1); refreshUnread(); });

  const bumpData = useCallback(() => { setDataVersion((v) => v + 1); refreshUnread(); }, [refreshUnread]);

  const setSetting = useCallback(async (key: string, value: unknown) => {
    await api.setSetting(key, value);
    setSettings((s) => ({ ...s, [key]: value }));
  }, []);

  return (
    <Ctx.Provider value={{ settings, setSetting, profile, reloadProfile, hw, live, unread, refreshUnread, dataVersion, bumpData, ready }}>
      {children}
    </Ctx.Provider>
  );
}

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('AppProvider ausente');
  return c;
}
