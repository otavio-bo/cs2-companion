import { useState } from 'react';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { Async, Card, PageHeader, SearchInput } from '@/ui';
import { useAsync } from '@/hooks/useAsync';
import { formatDateTime, num } from '@/utils/format';
import { api } from '../api';

export function RankingPage() {
  const { state, reload } = useAsync(() => api.ranking(), []);
  const [q, setQ] = useState('');
  return (
    <div className="page">
      <PageHeader eyebrow="Valve Regional Standings" title="Ranking de times" desc="Ranking oficial publicado pela Valve no GitHub. O site confere se saiu uma edição nova a cada 6 horas." actions={<SearchInput value={q} onChange={setQ} placeholder="Buscar time ou jogador" />} />
      <Async state={state} reload={reload}>
        {(v) => {
          const s = q.trim().toLowerCase();
          const rows = v.rows.filter((r) => !s || r.team.toLowerCase().includes(s) || r.roster.some((p) => p.toLowerCase().includes(s)));
          return (
            <Card flush title={`Edição de ${v.asOf.split('-').reverse().join('/')}`} sub={`top ${v.rows.length}`}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th className="num">#</th><th /><th>Time</th><th>Elenco</th><th className="num">Pontos</th></tr></thead>
                  <tbody>{rows.map((r) => {
                    const prev = v.previous?.[r.team];
                    const d = prev === undefined ? null : prev - r.standing;
                    return (
                      <tr key={r.team}>
                        <td className="num strong">{r.standing}</td>
                        <td style={{ width: 54 }} className="small">
                          {!v.previous ? null : d === null ? <span className="chip">novo</span> : d > 0 ? <span className="pos row nowrap" style={{ gap: 2 }}><ArrowUp size={12} />{d}</span> : d < 0 ? <span className="neg row nowrap" style={{ gap: 2 }}><ArrowDown size={12} />{-d}</span> : <Minus size={12} className="muted" />}
                        </td>
                        <td className="strong">{r.team}</td>
                        <td className="muted small">{r.roster.join(', ')}</td>
                        <td className="num">{num(r.points)}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
              <div className="small muted" style={{ padding: '10px 14px', borderTop: '1px solid var(--border)' }}>
                Fonte: <a href={v.sourceUrl} target="_blank" rel="noreferrer">ValveSoftware/counter-strike_regional_standings</a> · verificado {formatDateTime(v.fetchedAt)}.
                A HLTV não é usada: ela não oferece API pública e os termos dela não permitem coleta automática.
              </div>
            </Card>
          );
        }}
      </Async>
    </div>
  );
}
