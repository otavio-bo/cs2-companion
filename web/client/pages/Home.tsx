import { Link } from 'react-router-dom';
import { Activity, Crosshair, FileVideo, LineChart, Map as MapIcon, ShieldCheck, Target, Upload } from 'lucide-react';
import { Card } from '@/ui';
import { useAsync } from '@/hooks/useAsync';
import { formatDay, mapName, num } from '@/utils/format';
import { api, MODE, TYPE_LABEL } from '../api';
import { SteamButton, useSession } from '../session';

const FEATURES = [
  { icon: <Target size={18} />, title: 'Estatísticas avançadas', text: 'ADR, KAST, HS%, K/D, first kills, trocas, clutches 1v1 a 1v5, multikills e Rating 1.0.' },
  { icon: <Crosshair size={18} />, title: 'Utilitária', text: 'Granadas usadas, dano com HE e molotov, inimigos e companheiros cegados.' },
  { icon: <MapIcon size={18} />, title: 'Por mapa e por lado', text: 'Vitórias por mapa, rounds vencidos de CT e de TR, regiões onde você mais mata e morre.' },
  { icon: <LineChart size={18} />, title: 'Evolução e relatório', text: 'Gráficos partida a partida, comparação de períodos e o que treinar, com os números que justificam.' },
];

export function Home() {
  const { user } = useSession();
  const stats = useAsync(() => api.stats(), []);
  const recent = useAsync(() => api.recent(), []);
  return (
    <div className="page">
      <section className="landing-hero">
        <div>
          <div className="eyebrow" style={{ color: 'var(--primary)', fontWeight: 700, letterSpacing: '0.16em', fontSize: 11, textTransform: 'uppercase' }}>Grátis · open source · sem anúncios</div>
          <h1 style={{ marginTop: 10 }}>Entenda <em>por que</em> você ganhou ou perdeu cada partida de CS2.</h1>
          <p className="lead">{MODE === 'local'
            ? 'Abra a demo (.dem) da partida e veja as suas estatísticas avançadas, as dos outros 9 jogadores e um relatório do que treinar. A análise roda no seu navegador: a demo não sai do seu computador e não precisa de conta.'
            : 'Envie a demo (.dem) da partida e veja as suas estatísticas avançadas, as dos outros 9 jogadores e um relatório do que treinar. Tudo calculado a partir dos eventos gravados na demo: nada é estimado.'}</p>
          <div className="row" style={{ marginTop: 22, gap: 10 }}>
            <Link to="/enviar" className="btn primary" style={{ height: 40, padding: '0 18px' }}><Upload size={16} />{MODE === 'local' ? 'Analisar uma demo' : 'Enviar uma demo'}</Link>
            {user ? <Link to={`/jogador/${user.steamid}`} className="btn" style={{ height: 40 }}>{MODE === 'local' ? 'Meu desempenho' : 'Meu perfil'}</Link> : MODE === 'local' ? null : <SteamButton />}
          </div>
          {stats.state.status === 'ok' && stats.state.data.matches > 0 && (
            <p className="small muted" style={{ marginTop: 14 }}>{num(stats.state.data.matches)} partidas analisadas{MODE === 'local' ? ' neste navegador' : ` · ${num(stats.state.data.users)} jogadores cadastrados`}</p>
          )}
        </div>
        <Card title="Como funciona" icon={<FileVideo size={16} />} className="accent">
          <ol className="stack" style={{ margin: 0, paddingLeft: 18 }}>
            <li><strong>Baixe a demo.</strong> <span className="muted">No CS2: Assistir → Suas partidas → baixar. O arquivo fica em <code>csgo/replays</code>. FACEIT: botão “Assistir demo” na sala da partida.</span></li>
            {MODE === 'local' ? (
              <li><strong>Abra o arquivo .dem aqui.</strong> <span className="muted">A análise leva alguns segundos e acontece no seu navegador. Só as estatísticas ficam salvas, neste navegador.</span></li>
            ) : (<>
              <li><strong>Entre com a Steam</strong> <span className="muted">(login oficial: o site nunca vê a sua senha).</span></li>
              <li><strong>Envie o arquivo .dem.</strong> <span className="muted">A análise leva alguns segundos; a demo é apagada depois, só as estatísticas ficam.</span></li>
            </>)}
          </ol>
        </Card>
      </section>

      <div className="grid g4">
        {FEATURES.map((f) => (
          <div key={f.title} className="card feature"><span className="icon">{f.icon}</span><div><div className="strong">{f.title}</div><p className="small muted" style={{ marginTop: 4 }}>{f.text}</p></div></div>
        ))}
      </div>

      <div className="grid g2">
        <Card title={MODE === 'local' ? 'Suas partidas analisadas' : 'Partidas analisadas recentemente'} icon={<Activity size={16} />} flush>
          {recent.state.status === 'ok' && recent.state.data.length > 0 ? (
            <div className="list">
              {recent.state.data.map((m) => (
                <Link key={m.id} to={`/partida/${m.id}`} className="list-item" style={{ color: 'var(--text)', textDecoration: 'none' }}>
                  <span className="strong" style={{ width: 80 }}>{mapName(m.map)}</span>
                  <span className="mono-num">{m.score_a} : {m.score_b}</span>
                  <span className="muted small">{TYPE_LABEL[m.match_type] ?? m.match_type}</span>
                  <span className="muted small" style={{ marginLeft: 'auto' }}>{formatDay(m.played_at)}</span>
                </Link>
              ))}
            </div>
          ) : <div className="empty"><p>{MODE === 'local' ? 'Nenhuma partida ainda. Abra a primeira demo.' : 'Nenhuma partida ainda. Seja o primeiro a enviar uma demo.'}</p></div>}
        </Card>
        <Card title="Dados reais e transparentes" icon={<ShieldCheck size={16} />}>
          <ul className="stack tight small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>Os números saem dos eventos da demo oficial (mortes, dano, granadas, cegueira, fim de round).</li>
            <li>Rating mostrado é o <strong>HLTV Rating 1.0</strong>, cuja fórmula é pública. O Rating 2.0 nunca foi publicado, então não o imitamos.</li>
            <li>Comparações usam só os outros jogadores das suas próprias partidas, nunca médias inventadas.</li>
            {MODE === 'local' && <li>Esta versão roda inteira no navegador: sem conta, sem servidor e sem enviar a demo.</li>}
            <li>Validado contra uma partida real com números conhecidos do csstats.gg (K/D/A, ADR, HS% e KAST).</li>
            <li>Código aberto no GitHub: qualquer pessoa pode conferir como cada número é calculado.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
