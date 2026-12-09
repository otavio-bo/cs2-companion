import type { ReactNode } from 'react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Copy, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import { Alert, Async, Button, Card, PageHeader, Tabs, useAction, useUi } from '@/ui';
import { useAsync } from '@/hooks/useAsync';
import { formatDateTime, mapName, num } from '@/utils/format';
import { api, MODE, TYPE_LABEL, type Match, type PlayerStats } from '../api';
import { useSession } from '../session';

type Tab = 'placar' | 'rounds' | 'abates' | 'utilitaria' | 'lados';

const REASONS: Record<string, string> = {
  ct_killed: 'TR eliminou os CTs', t_killed: 'CT eliminou os TRs', bomb_exploded: 'Bomba explodiu', bomb_defused: 'Bomba desarmada',
  time_ran_out: 'Tempo acabou', target_saved: 'Tempo acabou', ct_surrender: 'Rendição', t_surrender: 'Rendição',
};

export function PlayerName({ p, publicIds }: { p: { steamid: string; name: string }; publicIds: Set<string> }) {
  return publicIds.has(p.steamid) ? <Link to={`/jogador/${p.steamid}`}>{p.name}</Link> : <span>{p.name}</span>;
}

function TeamTable({ m, cols, rows }: { m: Match; cols: { h: string; title?: string; v: (p: PlayerStats) => ReactNode }[]; rows?: PlayerStats[] }) {
  const pub = new Set(m.publicProfiles);
  const players = rows ?? m.analysis.players;
  return (
    <div className="table-wrap">
      <table className="table scoreboard">
        <thead><tr><th>Jogador</th>{cols.map((c) => <th key={c.h} className="num" title={c.title}>{c.h}</th>)}</tr></thead>
        <tbody>
          {(['A', 'B'] as const).map((team) => (
            <TeamRows key={team} team={team} m={m} cols={cols} players={players.filter((p) => p.team === team)} pub={pub} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TeamRows({ team, m, cols, players, pub }: { team: 'A' | 'B'; m: Match; cols: { h: string; v: (p: PlayerStats) => ReactNode }[]; players: PlayerStats[]; pub: Set<string> }) {
  const score = team === 'A' ? m.score_a : m.score_b;
  const other = team === 'A' ? m.score_b : m.score_a;
  return (
    <>
      <tr className="team-head"><td colSpan={cols.length + 1}>
        <span className={score > other ? 'result-win' : score < other ? 'result-loss' : 'result-tie'}>{score}</span>
        <span className="muted"> · Time {team === 'A' ? '1' : '2'} (começou de {team === 'A' ? 'CT' : 'TR'})</span>
      </td></tr>
      {players.map((p) => (
        <tr key={p.steamid}>
          <td className="name ellipsis"><PlayerName p={p} publicIds={pub} /></td>
          {cols.map((c) => <td key={c.h} className="num">{c.v(p)}</td>)}
        </tr>
      ))}
    </>
  );
}

const clutchSummary = (p: PlayerStats) => {
  if (!p.clutches.length) return <span className="na">—</span>;
  const won = p.clutches.filter((c) => c.won);
  return <span title={p.clutches.map((c) => `1v${c.vs} round ${c.round}: ${c.won ? 'venceu' : 'perdeu'}`).join('\n')}>{won.length}/{p.clutches.length}</span>;
};

export function MatchPage() {
  const { id = '' } = useParams();
  const [sp] = useSearchParams();
  const { state, reload } = useAsync(() => api.match(id), [id]);
  const [tab, setTab] = useState<Tab>('placar');
  const { user, refresh } = useSession();
  const { confirm, toast } = useUi();
  const { run } = useAction();
  const navigate = useNavigate();

  return (
    <Async state={state} reload={reload}>
      {(m) => {
        const a = m.analysis;
        const ratingCell = (p: PlayerStats) => <span className={p.rating1 >= 1.1 ? 'pos strong' : p.rating1 < 0.85 ? 'neg' : ''}>{p.rating1.toFixed(2)}</span>;
        return (
          <div className="page">
            {sp.get('ja') && <Alert tone="info" title="Esta demo já tinha sido enviada">Mostrando a análise existente.</Alert>}
            <PageHeader
              eyebrow={`${TYPE_LABEL[m.match_type] ?? m.match_type} · ${formatDateTime(m.played_at)}${m.played_at_source === 'envio' ? ' (data do envio)' : ''}`}
              title={`${mapName(m.map)} · ${m.score_a} : ${m.score_b}`}
              desc={`${m.rounds} rounds · ${a.players.length} jogadores`}
              actions={<>
                {MODE === 'server' && <Button icon={<Copy size={14} />} onClick={() => navigator.clipboard.writeText(location.href).then(() => toast('success', 'Link copiado'))}>Copiar link</Button>}
                {(MODE === 'local' || (user && m.uploaded_by === user.steamid)) && (
                  <Button variant="danger" icon={<Trash2 size={14} />} onClick={async () => {
                    if (!(await confirm({ title: 'Apagar partida?', body: MODE === 'local' ? 'As estatísticas desta partida saem deste navegador. Não dá para desfazer.' : 'As estatísticas desta partida saem do site e dos perfis dos jogadores. Não dá para desfazer.', confirmLabel: 'Apagar', danger: true }))) return;
                    const ok = await run('del', () => api.deleteMatch(m.id), 'Partida apagada');
                    if (ok) navigate('/');
                  }}>Apagar</Button>
                )}
              </>}
            />
            {a.warnings.map((w) => <Alert key={w} tone="warning">{w}</Alert>)}
            {MODE === 'local' && api.setMe && !a.players.some((p) => p.steamid === user?.steamid) && (
              <Card title="Qual destes é você?" icon={<UserCheck size={16} />} sub="usado para montar o seu desempenho ao longo das partidas">
                <div className="row">
                  {a.players.map((p) => (
                    <Button key={p.steamid} size="sm" onClick={() => { api.setMe!(p.steamid); refresh(); toast('success', `Pronto: você é ${p.name}`); }}>{p.name}</Button>
                  ))}
                </div>
              </Card>
            )}

            <Card title="Rounds" sub="verde = Time 1 venceu · vermelho = Time 2 venceu">
              <div className="round-strip">
                {a.rounds.map((r) => (
                  <div key={r.n} className={`round-cell ${r.winnerTeam === 'A' ? 'a' : r.winnerTeam === 'B' ? 'b' : 'x'}`} title={`Round ${r.n}: ${r.winner === 'CT' ? 'CT' : 'TR'} venceu — ${REASONS[r.reason] ?? r.reason}`}>{r.n}</div>
                ))}
              </div>
            </Card>

            <Card flush>
              <div style={{ padding: '4px 12px 0' }}>
                <Tabs<Tab> value={tab} onChange={setTab} tabs={[
                  { id: 'placar', label: 'Placar' }, { id: 'abates', label: 'Aberturas, trocas e clutches' },
                  { id: 'utilitaria', label: 'Utilitária' }, { id: 'lados', label: 'CT × TR' }, { id: 'rounds', label: 'Multikills' },
                ]} />
              </div>
              {tab === 'placar' && <TeamTable m={m} cols={[
                { h: 'K', title: 'Abates', v: (p) => p.kills }, { h: 'D', title: 'Mortes', v: (p) => p.deaths }, { h: 'A', title: 'Assistências', v: (p) => p.assists },
                { h: '+/-', v: (p) => <span className={p.kills - p.deaths > 0 ? 'pos' : p.kills - p.deaths < 0 ? 'neg' : ''}>{p.kills - p.deaths > 0 ? '+' : ''}{p.kills - p.deaths}</span> },
                { h: 'K/D', v: (p) => p.kd.toFixed(2) }, { h: 'ADR', title: 'Dano médio por round', v: (p) => num(p.adr, 1) },
                { h: 'HS%', v: (p) => `${num(p.hsPct, 0)}%` }, { h: 'KAST', title: 'Rounds com abate, assistência, sobrevivência ou troca', v: (p) => `${num(p.kastPct, 0)}%` },
                { h: 'Rating 1.0', title: 'HLTV Rating 1.0 (fórmula pública)', v: ratingCell },
              ]} />}
              {tab === 'abates' && <TeamTable m={m} cols={[
                { h: 'First kills', title: 'Abateu o primeiro do round', v: (p) => p.firstKills }, { h: 'First deaths', title: 'Foi o primeiro a morrer no round', v: (p) => p.firstDeaths },
                { h: 'Trocou', title: 'Abates que vingaram um companheiro em até 5 s', v: (p) => p.tradeKills }, { h: 'Foi trocado', title: 'Mortes vingadas por um companheiro em até 5 s', v: (p) => p.tradedDeaths },
                { h: 'Clutches', title: 'Vencidos / tentados (passe o mouse para ver cada um)', v: clutchSummary },
                { h: 'Assist. flash', v: (p) => p.flashAssists }, { h: 'KPR', title: 'Abates por round', v: (p) => p.kpr.toFixed(2) }, { h: 'DPR', title: 'Mortes por round', v: (p) => p.dpr.toFixed(2) },
              ]} />}
              {tab === 'utilitaria' && <TeamTable m={m} cols={[
                { h: 'HE', v: (p) => p.utility.he }, { h: 'Flash', v: (p) => p.utility.flash }, { h: 'Smoke', v: (p) => p.utility.smoke }, { h: 'Molotov', v: (p) => p.utility.molotov },
                { h: 'Dano util.', title: 'Dano com HE e molotov', v: (p) => p.utility.damage }, { h: 'Inimigos cegados', v: (p) => p.utility.enemiesFlashed },
                { h: 'Tempo de cegueira', title: 'Soma dos segundos de cegueira em inimigos', v: (p) => `${num(p.utility.blindTime, 1)} s` },
                { h: 'Time cegado', title: 'Companheiros cegados pelas suas flashes', v: (p) => <span className={p.utility.teammatesFlashed > p.utility.enemiesFlashed ? 'neg' : ''}>{p.utility.teammatesFlashed}</span> },
              ]} />}
              {tab === 'lados' && <TeamTable m={m} cols={[
                { h: 'CT K-D', v: (p) => `${p.sides.CT.kills}-${p.sides.CT.deaths}` }, { h: 'CT ADR', v: (p) => (p.sides.CT.rounds ? num(p.sides.CT.damage / p.sides.CT.rounds, 1) : '—') },
                { h: 'CT rounds', v: (p) => `${p.sides.CT.roundsWon}/${p.sides.CT.rounds}` },
                { h: 'TR K-D', v: (p) => `${p.sides.T.kills}-${p.sides.T.deaths}` }, { h: 'TR ADR', v: (p) => (p.sides.T.rounds ? num(p.sides.T.damage / p.sides.T.rounds, 1) : '—') },
                { h: 'TR rounds', v: (p) => `${p.sides.T.roundsWon}/${p.sides.T.rounds}` },
              ]} />}
              {tab === 'rounds' && <TeamTable m={m} cols={[
                { h: '1K', v: (p) => p.multikills.k1 }, { h: '2K', v: (p) => p.multikills.k2 }, { h: '3K', v: (p) => p.multikills.k3 },
                { h: '4K', v: (p) => p.multikills.k4 }, { h: 'ACE', v: (p) => <span className={p.multikills.k5 ? 'pos strong' : ''}>{p.multikills.k5}</span> },
                { h: 'Dano causado', v: (p) => num(p.damage) }, { h: 'Dano recebido', v: (p) => num(p.damageTaken) },
              ]} />}
            </Card>

            <div className="row nowrap small muted" style={{ gap: 8, alignItems: 'flex-start' }}>
              <ShieldCheck size={14} style={{ color: 'var(--positive)', flex: 'none', marginTop: 3 }} />
              <span>
                Fonte: demo oficial da partida ({m.server || 'servidor não informado'}). Análise: {m.parser}. Confiabilidade alta: cada número vem de um evento gravado na demo.
                Rating 1.0 usa a fórmula pública da HLTV. {MODE === 'local' ? 'Clique em um nome para ver o histórico desse jogador nas demos deste navegador.' : 'Nomes com link têm perfil público no site.'}
              </span>
            </div>
          </div>
        );
      }}
    </Async>
  );
}
