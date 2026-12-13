import { useMemo, useState } from 'react';
import { Activity, FileUp, FlaskConical, Plug, Plus, Trash2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Alert, Async, Button, Card, Empty, Field, Modal, PageHeader, ReliabilityBadge, Stat, Toggle, useAction, useUi } from '@/ui';
import { formatDateTime, formatDay, MAP_NAMES, mapName, num } from '@/utils/format';
import type { MatchFilter } from '@/types/models';
import { DemoImportModal } from './matches/DemoImport';
import { MatchDetailDrawer } from './matches/MatchDetail';
import { DemoStats } from './matches/DemoStats';

const tip = { contentStyle: { background: '#1b1e2b', border: '1px solid #252938', borderRadius: 8, fontSize: 12 } };
const axis = { tick: { fill: '#9295a5', fontSize: 11 }, axisLine: false, tickLine: false } as const;
const PERIODS = { all: 'Tudo', '7': '7 dias', '30': '30 dias', '90': '90 dias' } as const;

function GsiCard() {
  const { state, reload } = useAsync(() => api.cs2Status(), []);
  const { busy, run } = useAction();
  const { live } = useApp();
  return (
    <Async state={state} reload={reload}>
      {(s) => (
        <Card title="Registro automático de partidas" icon={<Plug size={16} />} className="accent">
          {!s.install ? <p className="muted small">CS2 não encontrado neste computador.</p> : s.gsiInstalled ? (
            <div className="stack tight">
              <div className="row"><span className={`dot ${live?.connected ? 'on' : ''}`} /><span className="strong">GSI instalado</span><span className="muted small">{live?.connected ? 'recebendo dados do jogo' : 'aguardando o CS2 abrir'}</span></div>
              <p className="small muted">Cada partida competitiva/premier concluída é registrada com placar, K/D/A, dano e HS, direto do jogo (fonte oficial da Valve).</p>
            </div>
          ) : (
            <div className="stack">
              <p className="small muted">O Game State Integration é o recurso oficial da Valve para apps lerem o estado da partida. O app grava um arquivo de configuração na pasta do CS2 (com backup) e escuta só em 127.0.0.1.</p>
              <Button variant="primary" loading={busy === 'gsi'} onClick={() => run('gsi', () => api.cs2InstallGsi(), 'GSI instalado. Reinicie o CS2 para ativar.').then(reload)}>Instalar integração GSI</Button>
            </div>
          )}
        </Card>
      )}
    </Async>
  );
}

function AddMatchModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ mapName: 'de_mirage', playedAt: new Date().toISOString().slice(0, 16), result: 'win', scoreOwn: '13', scoreEnemy: '9', kills: '', deaths: '', assists: '', damage: '', headshotKills: '', mvps: '' });
  const { busy, run } = useAction();
  const n = (v: string) => (v.trim() === '' ? null : Number(v));
  const submit = () => run('save', () => api.matchAdd({
    mapName: f.mapName, playedAt: new Date(f.playedAt).toISOString(), result: f.result || null, scoreOwn: n(f.scoreOwn), scoreEnemy: n(f.scoreEnemy),
    kills: Number(f.kills), deaths: Number(f.deaths), assists: n(f.assists), damage: n(f.damage), rounds: null, headshotKills: n(f.headshotKills), mvps: n(f.mvps),
  }), 'Partida registrada').then((id) => { if (id) { onSaved(); onClose(); } });
  const input = (k: keyof typeof f, label: string, type = 'number') => (
    <Field label={label}><input className="input" type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
  );
  return (
    <Modal title="Registrar partida manualmente" onClose={onClose} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy === 'save'} disabled={f.kills === '' || f.deaths === ''} onClick={submit}>Salvar</Button></>}>
      <p className="small muted">Use para partidas que o GSI não registrou. Ficam marcadas como “Seu dado”.</p>
      <div className="grid g2">
        <Field label="Mapa"><select className="select" value={f.mapName} onChange={(e) => setF({ ...f, mapName: e.target.value })}>{Object.entries(MAP_NAMES).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
        {input('playedAt', 'Data e hora', 'datetime-local')}
        <Field label="Resultado"><select className="select" value={f.result} onChange={(e) => setF({ ...f, result: e.target.value })}><option value="win">Vitória</option><option value="loss">Derrota</option><option value="tie">Empate</option></select></Field>
        <div className="grid g2">{input('scoreOwn', 'Seu time')}{input('scoreEnemy', 'Adversário')}</div>
      </div>
      <div className="grid g3">{input('kills', 'Kills *')}{input('deaths', 'Mortes *')}{input('assists', 'Assistências')}{input('damage', 'Dano total')}{input('headshotKills', 'Kills de HS')}{input('mvps', 'MVPs')}</div>
    </Modal>
  );
}

export default function Analytics() {
  const { dataVersion } = useApp();
  const [source, setSource] = useState('');
  const [map, setMap] = useState('');
  const [period, setPeriod] = useState<keyof typeof PERIODS>('all');
  const [demo, setDemo] = useState(false);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [detail, setDetail] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const { confirm } = useUi();
  const { run } = useAction();
  const filter: MatchFilter = useMemo(() => ({
    source: source || null, map: map || null, includeDemo: demo,
    from: period === 'all' ? null : new Date(Date.now() - Number(period) * 86400000).toISOString(),
  }), [source, map, period, demo]);
  const stats = useAsync(() => api.stats(filter), [filter, dataVersion, tick]);
  const list = useAsync(() => api.matches(filter, 100), [filter, dataVersion, tick]);
  const del = async (id: number) => {
    if (await confirm({ title: 'Excluir partida', body: <p>A partida sai das estatísticas. Esta ação não pode ser desfeita.</p>, confirmLabel: 'Excluir', danger: true })) {
      await run('del', () => api.matchDelete(id), 'Partida excluída'); setTick((t) => t + 1);
    }
  };

  return (
    <div className="page">
      <PageHeader eyebrow="Partidas" title="Análise de partidas"
        desc="Estatísticas calculadas só a partir das suas partidas registradas (demos, GSI, FACEIT ou lançamento manual). Nada é estimado."
        actions={<><Button variant="primary" icon={<FileUp size={15} />} onClick={() => setImporting(true)}>Importar demos</Button><Button icon={<Plus size={15} />} onClick={() => setAdding(true)}>Registrar partida</Button></>} />
      <GsiCard />
      <div className="row">
        <select className="select" style={{ width: 170 }} value={source} onChange={(e) => setSource(e.target.value)} aria-label="Origem">
          <option value="">Todas as origens</option><option value="demo">Demos</option><option value="gsi">Jogo (GSI)</option><option value="faceit">FACEIT</option><option value="manual">Manual</option>
        </select>
        <select className="select" style={{ width: 150 }} value={map} onChange={(e) => setMap(e.target.value)} aria-label="Mapa">
          <option value="">Todos os mapas</option>{Object.entries(MAP_NAMES).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>
        <select className="select" style={{ width: 130 }} value={period} onChange={(e) => setPeriod(e.target.value as keyof typeof PERIODS)} aria-label="Período">
          {Object.entries(PERIODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="check"><Toggle on={demo} onChange={setDemo} label="Incluir dados demonstrativos" /> Incluir dados demonstrativos</label>
      </div>
      {demo && <div className="demo-ribbon"><FlaskConical size={14} /> Dados demonstrativos incluídos: partidas fictícias entram nos números abaixo.</div>}
      <Async state={stats.state} reload={stats.reload}>
        {(s) => s.summary.matches === 0 ? (
          <Card><Empty icon={<Activity size={22} />} title="Nenhuma partida neste filtro">Importe as demos das suas partidas, instale o GSI acima, conecte a FACEIT na Central Data Sync ou registre uma partida manualmente.</Empty></Card>
        ) : (
          <>
            <div className="grid g4">
              <Card><Stat label="K/D" value={num(s.summary.kd, 2)} hint={`${s.summary.kills ?? 0} kills · ${s.summary.deaths ?? 0} mortes`} /></Card>
              <Card><Stat label="ADR" value={s.summary.adr != null ? num(s.summary.adr, 1) : null} hint="dano médio por round" /></Card>
              <Card><Stat label="HS%" value={s.summary.hsPct != null ? num(s.summary.hsPct, 1) : null} suffix={s.summary.hsPct != null ? '%' : ''} hint="das kills com HS registrado" /></Card>
              <Card><Stat label="Taxa de vitória" value={s.summary.winRate != null ? num(s.summary.winRate, 1) : null} suffix={s.summary.winRate != null ? '%' : ''} hint={`${s.summary.wins ?? 0}V ${s.summary.losses ?? 0}D ${s.summary.ties ?? 0}E · ${s.summary.matches} partidas`} /></Card>
            </div>
            <div className="grid g2">
              <Card title="Evolução por partida" sub="K/D e ADR (últimas 60)">
                <div className="chart-box">
                  <ResponsiveContainer>
                    <LineChart data={s.timeline.map((t) => ({ ...t, d: formatDay(t.playedAt) }))} margin={{ left: -18, right: 8, top: 6 }}>
                      <CartesianGrid stroke="#1f2231" vertical={false} />
                      <XAxis dataKey="d" {...axis} minTickGap={24} />
                      <YAxis yAxisId="kd" {...axis} />
                      <YAxis yAxisId="adr" orientation="right" {...axis} />
                      <Tooltip {...tip} />
                      <Line yAxisId="kd" dataKey="kd" name="K/D" stroke="#ff5722" strokeWidth={2} dot={false} connectNulls />
                      <Line yAxisId="adr" dataKey="adr" name="ADR" stroke="#00e676" strokeWidth={1.5} dot={false} connectNulls />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              <Card title="Por mapa" sub="Taxa de vitória (%)">
                <div className="chart-box">
                  <ResponsiveContainer>
                    <BarChart data={s.byMap.map((m) => ({ ...m, name: mapName(m.mapName), wr: m.decided ? Math.round((m.wins / m.decided) * 100) : 0 }))} margin={{ left: -18, right: 8, top: 6 }}>
                      <CartesianGrid stroke="#1f2231" vertical={false} />
                      <XAxis dataKey="name" {...axis} />
                      <YAxis domain={[0, 100]} {...axis} />
                      <Tooltip {...tip} cursor={{ fill: '#ffffff08' }} />
                      <Bar dataKey="wr" name="Vitórias %" fill="#ff5722" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </div>
            <Card flush title="Estatísticas por mapa">
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table className="table">
                  <thead><tr><th>Mapa</th><th className="num">Partidas</th><th className="num">Vitórias</th><th className="num">K/D</th><th className="num">ADR</th><th className="num">HS%</th></tr></thead>
                  <tbody>{s.byMap.map((m) => (
                    <tr key={m.mapName}><td className="strong">{mapName(m.mapName)}</td><td className="num">{m.matches}</td><td className="num">{m.decided ? `${Math.round((m.wins / m.decided) * 100)}%` : '—'}</td><td className="num mono-num">{num(m.kd, 2)}</td><td className="num mono-num">{num(m.adr, 1)}</td><td className="num mono-num">{m.hsPct != null ? `${num(m.hsPct, 1)}%` : '—'}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </Card>
          </>
        )}
      </Async>
      <DemoStats map={map || null} from={filter.from ?? null} version={dataVersion + tick} />
      <Async state={list.state} reload={list.reload}>
        {(rows) => rows.length > 0 && (
          <Card flush title="Partidas" sub={`${rows.length} mais recentes`}>
            <div className="table-wrap" style={{ marginTop: 8 }}>
              <table className="table">
                <thead><tr><th>Data</th><th>Mapa</th><th>Resultado</th><th className="num">K</th><th className="num">D</th><th className="num">A</th><th className="num">ADR</th><th className="num">HS</th><th>Origem</th><th /></tr></thead>
                <tbody>{rows.map((m) => (
                  <tr key={m.id} onClick={m.sourceId === 'demo' ? () => setDetail(m.id) : undefined} style={m.sourceId === 'demo' ? { cursor: 'pointer' } : undefined} title={m.sourceId === 'demo' ? 'Ver placar completo' : undefined}>
                    <td className="small muted">{formatDateTime(m.playedAt)}</td>
                    <td className="strong">{mapName(m.mapName)}</td>
                    <td className={`result-${m.result ?? 'tie'}`}>{m.result === 'win' ? 'V' : m.result === 'loss' ? 'D' : m.result === 'tie' ? 'E' : '—'} <span className="muted small">{m.scoreOwn != null ? `${m.scoreOwn}:${m.scoreEnemy}` : ''}</span></td>
                    <td className="num mono-num">{m.kills ?? '—'}</td><td className="num mono-num">{m.deaths ?? '—'}</td><td className="num mono-num">{m.assists ?? '—'}</td>
                    <td className="num mono-num">{num(m.adr ?? (m.damage != null && m.rounds ? m.damage / m.rounds : null), 0)}</td>
                    <td className="num mono-num">{m.headshotKills ?? (m.hsPct != null ? `${num(m.hsPct)}%` : '—')}</td>
                    <td><div className="row nowrap small muted">{m.sourceName ?? 'Manual'} <ReliabilityBadge value={m.effectiveReliability} /></div></td>
                    <td><Button size="sm" iconOnly variant="ghost" aria-label="Excluir partida" icon={<Trash2 size={14} />} onClick={(e) => { e.stopPropagation(); del(m.id); }} /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </Card>
        )}
      </Async>
      <Alert tone="info">Quando a fonte não informa um valor (ex.: dano em partidas antigas), ele fica fora da média em vez de virar zero.</Alert>
      {importing && <DemoImportModal onClose={() => setImporting(false)} onImported={() => setTick((t) => t + 1)} />}
      {detail != null && <MatchDetailDrawer id={detail} onClose={() => setDetail(null)} />}
      {adding && <AddMatchModal onClose={() => setAdding(false)} onSaved={() => setTick((t) => t + 1)} />}
    </div>
  );
}
