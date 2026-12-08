import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/ui';
import { api, type User } from './api';

interface Session { user: User | null; devLogin: boolean; loaded: boolean; refresh: () => void }
const SessionCtx = createContext<Session>({ user: null, devLogin: false, loaded: false, refresh: () => {} });
export const useSession = () => useContext(SessionCtx);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<Omit<Session, 'refresh'>>({ user: null, devLogin: false, loaded: false });
  const refresh = useCallback(() => { api.me().then((r) => setS({ ...r, loaded: true })).catch(() => setS((x) => ({ ...x, loaded: true }))); }, []);
  useEffect(refresh, [refresh]);
  return <SessionCtx.Provider value={{ ...s, refresh }}>{children}</SessionCtx.Provider>;
}

export function SteamButton({ label = 'Entrar com a Steam' }: { label?: string }) {
  return (
    <a className="btn steam-btn" href="/api/auth/steam">
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden fill="#fff"><path d="M12 2a10 10 0 0 0-9.96 9.17l5.36 2.22a2.8 2.8 0 0 1 1.6-.5l2.4-3.47v-.05a3.8 3.8 0 1 1 3.8 3.8h-.09l-3.42 2.44a2.83 2.83 0 0 1-5.62.4L2.24 14.5A10 10 0 1 0 12 2Zm-4.12 15.17-1.23-.51a2.13 2.13 0 1 0 1.17-2.92l1.27.53a1.57 1.57 0 1 1-1.2 2.9Zm9.55-7.75a2.53 2.53 0 1 0-2.53 2.53 2.53 2.53 0 0 0 2.53-2.53Zm-4.43 0a1.9 1.9 0 1 1 1.9 1.9 1.9 1.9 0 0 1-1.9-1.9Z" /></svg>
      {label}
    </a>
  );
}

export function LogoutButton() {
  const { refresh } = useSession();
  return <Button size="sm" variant="ghost" onClick={() => api.logout().then(() => { refresh(); location.assign('/'); })}>Sair</Button>;
}

