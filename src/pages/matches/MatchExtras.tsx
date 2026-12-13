// Detalhes extras de uma partida de demo: áreas, armas, utilitária e linha do tempo de cada round.
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '@/services/api';
import { Alert, Button, Tabs, useUi } from '@/ui';
import { num } from '@/utils/format';
import { aggregatePlaces } from '@/demo/insights.ts';
import { importDemoFile } from '@/demo/importer';
import type { MatchAnalysis, PlayerStats } from '@/demo/analyze.ts';

type Tab = 'rounds' | 'areas' | 'armas' | 'utilitaria';

/** Abates e headshots por arma. Com o feed de abates dá o HS% por arma; sem ele, só a contagem. */
export function weaponStats(a: MatchAnalysis, me: PlayerStats) {
  const feed = a.rounds.flatMap((r) => r.feed ?? []);
  const hasFeed = a.rounds.some((r) => r.feed);
  const rows = Object.entries(me.weapons).map(([weapon, kills]) => {
    const mine = feed.filter((k) => k.attacker === me.steamid && k.weapon === weapon);
    return { weapon, kills, hs: hasFeed ? mine.filter((k) => k.headshot).length : null };
  });
  return rows.sort((x, y) => y.kills - x.kills);
}

function Rounds({ a, me, myTeam }: { a: MatchAnalysis; me: string; myTeam: 'A' | 'B' }) {
  const [open, setOpen] = useState<number | null>(null);
  const name = new Map(a.players.map((p) => [p.steamid, p.name]));
  const team = new Map(a.players.map((p) => [p.steamid, p.team]));
  const who = (sid: string | null) => {
    if (!sid) return <span className="muted">mundo</span>;
    const n = name.get(sid) ?? sid;
    return <span className={sid === me ? 'strong' : team.get(sid) === myTeam ? '' : 'muted'}>{n}{sid === me ? ' (você)' : ''}</span>;
  };
  return (
    <div className="stack tight">
      {a.rounds.map((r) => {
        const feed = r.feed ?? [];
        const mineK = feed.filter((k) => k.attacker === me).length;
        const died = feed.some((k) => k.victim === me);
        return (
          <div key={r.n}>
            <button className="row" style={{ width: '100%', background: 'none', border: 0, padding: '4px 0', cursor: 'pointer', color: 'inherit' }} onClick={() => setOpen(open === r.n ? null : r.n)}>
              <span className="mono-num small" style={{ width: 28, textAlign: 'center', borderRadius: 4, background: r.winnerTeam === myTeam ? 'rgb(0 230 118 / 0.18)' : 'rgb(255 82 82 / 0.18)' }}>{r.n}</span>
              <span className="small">{r.winnerTeam === myTeam ? 'Vitória' : 'Derrota'} · {r.reason}</span>
              <span className="small muted" style={{ marginLeft: 'auto' }}>{mineK ? `${mineK} abate(s)` : ''}{died ? `${mineK ? ' · ' : ''}morreu` : ''}</span>
            </button>
            {open === r.n && (
              <div className="stack tight small" style={{ paddingLeft: 36, paddingBottom: 6 }}>
                {feed.length === 0 ? <span className="muted">Sem abates registrados neste round.</span> : feed.map((k, i) => (
                  <div key={i} className="row nowrap">
                    <span className="mono-num muted" style={{ width: 44 }}>{num(k.t, 0)}s</span>
                    {who(k.attacker)} <span className="muted">→</span> {who(k.victim)}
                    <span className="muted">{k.weapon}{k.headshot ? ' · HS' : ''}{k.trade ? ' · troca' : ''}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Areas({ me }: { me: PlayerStats }) {
  const places = aggregatePlaces([me]);
  if (!places.length) return <p className="small muted">A demo não informa as áreas do mapa desta partida.</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Área (nome do próprio jogo)</th><th className="num">Seus abates</th><th className="num">Suas mortes</th></tr></thead>
        <tbody>{places.map((p) => (
          <tr key={p.place}><td>{p.place}</td><td className="num mono-num pos">{p.kills || '—'}</td><td className="num mono-num neg">{p.deaths || '—'}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function Weapons({ a, me }: { a: MatchAnalysis; me: PlayerStats }) {
  const rows = weaponStats(a, me);
  if (!rows.length) return <p className="small muted">Nenhum abate nesta partida.</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Arma</th><th className="num">Abates</th><th className="num">% dos seus abates</th><th className="num">HS%</th></tr></thead>
        <tbody>{rows.map((w) => (
          <tr key={w.weapon}><td className="strong">{w.weapon}</td><td className="num mono-num">{w.kills}</td><td className="num mono-num">{num((w.kills / (me.kills || 1)) * 100, 0)}%</td>
            <td className="num mono-num">{w.hs == null ? '—' : `${num((w.hs / w.kills) * 100, 0)}%`}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function Utility({ me }: { me: PlayerStats }) {
  const u = me.utility;
  const rows: [string, string][] = [
    ['Granadas lançadas', `${u.he} HE · ${u.flash} flash · ${u.smoke} smoke · ${u.molotov} molotov`],
    ['Dano com HE e molotov', `${u.damage} (${num(me.rounds ? u.damage / me.rounds : 0, 1)} por round)`],
    ['Inimigos cegados', `${u.enemiesFlashed} (${num(u.blindTime, 1)} s de cegueira somada)`],
    ['Companheiros cegados', String(u.teammatesFlashed)],
    ['Assistências de flash', String(me.flashAssists)],
  ];
  return (
    <div className="stack tight">
      {rows.map(([k, v]) => <div key={k} className="row"><span className="muted small" style={{ width: 200 }}>{k}</span><span className="mono-num">{v}</span></div>)}
      {u.teammatesFlashed > u.enemiesFlashed && u.flash >= 3 && <Alert tone="warning">Suas flashes cegaram mais companheiros que inimigos nesta partida.</Alert>}
    </div>
  );
}

/** Reanalisa a demo original (se ainda estiver na pasta de replays) para gerar dados que imports antigos não têm. */
function Reanalyze({ file, me, onDone }: { file: { name: string; size: number }; me: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const { toast } = useUi();
  const go = async () => {
    setBusy(true);
    try {
      const { files } = await api.demoList();
      const f = files.find((x) => x.name === file.name && x.size === file.size);
      if (!f) { toast('warning', 'Demo não encontrada', `${file.name} não está mais na pasta de replays do CS2.`); return; }
      await importDemoFile(f.path, async () => ({ me, remember: false }));
      toast('success', 'Partida reanalisada');
      onDone();
    } catch (e) {
      toast('error', 'Falha ao reanalisar', e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  return (
    <Alert tone="info" title="Linha do tempo indisponível">
      <p className="small">Esta partida foi importada antes do app guardar os abates de cada round. Reanalise a demo para ver a linha do tempo e o HS% por arma.</p>
      <Button size="sm" icon={<RefreshCw size={14} />} loading={busy} onClick={go}>Reanalisar demo</Button>
    </Alert>
  );
}

export function MatchExtras({ a, me, myTeam, file, onReanalyzed }: { a: MatchAnalysis; me: string; myTeam: 'A' | 'B'; file: { name: string; size: number }; onReanalyzed: () => void }) {
  const [tab, setTab] = useState<Tab>('rounds');
  const my = a.players.find((p) => p.steamid === me);
  const hasFeed = a.rounds.some((r) => r.feed);
  if (!my) return null;
  return (
    <div className="stack tight">
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'rounds', label: 'Rounds' }, { id: 'areas', label: 'Áreas' }, { id: 'armas', label: 'Armas' }, { id: 'utilitaria', label: 'Utilitária' }]} />
      <div style={{ marginTop: 8 }}>
        {tab === 'rounds' && (hasFeed ? <Rounds a={a} me={me} myTeam={myTeam} /> : <Reanalyze file={file} me={me} onDone={onReanalyzed} />)}
        {tab === 'areas' && <Areas me={my} />}
        {tab === 'armas' && <Weapons a={a} me={my} />}
        {tab === 'utilitaria' && <Utility me={my} />}
      </div>
    </div>
  );
}
