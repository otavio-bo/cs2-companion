// Comparação: duas partidas lado a lado (ou uma partida contra a média das últimas 20) e jogadores recorrentes.
import { useState } from 'react';
import { formatDay, mapName, num } from '@/utils/format';
import { recurringPlayers, summarize, type HistoryMatch, type Summary } from '@/demo/history.ts';

const AVG = 'avg20';

/** Métricas comparadas; `better` diz se maior é melhor (para colorir a diferença). */
const ROWS: { label: string; get: (s: Summary) => number; digits: number; suffix?: string; better: 1 | -1 }[] = [
  { label: 'Rating CS2C', get: (s) => s.rating, digits: 2, better: 1 },
  { label: 'Rating 1.0', get: (s) => s.t.rating1, digits: 2, better: 1 },
  { label: 'ADR', get: (s) => s.t.adr, digits: 1, better: 1 },
  { label: 'KAST', get: (s) => s.t.kastPct, digits: 0, suffix: '%', better: 1 },
  { label: 'HS%', get: (s) => s.t.hsPct, digits: 0, suffix: '%', better: 1 },
  { label: 'Abates por round', get: (s) => s.t.kpr, digits: 2, better: 1 },
  { label: 'Mortes por round', get: (s) => s.t.dpr, digits: 2, better: -1 },
  { label: 'Aberturas vencidas', get: (s) => s.t.openingSuccess, digits: 0, suffix: '%', better: 1 },
  { label: 'Dano de utilitária por round', get: (s) => (s.t.rounds ? s.t.utility.damage / s.t.rounds : 0), digits: 1, better: 1 },
];

const label = (m: HistoryMatch) => `${formatDay(m.playedAt)} · ${mapName(m.map)} · ${m.me.kills}/${m.me.deaths}`;

export function DemoCompare({ ms }: { ms: HistoryMatch[] }) {
  const latest = ms[ms.length - 1];
  const [a, setA] = useState<string>(latest ? String(latest.id) : '');
  const [b, setB] = useState<string>(AVG);
  const pick = (id: string): Summary | null => {
    if (id === AVG) {
      const base = ms.filter((m) => String(m.id) !== a).slice(-20);
      return base.length ? summarize(`Média de ${base.length} partida(s)`, base) : null;
    }
    const m = ms.find((x) => String(x.id) === id);
    return m ? summarize(label(m), [m]) : null;
  };
  const left = pick(a), right = pick(b);
  const mates = recurringPlayers(ms);
  const select = (v: string, set: (v: string) => void, withAvg: boolean) => (
    <select className="select" value={v} onChange={(e) => set(e.target.value)}>
      {withAvg && <option value={AVG}>Média das últimas 20 (sem a partida A)</option>}
      {[...ms].reverse().map((m) => <option key={m.id} value={String(m.id)}>{label(m)}</option>)}
    </select>
  );

  return (
    <div className="stack">
      <div className="grid g2">{select(a, setA, false)}{select(b, setB, true)}</div>
      {left && right ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th /><th className="num">A</th><th className="num">B</th><th className="num">A − B</th></tr></thead>
            <tbody>{ROWS.map((r) => {
              const x = r.get(left), y = r.get(right), d = x - y;
              const good = Math.abs(d) < 10 ** -r.digits ? '' : d * r.better > 0 ? 'pos' : 'neg';
              return (
                <tr key={r.label}><td>{r.label}</td><td className="num mono-num">{num(x, r.digits)}{r.suffix}</td><td className="num mono-num">{num(y, r.digits)}{r.suffix}</td>
                  <td className={`num mono-num ${good}`}>{d > 0 ? '+' : ''}{num(d, r.digits)}</td></tr>
              );
            })}</tbody>
          </table>
        </div>
      ) : <p className="small muted">Importe pelo menos duas demos para comparar.</p>}

      <div className="stack tight">
        <span className="strong">Jogadores que aparecem em mais de uma partida sua</span>
        {mates.length === 0 ? <p className="small muted">Nenhum jogador se repete nas suas demos deste filtro.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Jogador</th><th className="num">Partidas juntos</th><th className="num">No seu time</th><th className="num">Vitórias no seu time</th><th className="num">Rating CS2C dele</th><th className="num" title="seu Rating CS2C médio quando ele joga no seu time">Seu rating com ele</th></tr></thead>
              <tbody>{mates.slice(0, 20).map((p) => (
                <tr key={p.steamid}>
                  <td className="strong">{p.name}</td><td className="num">{p.together}</td><td className="num">{p.sameTeam}</td>
                  <td className="num mono-num">{p.decidedSameTeam ? `${p.winsSameTeam}/${p.decidedSameTeam}` : '—'}</td>
                  <td className="num mono-num">{num(p.theirRating, 2)}</td><td className="num mono-num">{p.myRatingWith != null ? num(p.myRatingWith, 2) : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
