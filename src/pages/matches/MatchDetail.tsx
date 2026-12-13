// Detalhe de uma partida importada de demo: placar dos 10 jogadores e rounds.
import { Swords } from 'lucide-react';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Alert, Async, Drawer, Empty, ReliabilityBadge, Stat } from '@/ui';
import { formatDateTime, mapName, num } from '@/utils/format';
import type { PlayerStats } from '@/demo/analyze.ts';
import { rateMatch, type PlayerRating } from '@/demo/rating';
import { MatchExtras } from './MatchExtras';

const TYPE = { valve: 'Valve (Premier/Competitivo)', faceit: 'FACEIT', outro: 'Outro servidor' } as const;

function Team({ title, players, me, ratings }: { title: string; players: PlayerStats[]; me: string; ratings: Map<string, PlayerRating> }) {
  const sorted = [...players].sort((a, b) => b.rating1 - a.rating1);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>{title}</th><th className="num">K</th><th className="num">D</th><th className="num">A</th><th className="num">ADR</th><th className="num">HS%</th><th className="num">KAST</th><th className="num">Rating 1.0</th><th className="num" title="Rating CS2C: 1.00 = média dos jogadores desta partida">Rating CS2C</th></tr></thead>
        <tbody>{sorted.map((p) => (
          <tr key={p.steamid} style={p.steamid === me ? { background: 'rgb(255 87 34 / 0.10)' } : undefined}>
            <td className="strong">{p.name}{p.steamid === me && <span className="muted small"> (você)</span>}</td>
            <td className="num mono-num">{p.kills}</td><td className="num mono-num">{p.deaths}</td><td className="num mono-num">{p.assists}</td>
            <td className="num mono-num">{num(p.adr, 1)}</td><td className="num mono-num">{num(p.hsPct, 0)}%</td>
            <td className="num mono-num">{num(p.kastPct, 0)}%</td><td className="num mono-num">{num(p.rating1, 2)}</td>
            <td className="num mono-num strong">{num(ratings.get(p.steamid)?.rating ?? 0, 2)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function MatchDetailDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const { state, reload } = useAsync(() => api.matchDetail(id), [id]);
  return (
    <Drawer title="Partida" onClose={onClose}>
      <Async state={state} reload={reload}>
        {(m) => {
          if (!m.raw) return <Empty icon={<Swords size={22} />} title="Sem detalhes">Só partidas importadas de demo têm o placar completo.</Empty>;
          const { analysis: a, me } = m.raw;
          const my = a.players.find((p) => p.steamid === me);
          const myTeam = my?.team ?? 'A';
          const other = myTeam === 'A' ? 'B' : 'A';
          const clutches = my?.clutches ?? [];
          const ratings = rateMatch(a.players);
          const mine = ratings.get(me);
          return (
            <div className="stack">
              <div className="stack tight">
                <div className="row"><span className="strong" style={{ fontSize: 20 }}>{mapName(m.mapName)} · {a.score[myTeam]} : {a.score[other]}</span>
                  <span className={`result-${m.result ?? 'tie'} strong`} style={{ marginLeft: 'auto' }}>{m.result === 'win' ? 'Vitória' : m.result === 'loss' ? 'Derrota' : 'Empate'}</span></div>
                <div className="row small muted">{formatDateTime(m.playedAt)} · {TYPE[a.matchType]} · {a.rounds.length} rounds <ReliabilityBadge value={m.effectiveReliability} /></div>
              </div>
              {my && (
                <div className="grid g4">
                  <Stat sm label="Rating 1.0" value={num(my.rating1, 2)} />
                  <Stat sm label="ADR" value={num(my.adr, 1)} />
                  <Stat sm label="KAST" value={num(my.kastPct, 0)} suffix="%" />
                  <Stat sm label="Aberturas" value={`${my.firstKills}–${my.firstDeaths}`} hint="primeiro abate × primeira morte" />
                  <Stat sm label="Trocas" value={my.tradeKills} hint={`${my.tradedDeaths} mortes suas trocadas`} />
                  <Stat sm label="Clutches" value={`${clutches.filter((c) => c.won).length}/${clutches.length}`} hint="vencidos / disputados" />
                  <Stat sm label="Utilitária" value={my.utility.damage} hint={`dano · ${my.utility.enemiesFlashed} inimigos cegos`} />
                  <Stat sm label="Multikills" value={my.multikills.k3 + my.multikills.k4 + my.multikills.k5} hint="rounds com 3+ abates" />
                </div>
              )}
              {mine && (
                <div className="stack tight">
                  <div className="row"><span className="strong">Rating CS2C</span><span className={`strong mono-num ${mine.rating >= 1 ? 'pos' : 'neg'}`} style={{ fontSize: 20 }}>{num(mine.rating, 2)}</span>
                    <span className="small muted">1.00 = média dos 10 jogadores desta partida</span></div>
                  <div className="grid g3">
                    {mine.components.map((c) => <Stat sm key={c.key} label={c.label} value={num(c.value, 2)} hint={c.hint} />)}
                  </div>
                </div>
              )}
              <Team title="Seu time" players={a.players.filter((p) => p.team === myTeam)} me={me} ratings={ratings} />
              <Team title="Adversários" players={a.players.filter((p) => p.team === other)} me={me} ratings={ratings} />
              <div className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
                {a.rounds.map((r) => (
                  <span key={r.n} title={`Round ${r.n}: ${r.reason}`} className="small mono-num"
                    style={{ width: 22, textAlign: 'center', borderRadius: 4, padding: '2px 0', background: r.winnerTeam === myTeam ? 'rgb(0 230 118 / 0.18)' : 'rgb(255 82 82 / 0.18)' }}>{r.n}</span>
                ))}
              </div>
              <MatchExtras a={a} me={me} myTeam={myTeam} file={m.raw.file} onReanalyzed={reload} />
              {a.warnings.length > 0 && <Alert tone="warning">{a.warnings.join(' ')}</Alert>}
              <p className="small muted">Fonte: demo oficial da partida ({a.server}), lida pelo demoparser2. Rating 1.0 usa a fórmula pública da HLTV. O Rating CS2C é uma fórmula própria no estilo do Rating 3.0 (abates, dano, sobrevivência, KAST, multikills e impacto), comparando cada jogador com a média da partida; não é o rating oficial da HLTV. Nenhum número é estimado.</p>
            </div>
          );
        }}
      </Async>
    </Drawer>
  );
}
