// Análise do histórico de demos: evolução, mapas e lados, dicas automáticas e comparação.
// Tudo calculado a partir das demos importadas; sem demos suficientes, a tela diz isso em vez de concluir.
import { useMemo, useState } from 'react';
import { Lightbulb, LineChart as LineIcon, Map as MapIcon, Users } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Alert, Async, Card, Empty, Tabs } from '@/ui';
import { formatDay, mapName, num } from '@/utils/format';
import { byMap, MIN_MATCHES, report, type Insight } from '@/demo/insights.ts';
import { forReport, ratingByMap, timeline, toMatches, type HistoryMatch } from '@/demo/history.ts';
import { DemoCompare } from './DemoCompare';

const tip = { contentStyle: { background: '#1b1e2b', border: '1px solid #252938', borderRadius: 8, fontSize: 12 } };
const axis = { tick: { fill: '#9295a5', fontSize: 11 }, axisLine: false, tickLine: false } as const;
type Tab = 'evolucao' | 'mapas' | 'dicas' | 'comparar';

function Evolution({ ms }: { ms: HistoryMatch[] }) {
  const data = timeline(ms).map((t) => ({ ...t, d: `${formatDay(t.playedAt)} · ${mapName(t.map)}` }));
  return (
    <div className="grid g2">
      <div className="stack tight">
        <span className="small muted">Rating CS2C por partida e média móvel das últimas 10</span>
        <div className="chart-box">
          <ResponsiveContainer>
            <LineChart data={data} margin={{ left: -18, right: 8, top: 6 }}>
              <CartesianGrid stroke="#1f2231" vertical={false} />
              <XAxis dataKey="d" {...axis} minTickGap={32} tickFormatter={(v: string) => v.split(' · ')[0] ?? v} />
              <YAxis {...axis} domain={[0, 'auto']} />
              <Tooltip {...tip} />
              <ReferenceLine y={1} stroke="#3a3f55" strokeDasharray="4 4" />
              <Line dataKey="rating" name="Rating CS2C" stroke="#ff5722" strokeWidth={1.5} dot={{ r: 2 }} />
              <Line dataKey="ratingAvg" name="Média (10)" stroke="#ffffff" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div className="stack tight">
        <span className="small muted">ADR, KAST e HS% por partida</span>
        <div className="chart-box">
          <ResponsiveContainer>
            <LineChart data={data} margin={{ left: -18, right: 8, top: 6 }}>
              <CartesianGrid stroke="#1f2231" vertical={false} />
              <XAxis dataKey="d" {...axis} minTickGap={32} tickFormatter={(v: string) => v.split(' · ')[0] ?? v} />
              <YAxis {...axis} />
              <Tooltip {...tip} />
              <Line dataKey="adr" name="ADR" stroke="#00e676" strokeWidth={1.5} dot={false} />
              <Line dataKey="kast" name="KAST %" stroke="#40c4ff" strokeWidth={1.5} dot={false} />
              <Line dataKey="hs" name="HS %" stroke="#ffd740" strokeWidth={1.5} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

function MapsSides({ ms }: { ms: HistoryMatch[] }) {
  const { rows } = forReport(ms);
  const maps = byMap(rows);
  const cs2c = ratingByMap(ms);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr>
          <th>Mapa</th><th className="num">Partidas</th><th className="num">Vitórias</th><th className="num">Rating CS2C</th><th className="num">ADR</th><th className="num">KAST</th>
          <th className="num" title="rounds vencidos no lado CT">CT rounds</th><th className="num">CT ADR</th><th className="num" title="rounds vencidos no lado TR">TR rounds</th><th className="num">TR ADR</th>
        </tr></thead>
        <tbody>{maps.map((m) => (
          <tr key={m.map}>
            <td className="strong">{mapName(m.map)}</td><td className="num">{m.matches}</td>
            <td className="num mono-num">{m.wins + m.losses ? `${num(m.winRate, 0)}%` : '—'}</td>
            <td className={`num mono-num strong ${(cs2c[m.map] ?? 0) >= 1 ? 'pos' : 'neg'}`}>{num(cs2c[m.map], 2)}</td>
            <td className="num mono-num">{num(m.adr, 1)}</td><td className="num mono-num">{num(m.kastPct, 0)}%</td>
            <td className="num mono-num">{m.ctRounds ? `${num(m.ctRoundWin, 0)}%` : '—'}</td><td className="num mono-num">{m.ctRounds ? num(m.ctAdr, 1) : '—'}</td>
            <td className="num mono-num">{m.tRounds ? `${num(m.tRoundWin, 0)}%` : '—'}</td><td className="num mono-num">{m.tRounds ? num(m.tAdr, 1) : '—'}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

const KIND: Record<Insight['kind'], { label: string; tone: string }> = {
  forte: { label: 'Ponto forte', tone: 'pos' }, fraco: { label: 'A melhorar', tone: 'neg' },
  tendencia: { label: 'Tendência', tone: '' }, consistencia: { label: 'Consistência', tone: '' }, aviso: { label: 'Aviso', tone: '' },
};

function Tips({ ms }: { ms: HistoryMatch[] }) {
  const { rows, lobby } = forReport(ms);
  const r = report(rows, lobby);
  if (!r.insights.length) return <p className="small muted">Nenhuma diferença relevante entre você e os outros jogadores das suas partidas neste filtro.</p>;
  return (
    <div className="stack">
      {r.insights.map((i, n) => (
        <div key={n} className="stack tight" style={{ borderLeft: '3px solid var(--border)', paddingLeft: 10 }}>
          <div className="row"><span className={`chip ${KIND[i.kind].tone}`}>{KIND[i.kind].label}</span><span className="strong">{i.title}</span></div>
          <span className="small muted">{i.detail}</span>
          {i.training && <span className="small">Treino: {i.training}</span>}
        </div>
      ))}
      <p className="small muted">As comparações usam só as suas demos e os outros jogadores dessas mesmas partidas. Com menos de {MIN_MATCHES} partidas o relatório não tira conclusões.</p>
    </div>
  );
}

export function DemoStats({ map, from, version }: { map: string | null; from: string | null; version: number }) {
  const [tab, setTab] = useState<Tab>('evolucao');
  const { state, reload } = useAsync(() => api.demoHistory(map, from), [map, from, version]);
  return (
    <Async state={state} reload={reload}>
      {(raw) => <Body raw={raw} tab={tab} setTab={setTab} />}
    </Async>
  );
}

function Body({ raw, tab, setTab }: { raw: Parameters<typeof toMatches>[0]; tab: Tab; setTab: (t: Tab) => void }) {
  // toMatches recalcula o rating de cada partida: só refaz quando os dados mudam.
  const ms = useMemo(() => toMatches(raw), [raw]);
  const content = useMemo(() => {
    if (tab === 'evolucao') return <Evolution ms={ms} />;
    if (tab === 'mapas') return <MapsSides ms={ms} />;
    if (tab === 'dicas') return <Tips ms={ms} />;
    return <DemoCompare ms={ms} />;
  }, [ms, tab]);
  if (!ms.length) {
    return <Card><Empty icon={<LineIcon size={22} />} title="Sem demos neste filtro">Importe demos em "Importar demos" para ver evolução, mapas e lados, dicas e comparações.</Empty></Card>;
  }
  return (
    <Card title="Desempenho nas demos" sub={`${ms.length} partida(s) analisada(s)`}>
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { id: 'evolucao', label: <span className="row nowrap"><LineIcon size={14} /> Evolução</span> },
        { id: 'mapas', label: <span className="row nowrap"><MapIcon size={14} /> Mapas e lados</span> },
        { id: 'dicas', label: <span className="row nowrap"><Lightbulb size={14} /> Dicas</span> },
        { id: 'comparar', label: <span className="row nowrap"><Users size={14} /> Comparar</span> },
      ]} />
      <div style={{ marginTop: 12 }}>{content}</div>
      {ms.length < 2 && tab === 'evolucao' && <Alert tone="info">Com uma partida só não há evolução para mostrar. Importe mais demos.</Alert>}
    </Card>
  );
}
