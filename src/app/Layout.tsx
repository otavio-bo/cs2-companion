import { useEffect, useRef, useState } from 'react';
import { UpdateBanner } from '@/app/Updater';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity, Bell, BookOpen, Crosshair, Cpu, Gamepad2, LayoutDashboard, Map, Medal, RefreshCw, Settings, Trophy, User,
} from 'lucide-react';
import { useApp } from './AppContext';
import { api } from '@/services/api';
import { Button } from '@/ui';
import { num, timeAgo } from '@/utils/format';
import type { Notification } from '@/types/models';

const NAV = [
  { group: 'Principal', items: [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/ranking', label: 'Ranking de times', icon: Medal },
    { to: '/crosshair', label: 'Miras', icon: Crosshair },
    { to: '/analytics', label: 'Partidas', icon: Activity },
    { to: '/maps', label: 'Mapas e Táticas', icon: Map },
  ] },
  { group: 'Sistema', items: [
    { to: '/optimizer', label: 'Desempenho', icon: Cpu },
    { to: '/games', label: 'Gaming Hub', icon: Gamepad2 },
    { to: '/datasync', label: 'Data Sync', icon: RefreshCw },
  ] },
  { group: 'Você', items: [
    { to: '/profile', label: 'Perfil e Metas', icon: Trophy },
    { to: '/settings', label: 'Configurações', icon: Settings },
    { to: '/help', label: 'Ajuda', icon: BookOpen },
  ] },
];

function LogoMark() {
  return (
    <div className="brand-mark" aria-hidden>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round">
        <circle cx="12" cy="12" r="6.5" /><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" />
      </svg>
    </div>
  );
}

function NotificationsButton() {
  const { unread, refreshUnread } = useApp();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  useEffect(() => {
    if (!open) return;
    api.notifications().then(setItems).catch(() => setItems([]));
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const markAll = async () => { await api.markNotificationsRead(); refreshUnread(); setItems((i) => i?.map((n) => ({ ...n, readAt: n.readAt ?? 'now' })) ?? null); };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <Button variant="ghost" iconOnly aria-label={`Notificações (${unread} não lidas)`} onClick={() => setOpen((o) => !o)} icon={<Bell size={17} />} />
      {unread > 0 && <span className="nav-count" style={{ position: 'absolute', top: -2, right: -4, pointerEvents: 'none' }}>{unread > 9 ? '9+' : unread}</span>}
      {open && (
        <div className="popover">
          <div className="card-head" style={{ padding: '12px 14px', margin: 0, borderBottom: '1px solid var(--border)' }}>
            <h3>Notificações</h3>
            <div className="right"><Button size="sm" variant="ghost" onClick={markAll} disabled={!unread}>Marcar todas como lidas</Button></div>
          </div>
          {items === null ? <div className="muted small" style={{ padding: 14 }}>Carregando…</div> : items.length === 0 ? (
            <div className="empty"><p>Nada por aqui. Avisos de sincronização, metas e conquistas aparecem neste painel.</p></div>
          ) : (
            <div className="list">
              {items.map((n) => (
                <div key={n.id} className={`list-item ${n.readAt ? '' : 'unread'}`} style={{ cursor: n.link ? 'pointer' : undefined, alignItems: 'flex-start' }}
                  onClick={async () => { if (!n.readAt) { await api.markNotificationsRead(n.id); refreshUnread(); } if (n.link) { navigate(n.link); setOpen(false); } }}>
                  <span className={`dot ${n.level === 'error' ? 'off' : n.level === 'warning' ? 'warn' : n.level === 'success' ? 'on' : ''}`} style={{ marginTop: 6 }} />
                  <div style={{ minWidth: 0 }}>
                    <div className="strong small">{n.title}</div>
                    {n.body && <div className="muted small" style={{ overflowWrap: 'anywhere' }}>{n.body}</div>}
                    <div className="tiny muted">{timeAgo(n.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function Layout() {
  const { hw, live, profile } = useApp();
  const navigate = useNavigate();
  const liveRecent = live?.connected && live.lastUpdate && Date.now() - new Date(live.lastUpdate).getTime() < 60_000;
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <LogoMark />
          <div><div className="brand-name">CS2 Companion</div><div className="brand-sub">Toolkit</div></div>
        </div>
        {NAV.map((g) => (
          <nav key={g.group} className="nav-group" aria-label={g.group}>
            <div className="nav-label">{g.group}</div>
            {g.items.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                <i.icon size={17} />{i.label}
              </NavLink>
            ))}
          </nav>
        ))}
        <div className="sidebar-foot">
          <div className="row nowrap"><span className={`dot ${liveRecent ? 'on' : ''}`} /> {liveRecent ? `Ao vivo: ${live?.map ?? 'CS2'}` : 'Jogo não conectado'}</div>
          {liveRecent && <div className="mono-num">{live?.kills}/{live?.deaths}/{live?.assists} · CT {live?.scoreCt} × {live?.scoreT} TR</div>}
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="topbar-status">
            <span className="pill" title="Uso de CPU agora"><Cpu size={13} /> CPU {hw ? `${num(hw.cpuPct)}%` : '—'}</span>
            <span className="pill" title="Uso de GPU (motor 3D)">GPU {hw?.gpuPct != null ? `${num(hw.gpuPct)}%` : '—'}</span>
            <span className="pill" title="Memória em uso">RAM {hw ? `${num(hw.ramPct)}%` : '—'}</span>
            {hw?.gpuTemp != null && <span className="pill">GPU {num(hw.gpuTemp)}°C</span>}
          </div>
          <div className="topbar-spacer" />
          <NotificationsButton />
          <button className="btn ghost" onClick={() => navigate('/profile')} aria-label="Abrir perfil">
            <User size={16} /> {profile?.nickname ?? 'Perfil'}
          </button>
        </header>
        <main className="content">
          <UpdateBanner />
          <Outlet />
        </main>
      </div>
    </div>
  );
}
