import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus, RefreshCw, Trophy } from 'lucide-react';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Alert, Async, Button, Card, Empty, ExtLink, PageHeader, SearchInput, useAction } from '@/ui';
import { formatDateTime, timeAgo } from '@/utils/format';

export default function Ranking() {
  const { dataVersion } = useApp();
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState('');
  const { busy, run } = useAction();
  const ranking = useAsync(() => api.rankings(100), [dataVersion, tick]);
  const source = useAsync(async () => (await api.listDataSources()).find((s) => s.id === 'valve_vrs') ?? null, [dataVersion, tick]);

  const checkNow = async () => {
    const r = await run('sync', () => api.syncNow('valve_vrs'));
    if (r) setTick((t) => t + 1);
  };
  const src = source.state.status === 'ok' ? source.state.data : null;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Cenário"
        title="Ranking de times"
        desc="Ranking oficial de equipes publicado pela Valve (Valve Regional Standings). O app confere se saiu edição nova toda vez que abre e uma vez por dia."
        actions={<Button icon={<RefreshCw size={15} />} loading={busy === 'sync'} onClick={checkNow}>Verificar agora</Button>}
      />
      {src && (
        <p className="small muted" style={{ marginTop: -8 }}>
          Última verificação: {src.lastSuccessAt ? `${timeAgo(src.lastSuccessAt)} (${formatDateTime(src.lastSuccessAt)})` : 'ainda não feita'}
          {src.lastError ? ` · último erro: ${src.lastError}` : ''}
        </p>
      )}
      <Async state={ranking.state} reload={ranking.reload}>
        {(r) => r.items.length === 0 ? (
          <Card>
            <Empty icon={<Trophy size={20} />} title="Ranking ainda não baixado" action={<Button variant="primary" loading={busy === 'sync'} onClick={checkNow}>Baixar ranking</Button>}>
              O ranking vem do repositório oficial da Valve no GitHub. É preciso internet na primeira vez.
            </Empty>
          </Card>
        ) : (
          <Card
            flush
            title="Valve Regional Standings (global)"
            sub={`Edição de ${r.asOf} · ${r.items.length} equipes`}
            right={<div className="row">{r.items[0]?.sourceUrl && <ExtLink href={r.items[0].sourceUrl}>arquivo original</ExtLink>}</div>}
          >
            <div style={{ padding: '10px 14px 0', maxWidth: 360 }}><SearchInput value={q} onChange={setQ} placeholder="Buscar equipe ou jogador…" /></div>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="table">
                <thead><tr><th className="num">#</th><th title="Variação desde a edição anterior" /><th>Equipe</th><th>Elenco</th><th className="num">Pontos</th></tr></thead>
                <tbody>
                  {r.items
                    .filter((t) => !q || `${t.name} ${t.roster ?? ''}`.toLowerCase().includes(q.toLowerCase()))
                    .map((t) => {
                      const d = t.previousStanding ? t.previousStanding - t.standing : 0;
                      return (
                        <tr key={t.teamId}>
                          <td className="num strong mono-num">{t.standing}</td>
                          <td style={{ width: 48 }}>
                            {t.previousStanding == null ? <span className="tiny muted">novo</span>
                              : d > 0 ? <span className="pos row nowrap tiny"><ArrowUpRight size={13} />{d}</span>
                              : d < 0 ? <span className="neg row nowrap tiny"><ArrowDownRight size={13} />{-d}</span>
                              : <Minus size={13} className="muted" />}
                          </td>
                          <td className="strong">{t.name}</td>
                          <td className="muted small">{t.roster ?? '—'}</td>
                          <td className="num mono-num">{t.points}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </Async>
      <Alert tone="info">
        A HLTV não oferece API pública e bloqueia acesso automatizado, então o app não usa o ranking dela. Quando a Valve publica uma edição nova,
        você recebe uma notificação.
      </Alert>
    </div>
  );
}
