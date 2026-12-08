import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, ArrowDown, ArrowUp, Bell, Cpu, Crosshair, Eye, EyeOff, Gauge, LayoutGrid, Map, Medal, Radio, RefreshCw, Settings2, Target, Trophy, Users,
} from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Async, Button, Card, Empty, PageHeader, ReliabilityBadge, Stat, useUi } from '@/ui';
import { formatDateTime, mapName, num, timeAgo } from '@/utils/format';
import { statusLabel } from '@/integrations/sourceLabels';

type WidgetId = 'live' | 'profile' | 'recent_matches' | 'hardware' | 'current_config' | 'goals' | 'rankings' | 'notifications' | 'shortcuts' | 'app_updates';

const WIDGETS: Record<WidgetId, { title: string; wide?: boolean }> = {
  live: { title: 'Partida ao vivo (GSI)' },
  profile: { title: 'Seu desempenho' },
  recent_matches: { title: 'Partidas recentes', wide: true },
  hardware: { title: 'Hardware agora' },
  current_config: { title: 'Sua config no CS2' },
  goals: { title: 'Metas' },
  rankings: { title: 'Ranking oficial da Valve' },
  notifications: { title: 'Notificações' },
  shortcuts: { title: 'Atalhos' },
  app_updates: { title: 'Atualizações de dados' },
};
const ALL = Object.keys(WIDGETS) as WidgetId[];

function ProfileWidget() {
  const { dataVersion } = useApp();
  const { state, reload } = useAsync(() => api.stats({}), [dataVersion]);
  const nav = useNavigate();
  return (
    <Async state={state} reload={reload}>
      {(s) => s.summary.matches === 0 ? (
        <Empty icon={<Activity size={20} />} title="Sem partidas registradas" action={<Button size="sm" onClick={() => nav('/analytics')}>Conectar partidas</Button>}>
          Instale a integração GSI ou conecte a FACEIT para ver K/D, ADR e HS% reais.
        </Empty>
      ) : (
        <div className="grid g2">
          <Stat label="K/D" value={num(s.summary.kd, 2)} sm />
          <Stat label="ADR" value={num(s.summary.adr, 1)} sm />
          <Stat label="HS%" value={s.summary.hsPct != null ? num(s.summary.hsPct, 1) : null} suffix="%" sm />
          <Stat label="Vitórias" value={s.summary.winRate != null ? num(s.summary.winRate, 0) : null} suffix="%" sm hint={`${s.summary.matches} partidas`} />
        </div>
      )}
    </Async>
  );
}

function RecentMatchesWidget() {
  const { dataVersion } = useApp();
  const { state, reload } = useAsync(() => api.matches({}, 6), [dataVersion]);
  return (
    <Async state={state} reload={reload}>
      {(rows) => rows.length === 0 ? <p className="muted small">Nenhuma partida ainda. Elas aparecem aqui assim que o GSI ou a FACEIT registrar.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Mapa</th><th>Resultado</th><th className="num">K/D/A</th><th className="num">ADR</th><th>Quando</th><th>Origem</th></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td className="strong">{mapName(m.mapName)}</td>
                  <td className={`result-${m.result ?? 'tie'}`}>{m.result === 'win' ? 'Vitória' : m.result === 'loss' ? 'Derrota' : m.result === 'tie' ? 'Empate' : '—'} {m.scoreOwn != null && <span className="muted small">{m.scoreOwn}:{m.scoreEnemy}</span>}</td>
                  <td className="num mono-num">{m.kills ?? '—'}/{m.deaths ?? '—'}/{m.assists ?? '—'}</td>
                  <td className="num mono-num">{num(m.adr ?? (m.damage != null && m.rounds ? m.damage / m.rounds : null), 0)}</td>
                  <td className="muted small">{timeAgo(m.playedAt)}</td>
                  <td><span className="row nowrap small muted">{m.sourceName ?? 'Manual'} <ReliabilityBadge value={m.effectiveReliability} /></span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Async>
  );
}

function HardwareWidget() {
  const { hw } = useApp();
  const { state } = useAsync(() => api.hwHistory(30), []);
  const data = state.status === 'ok' ? state.data.map((r) => ({ t: r.ts.slice(11, 16), cpu: r.cpuPct, gpu: r.gpuPct })) : [];
  return (
    <div className="stack">
      <div className="grid g3">
        <Stat label="CPU" value={hw ? num(hw.cpuPct) : null} suffix="%" sm />
        <Stat label="GPU" value={hw?.gpuPct != null ? num(hw.gpuPct) : null} suffix="%" sm />
        <Stat label="RAM" value={hw ? num(hw.ramPct) : null} suffix="%" sm />
      </div>
      {data.length > 2 && (
        <div className="chart-box sm">
          <ResponsiveContainer>
            <AreaChart data={data} margin={{ left: -24, right: 4, top: 4, bottom: 0 }}>
              <defs><linearGradient id="cpuG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff5722" stopOpacity={0.4} /><stop offset="1" stopColor="#ff5722" stopOpacity={0} /></linearGradient></defs>
              <XAxis dataKey="t" tick={{ fill: '#9295a5', fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={30} />
              <YAxis domain={[0, 100]} tick={{ fill: '#9295a5', fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ background: '#1b1e2b', border: '1px solid #252938', borderRadius: 8 }} />
              <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#ff5722" fill="url(#cpuG)" strokeWidth={2} isAnimationActive={false} />
              <Area type="monotone" dataKey="gpu" name="GPU %" stroke="#00e676" fill="transparent" strokeWidth={1.5} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function CurrentConfigWidget() {
  const { state, reload } = useAsync(() => api.cs2ReadConfig(), []);
  return (
    <Async state={state} reload={reload}>
      {(c) => (
        <dl className="kv">
          <dt>Sensibilidade</dt><dd>{c.sensitivity ?? '—'}</dd>
          <dt>Zoom</dt><dd>{c.zoomSensitivity ?? '—'}</dd>
          <dt>Resolução</dt><dd>{c.resolutionW ? `${c.resolutionW}×${c.resolutionH} (${c.aspectRatio})` : '—'}</dd>
          <dt>Mira</dt><dd>estilo {c.crosshair.cl_crosshairstyle ?? 'padrão'} · tamanho {c.crosshair.cl_crosshairsize ?? 'padrão'} · gap {c.crosshair.cl_crosshairgap ?? 'padrão'}</dd>
          <dt>Lido em</dt><dd className="muted small">{formatDateTime(c.modifiedAt)}</dd>
        </dl>
      )}
    </Async>
  );
}

function GoalsWidget() {
  const { dataVersion } = useApp();
  const { state, reload } = useAsync(() => api.goals(), [dataVersion]);
  const nav = useNavigate();
  return (
    <Async state={state} reload={reload}>
      {(goals) => {
        const active = goals.filter((g) => g.status === 'active').slice(0, 3);
        return active.length === 0 ? <Empty title="Nenhuma meta ativa" action={<Button size="sm" onClick={() => nav('/profile')}>Criar meta</Button>} /> : (
          <div className="stack">
            {active.map((g) => (
              <div key={g.id} className="meter">
                <div className="row between small"><span className="strong">{g.title}</span><span className="muted mono-num">{num(g.current, 2)} / {num(g.target, 2)}</span></div>
                <div className="progress"><div style={{ width: `${g.progressPct ?? 0}%` }} /></div>
              </div>
            ))}
          </div>
        );
      }}
    </Async>
  );
}

function RankingsWidget() {
  const { dataVersion } = useApp();
  const { state, reload } = useAsync(() => api.rankings(5), [dataVersion]);
  const nav = useNavigate();
  return (
    <Async state={state} reload={reload}>
      {(r) => r.items.length === 0 ? (
        <Empty title="Ranking ainda não sincronizado" action={<Button size="sm" onClick={() => nav('/datasync')}>Abrir Data Sync</Button>}>O ranking oficial vem do repositório público da Valve.</Empty>
      ) : (
        <div className="stack tight">
          {r.items.map((t) => (
            <div key={t.teamId} className="row nowrap">
              <span className="mono-num strong" style={{ width: 22 }}>{t.standing}</span>
              <span className="strong ellipsis" style={{ flex: 1 }}>{t.name}</span>
              <span className="muted mono-num small">{t.points} pts</span>
            </div>
          ))}
          <div className="tiny muted">Valve Regional Standings · {r.asOf ?? '—'}</div>
        </div>
      )}
    </Async>
  );
}

function NotificationsWidget() {
  const { dataVersion } = useApp();
  const { state, reload } = useAsync(() => api.notifications(), [dataVersion]);
  return (
    <Async state={state} reload={reload}>
      {(items) => items.length === 0 ? <p className="muted small">Sem notificações.</p> : (
        <div className="stack tight">
          {items.slice(0, 5).map((n) => (
            <div key={n.id} className="row nowrap small">
              <span className={`dot ${n.level === 'error' ? 'off' : n.level === 'warning' ? 'warn' : n.level === 'success' ? 'on' : ''}`} />
              <span className={`ellipsis ${n.readAt ? 'muted' : 'strong'}`} style={{ flex: 1 }}>{n.title}</span>
              <span className="tiny muted">{timeAgo(n.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </Async>
  );
}

function UpdatesWidget() {
  const { dataVersion } = useApp();
  const { state, reload } = useAsync(() => api.listDataSources(), [dataVersion]);
  return (
    <Async state={state} reload={reload}>
      {(sources) => (
        <div className="stack tight">
          {sources.filter((s) => s.enabled).map((s) => (
            <div key={s.id} className="row nowrap small">
              <span className={`dot ${s.status === 'ok' ? 'on' : s.status === 'error' ? 'off' : 'warn'}`} />
              <span className="ellipsis" style={{ flex: 1 }}>{s.name}</span>
              <span className="muted tiny">{s.lastSuccessAt ? timeAgo(s.lastSuccessAt) : statusLabel[s.status]}</span>
            </div>
          ))}
          {sources.every((s) => !s.enabled) && <p className="muted small">Nenhuma fonte ativa. Ative fontes na Central Data Sync.</p>}
        </div>
      )}
    </Async>
  );
}

function LiveWidget() {
  const { live } = useApp();
  const recent = live?.connected && live.lastUpdate && Date.now() - new Date(live.lastUpdate).getTime() < 60_000;
  if (!recent || !live) return <p className="muted small">Abra o CS2 com a integração GSI instalada para ver placar e K/D em tempo real.</p>;
  return (
    <div className="stack">
      <div className="row between"><span className="strong">{mapName(live.map)}</span><span className="pill"><span className="dot on" /> {live.phase ?? 'ao vivo'}</span></div>
      <div className="grid g3">
        <Stat label="Placar" value={`${live.scoreCt}:${live.scoreT}`} sm hint="CT : TR" />
        <Stat label="K/D/A" value={`${live.kills}/${live.deaths}/${live.assists}`} sm />
        <Stat label="Round" value={live.round} sm />
      </div>
    </div>
  );
}

function ShortcutsWidget() {
  const nav = useNavigate();
  const items: [string, string, ReactNode][] = [
    ['/ranking', 'Ranking de times', <Medal size={16} />], ['/crosshair', 'Gerador de mira', <Crosshair size={16} />],
    ['/maps', 'Táticas', <Map size={16} />], ['/optimizer', 'Desempenho', <Gauge size={16} />],
    ['/datasync', 'Data Sync', <RefreshCw size={16} />], ['/profile', 'Metas', <Target size={16} />],
  ];
  return (
    <div className="grid g2">
      {items.map(([to, label, icon]) => <Button key={to} icon={icon} onClick={() => nav(to)} style={{ justifyContent: 'flex-start' }}>{label}</Button>)}
    </div>
  );
}

const RENDER: Record<WidgetId, () => ReactNode> = {
  live: () => <LiveWidget />, profile: () => <ProfileWidget />, recent_matches: () => <RecentMatchesWidget />, hardware: () => <HardwareWidget />,
  current_config: () => <CurrentConfigWidget />, goals: () => <GoalsWidget />, rankings: () => <RankingsWidget />,
  notifications: () => <NotificationsWidget />, shortcuts: () => <ShortcutsWidget />, app_updates: () => <UpdatesWidget />,
};
const ICONS: Record<WidgetId, ReactNode> = {
  live: <Radio size={16} />, profile: <Trophy size={16} />, recent_matches: <Activity size={16} />, hardware: <Cpu size={16} />,
  current_config: <Settings2 size={16} />, goals: <Target size={16} />, rankings: <Users size={16} />, notifications: <Bell size={16} />,
  shortcuts: <LayoutGrid size={16} />, app_updates: <RefreshCw size={16} />,
};

export default function Dashboard() {
  const { settings, setSetting, profile } = useApp();
  const { toast } = useUi();
  const [editing, setEditing] = useState(false);
  const layout = useMemo(() => {
    const raw = Array.isArray(settings['dashboard.layout']) ? (settings['dashboard.layout'] as string[]) : [];
    const valid = raw.filter((w): w is WidgetId => w in WIDGETS);
    return valid.length ? valid : (['live', 'profile', 'hardware', 'recent_matches', 'goals', 'rankings'] as WidgetId[]);
  }, [settings]);
  const save = (next: WidgetId[]) => setSetting('dashboard.layout', next).catch((e: Error) => toast('error', 'Não foi possível salvar o layout', e.message));
  const move = (id: WidgetId, d: -1 | 1) => {
    const i = layout.indexOf(id); const j = i + d;
    if (j < 0 || j >= layout.length) return;
    const next = [...layout]; [next[i], next[j]] = [next[j]!, next[i]!]; save(next);
  };
  const hidden = ALL.filter((w) => !layout.includes(w));
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';

  return (
    <div className="page">
      <PageHeader
        eyebrow="Dashboard"
        title={`${greet}${profile?.nickname ? `, ${profile.nickname}` : ''}`}
        desc="Seu resumo: desempenho real, estado do jogo e do computador, e o que mudou nas fontes de dados."
        actions={<Button icon={<LayoutGrid size={15} />} variant={editing ? 'primary' : 'default'} onClick={() => setEditing((e) => !e)}>{editing ? 'Concluir' : 'Personalizar'}</Button>}
      />
      {editing && hidden.length > 0 && (
        <Card title="Widgets ocultos" sub="Clique para adicionar ao dashboard">
          <div className="row">{hidden.map((w) => <Button key={w} size="sm" icon={<Eye size={14} />} onClick={() => save([...layout, w])}>{WIDGETS[w].title}</Button>)}</div>
        </Card>
      )}
      <div className="grid g3">
        {layout.map((id) => (
          <Card key={id} title={WIDGETS[id].title} icon={ICONS[id]} className={`${WIDGETS[id].wide ? 'span2' : ''} ${editing ? 'widget-edit' : ''}`}
            right={editing ? (
              <>
                <Button size="sm" iconOnly variant="ghost" aria-label="Mover para cima" onClick={() => move(id, -1)} icon={<ArrowUp size={14} />} />
                <Button size="sm" iconOnly variant="ghost" aria-label="Mover para baixo" onClick={() => move(id, 1)} icon={<ArrowDown size={14} />} />
                <Button size="sm" iconOnly variant="ghost" aria-label="Ocultar" onClick={() => save(layout.filter((w) => w !== id))} icon={<EyeOff size={14} />} />
              </>
            ) : undefined}>
            {RENDER[id]()}
          </Card>
        ))}
      </div>
    </div>
  );
}
