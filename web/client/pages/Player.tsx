import { useMemo } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Activity, Brain, Crosshair, GitCompare, Map as MapIcon, MapPin, Settings, Swords, Upload } from 'lucide-react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Alert, Async, Button, Card, Empty, Field, Stat, Toggle, useAction, useUi } from '@/ui';
import { useAsync } from '@/hooks/useAsync';
import { formatDay, initials, mapName, num } from '@/utils/format';
import { api, MODE, TYPE_LABEL, type Player, type Totals } from '../api';
import { LogoutButton, useSession } from '../session';

const tip = { contentStyle: { background: '#1b1e2b', border: '1px solid #252938', borderRadius: 8, fontSize: 12 } };
const axis = { tick: { fill: '#9295a5', fontSize: 11 }, axisLine: false, tickLine: false } as const;
const PERIODS: Record<string, string> = { '': 'Todo o período', '7': 'Últimos 7 dias', '30': 'Últimos 30 dias', '90': 'Últimos 90 dias', '365': 'Último ano' };
const daysAgo = (d: string) => new Date(Date.now() - Number(d) * 86400_000).toISOString().slice(0, 10);

function Filters({ p }: { p: Player }) {
  const [sp, setSp] = useSearchParams();
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  return (
    <div className="filters">
      <Field label="Período"><select className="select" value={sp.get('dias') ?? ''} onChange={(e) => set('dias', e.target.value)}>{Object.entries(PERIODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Mapa"><select className="select" value={sp.get('mapa') ?? ''} onChange={(e) => set('mapa', e.target.value)}><option value="">Todos</option>{p.available.maps.map((m) => <option key={m} value={m}>{mapName(m)}</option>)}</select></Field>
      <Field label="Tipo de partida"><select className="select" value={sp.get('tipo') ?? ''} onChange={(e) => set('tipo', e.target.value)}><option value="">Todos</option>{p.available.types.map((t) => <option key={t} value={t}>{TYPE_LABEL[t] ?? t}</option>)}</select></Field>
      {(sp.get('dias') || sp.get('mapa') || sp.get('tipo')) && <Button size="sm" variant="ghost" onClick={() => setSp(new URLSearchParams(), { replace: true })}>Limpar filtros</Button>}
    </div>
  );
}

function Delta({ now, before, digits = 2, invert = false, suffix = '' }: { now: number; before: number; digits?: number; invert?: boolean; suffix?: string }) {
  const d = now - before;
  if (Math.abs(d) < 10 ** -digits) return <span className="muted">=</span>;
  const good = invert ? d < 0 : d > 0;
  return <span className={good ? 'pos' : 'neg'}>{d > 0 ? '+' : ''}{num(d, digits)}{suffix}</span>;
}

function Comparison({ c }: { c: NonNullable<Player['report']['comparison']> }) {
  const rows: [string, (t: Totals) => number, number, boolean, string][] = [
    ['Rating 1.0', (t) => t.rating1, 2, false, ''], ['ADR', (t) => t.adr, 1, false, ''], ['KAST', (t) => t.kastPct, 1, false, '%'],
    ['HS%', (t) => t.hsPct, 1, false, '%'], ['K/D', (t) => t.kd, 2, false, ''], ['Mortes por round', (t) => t.dpr, 2, true, ''],
    ['Aberturas vencidas', (t) => t.openingSuccess, 1, false, '%'], ['Vitórias', (t) => t.winRate, 1, false, '%'],
  ];
  return (
    <table className="table">
      <thead><tr><th /><th className="num">{c.n} anteriores</th><th className="num">Últimas {c.n}</th><th className="num">Variação</th></tr></thead>
      <tbody>{rows.map(([label, f, d, inv, s]) => (
        <tr key={label}><td>{label}</td><td className="num">{num(f(c.before), d)}{s}</td><td className="num strong">{num(f(c.recent), d)}{s}</td><td className="num"><Delta now={f(c.recent)} before={f(c.before)} digits={d} invert={inv} suffix={s} /></td></tr>
      ))}</tbody>
    </table>
  );
}

function LocalSettings() {
  const { confirm } = useUi();
  const { refresh } = useSession();
  const { run } = useAction();
  return (
    <Card title="Seus dados neste navegador" icon={<Settings size={16} />}>
      <p className="small muted">As partidas ficam salvas só neste navegador. Limpar os dados do site no navegador também apaga o histórico.</p>
      <div className="row" style={{ marginTop: 10 }}>
        <Button size="sm" variant="danger" onClick={async () => {
          if (!(await confirm({ title: 'Apagar tudo?', body: 'Todas as partidas analisadas neste navegador serão apagadas. Não dá para desfazer.', confirmLabel: 'Apagar tudo', danger: true }))) return;
          await run('del', () => api.deleteAccount(), 'Dados apagados');
          refresh(); location.hash = '#/';
        }}>Apagar todas as partidas</Button>
      </div>
    </Card>
  );
}

function OwnerSettings({ p, reload }: { p: Player; reload: () => void }) {
  const { run } = useAction();
  const { confirm } = useUi();
  const { refresh } = useSession();
  if (MODE === 'local') return <LocalSettings />;
  return (
    <Card title="Sua conta" icon={<Settings size={16} />}>
      <div className="stack">
        <div className="row between">
          <div><div className="strong small">Perfil público</div><div className="tiny muted">Outras pessoas veem este perfil e o seu nome vira link nas partidas.</div></div>
          <Toggle label="Perfil público" on={!!p.user.public} onChange={(v) => run('pub', () => api.setPublic(v), v ? 'Perfil público' : 'Perfil privado').then(reload)} />
        </div>
        <div className="row">
          <LogoutButton />
          <Button size="sm" variant="danger" onClick={async () => {
            if (!(await confirm({ title: 'Excluir conta?', body: 'Sua conta e sessão são apagadas. As partidas enviadas continuam no site porque contêm outros 9 jogadores; o seu perfil deixa de existir. Não dá para desfazer.', confirmLabel: 'Excluir conta', danger: true }))) return;
            await run('del', () => api.deleteAccount(), 'Conta excluída');
            refresh(); location.assign('/');
          }}>Excluir conta</Button>
        </div>
      </div>
    </Card>
  );
}

export function PlayerPage() {
  const { steamid = '' } = useParams();
  const [sp] = useSearchParams();
  const f = { from: sp.get('dias') ? daysAgo(sp.get('dias')!) : undefined, map: sp.get('mapa') ?? undefined, type: sp.get('tipo') ?? undefined };
  const { state, reload } = useAsync(() => api.player(steamid, f), [steamid, f.from, f.map, f.type]);
  return <Async state={state} reload={reload}>{(p) => <PlayerView p={p} reload={reload} />}</Async>;
}

function PlayerView({ p, reload }: { p: Player; reload: () => void }) {
  const t = p.totals;
  const navigate = useNavigate();
  const chart = useMemo(() => [...p.matches].reverse().map((m, i) => ({ i: i + 1, dia: formatDay(m.playedAt), mapa: mapName(m.map), rating: m.rating1, adr: m.adr, kast: m.kastPct })), [p.matches]);
  const lobby = p.report.lobby;
  const clutchesTried = t.clutches.reduce((a, c) => a + c.attempts, 0);
  return (
    <div className="page">
      <div className="row" style={{ gap: 16 }}>
        {p.user.avatar ? <img src={p.user.avatar} alt="" className="avatar lg" style={{ objectFit: 'cover' }} /> : <span className="avatar lg">{initials(p.user.name)}</span>}
        <div>
          <div className="eyebrow" style={{ color: 'var(--primary)', fontWeight: 700, letterSpacing: '0.16em', fontSize: 11, textTransform: 'uppercase' }}>{MODE === 'local' ? 'Histórico neste navegador' : `Perfil ${p.user.public ? 'público' : 'privado'}`}</div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>{p.user.name}</h1>
          <div className="small muted">{p.available.total} partida(s) analisada(s) · <a href={`https://steamcommunity.com/profiles/${p.user.steamid}`} target="_blank" rel="noreferrer">perfil Steam</a></div>
        </div>
        {p.isMe && <Link to="/enviar" className="btn primary" style={{ marginLeft: 'auto' }}><Upload size={14} />Enviar demo</Link>}
      </div>

      {p.available.total === 0 ? (
        <Empty icon={<Upload size={20} />} title="Nenhuma partida ainda" action={p.isMe ? <Link to="/enviar" className="btn primary">Enviar a primeira demo</Link> : undefined}>
          As estatísticas aparecem quando uma demo em que este jogador participou é enviada ao site.
        </Empty>
      ) : (
        <>
          <Filters p={p} />
          {t.matches === 0 ? <Alert tone="info">Nenhuma partida com esses filtros.</Alert> : (
            <>
              <div className="grid g4">
                <div className="card"><Stat label="Rating 1.0" value={num(t.rating1, 2)} hint={lobby ? `outros jogadores: ${num(lobby.rating1, 2)}` : 'HLTV, fórmula pública'} /></div>
                <div className="card"><Stat label="ADR" value={num(t.adr, 1)} hint={lobby ? `outros jogadores: ${num(lobby.adr, 1)}` : `${num(t.damage)} de dano em ${t.rounds} rounds`} /></div>
                <div className="card"><Stat label="KAST" value={num(t.kastPct, 1)} suffix="%" hint={lobby ? `outros jogadores: ${num(lobby.kastPct, 1)}%` : 'abate, assistência, sobreviveu ou trocado'} /></div>
                <div className="card"><Stat label="Vitórias" value={num(t.winRate, 0)} suffix="%" hint={`${t.wins}V · ${t.losses}D${t.ties ? ` · ${t.ties}E` : ''} em ${t.matches} partidas`} /></div>
                <div className="card"><Stat sm label="K/D · K/D/A" value={`${num(t.kd, 2)} · ${t.kills}/${t.deaths}/${t.assists}`} hint={`${num(t.kpr, 2)} abates e ${num(t.dpr, 2)} mortes por round`} /></div>
                <div className="card"><Stat sm label="HS%" value={`${num(t.hsPct, 1)}%`} hint={lobby ? `outros jogadores: ${num(lobby.hsPct, 1)}%` : `${t.headshots} abates na cabeça`} /></div>
                <div className="card"><Stat sm label="Aberturas" value={`${t.firstKills} / ${t.firstDeaths}`} hint={`first kills / first deaths · ${num(t.openingSuccess, 0)}% vencidas`} /></div>
                <div className="card"><Stat sm label="Trocas" value={`${t.tradeKills} / ${t.tradedDeaths}`} hint="trocou um companheiro / foi trocado" /></div>
              </div>

              <Card title="Relatório" sub={`gerado das suas ${t.matches} partidas no filtro`} icon={<Brain size={16} />}>
                {p.report.insights.length === 0 ? <p className="muted small">Nenhum ponto se destacou: seus números estão perto dos outros jogadores das suas partidas.</p> : (
                  <div className="grid g2">
                    {p.report.insights.map((i, n) => (
                      <div key={n} className={`insight ${i.kind}`}>
                        <div style={{ minWidth: 0 }}>
                          <div className="k">{{ forte: 'Ponto forte', fraco: 'Dificuldade', tendencia: 'Tendência', consistencia: 'Consistência', aviso: 'Aviso' }[i.kind]}</div>
                          <div className="strong">{i.title}</div>
                          <div className="small muted">{i.detail}</div>
                          {i.training && <div className="train">Treino sugerido: {i.training}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <p className="tiny muted" style={{ marginTop: 10 }}>As comparações usam só os outros jogadores das mesmas partidas. Sem dados suficientes, o relatório avisa em vez de concluir.</p>
              </Card>

              <Card title="Evolução" sub="partida a partida, da mais antiga para a mais recente" icon={<Activity size={16} />}>
                {chart.length < 2 ? <p className="muted small">O gráfico aparece a partir de 2 partidas.</p> : (
                  <div className="grid g2">
                    <div className="chart-box">
                      <ResponsiveContainer>
                        <LineChart data={chart}><CartesianGrid stroke="#1c1f2c" vertical={false} /><XAxis dataKey="dia" {...axis} /><YAxis {...axis} domain={[0, 'auto']} width={34} /><Tooltip {...tip} labelFormatter={(_, pl) => `${pl?.[0]?.payload?.dia ?? ''} · ${pl?.[0]?.payload?.mapa ?? ''}`} />
                          <Line type="monotone" dataKey="rating" name="Rating 1.0" stroke="#ff5722" strokeWidth={2} dot={{ r: 3 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="chart-box">
                      <ResponsiveContainer>
                        <LineChart data={chart}><CartesianGrid stroke="#1c1f2c" vertical={false} /><XAxis dataKey="dia" {...axis} /><YAxis {...axis} width={34} /><Tooltip {...tip} /><Legend wrapperStyle={{ fontSize: 12 }} />
                          <Line type="monotone" dataKey="adr" name="ADR" stroke="#00e676" strokeWidth={2} dot={{ r: 2 }} />
                          <Line type="monotone" dataKey="kast" name="KAST %" stroke="#9295a5" strokeWidth={2} dot={{ r: 2 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
                {p.report.consistency && <p className="small muted" style={{ marginTop: 8 }}>Consistência: rating médio {num(p.report.consistency.mean, 2)}, desvio-padrão {num(p.report.consistency.stdev, 2)}.</p>}
              </Card>

              {p.report.comparison && (
                <Card title="Comparação de períodos" sub={`últimas ${p.report.comparison.n} partidas contra as ${p.report.comparison.n} anteriores`} icon={<GitCompare size={16} />} flush><Comparison c={p.report.comparison} /></Card>
              )}

              <Card title="Mapas" sub="rounds vencidos por lado" icon={<MapIcon size={16} />} flush>
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>Mapa</th><th className="num">Partidas</th><th className="num">Vitórias</th><th className="num">Rating</th><th className="num">ADR</th><th className="num">KAST</th><th className="num">CT rounds</th><th className="num">TR rounds</th><th className="num">ADR CT / TR</th></tr></thead>
                    <tbody>{p.maps.map((m) => (
                      <tr key={m.map}>
                        <td className="strong">{mapName(m.map)}</td><td className="num">{m.matches}</td>
                        <td className="num">{m.wins}-{m.losses} <span className="muted">({num(m.winRate, 0)}%)</span></td>
                        <td className="num">{num(m.rating1, 2)}</td><td className="num">{num(m.adr, 1)}</td><td className="num">{num(m.kastPct, 0)}%</td>
                        <td className="num">{m.ctRounds ? `${num(m.ctRoundWin, 0)}%` : '—'}</td><td className="num">{m.tRounds ? `${num(m.tRoundWin, 0)}%` : '—'}</td>
                        <td className="num">{num(m.ctAdr, 0)} / {num(m.tAdr, 0)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </Card>

              <div className="grid g3">
                <Card title="Clutches" sub={`${clutchesTried} situação(ões)`} icon={<Swords size={16} />}>
                  <table className="table"><tbody>{t.clutches.map((c) => (
                    <tr key={c.vs}><td>1v{c.vs}</td><td className="num">{c.won}/{c.attempts}</td><td className="num muted">{c.attempts ? `${num((c.won / c.attempts) * 100, 0)}%` : '—'}</td></tr>
                  ))}</tbody></table>
                  <div className="row small muted" style={{ marginTop: 8 }}>Multikills: 2K {t.multikills.k2} · 3K {t.multikills.k3} · 4K {t.multikills.k4} · ACE {t.multikills.k5}</div>
                </Card>
                <Card title="Utilitária" icon={<Crosshair size={16} />}>
                  <dl className="kv">
                    <dt>Granadas por round</dt><dd>{num(t.utilityPerRound, 2)}</dd>
                    <dt>HE / Flash / Smoke / Molotov</dt><dd>{t.utility.he} / {t.utility.flash} / {t.utility.smoke} / {t.utility.molotov}</dd>
                    <dt>Dano com utilitária</dt><dd>{num(t.utility.damage)} ({t.rounds ? num(t.utility.damage / t.rounds, 1) : 0} por round)</dd>
                    <dt>Inimigos cegados</dt><dd>{t.utility.enemiesFlashed} ({num(t.utility.blindTime, 0)} s no total)</dd>
                    <dt>Companheiros cegados</dt><dd className={t.utility.teammatesFlashed > t.utility.enemiesFlashed ? 'neg' : ''}>{t.utility.teammatesFlashed}</dd>
                    <dt>Assistências com flash</dt><dd>{t.flashAssists}</dd>
                  </dl>
                </Card>
                <Card title="Regiões do mapa" sub="onde você abate e morre" icon={<MapPin size={16} />} flush>
                  {p.places.length === 0 ? <p className="muted small" style={{ padding: 14 }}>A demo não trouxe nomes de regiões.</p> : (
                    <table className="table"><thead><tr><th>Região</th><th className="num">Abates</th><th className="num">Mortes</th></tr></thead>
                      <tbody>{p.places.map((pl) => <tr key={pl.place}><td>{pl.place}</td><td className="num pos">{pl.kills}</td><td className="num neg">{pl.deaths}</td></tr>)}</tbody></table>
                  )}
                </Card>
              </div>

              <Card title="Partidas" sub={`${p.matches.length} no filtro`} flush>
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>Data</th><th>Mapa</th><th>Tipo</th><th>Resultado</th><th className="num">K/D/A</th><th className="num">ADR</th><th className="num">HS%</th><th className="num">KAST</th><th className="num">Rating</th></tr></thead>
                    <tbody>{p.matches.map((m) => (
                      <tr key={m.id} className="clickable" onClick={() => navigate(`/partida/${m.id}`)}>
                        <td>{formatDay(m.playedAt)}</td><td><Link to={`/partida/${m.id}`}>{mapName(m.map)}</Link></td><td className="muted small">{TYPE_LABEL[m.type] ?? m.type}</td>
                        <td className={m.result === 'W' ? 'result-win' : m.result === 'L' ? 'result-loss' : 'result-tie'}>{m.result === 'W' ? 'Vitória' : m.result === 'L' ? 'Derrota' : 'Empate'}</td>
                        <td className="num">{m.kills}/{m.deaths}/{m.assists}</td><td className="num">{num(m.adr, 1)}</td><td className="num">{num(m.hsPct, 0)}%</td><td className="num">{num(m.kastPct, 0)}%</td>
                        <td className="num strong">{num(m.rating1, 2)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </>
      )}
      {p.isMe && <OwnerSettings p={p} reload={reload} />}
    </div>
  );
}
