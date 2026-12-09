import { PageHeader } from '@/ui';
import { MODE } from '../api';

export function PrivacyPage() {
  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <PageHeader eyebrow="Transparência" title="Privacidade e dados" />
      {MODE === 'local' ? (
      <div className="card pad-lg stack">
        <section className="stack tight">
          <h3>Tudo fica no seu computador</h3>
          <ul className="stack tight muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li>A demo é lida pelo seu navegador e <strong>nunca é enviada</strong> a nenhum servidor.</li>
            <li>As estatísticas ficam salvas só neste navegador (IndexedDB). Você pode apagar tudo na página do seu desempenho.</li>
            <li>Sem conta, sem cookies e sem rastreadores.</li>
            <li>A única conexão externa é para baixar o ranking oficial da Valve no GitHub.</li>
          </ul>
        </section>
      </div>
      ) : (
      <div className="card pad-lg stack">
        <section className="stack tight">
          <h3>O que o site guarda</h3>
          <ul className="stack tight muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li><strong>Conta:</strong> o seu SteamID público, nome e avatar da Steam. O login acontece na página oficial da Steam; o site nunca recebe a sua senha.</li>
            <li><strong>Partidas:</strong> as estatísticas calculadas das demos enviadas: nome e SteamID dos 10 jogadores, como aparecem no placar do próprio jogo.</li>
            <li><strong>Demos:</strong> o arquivo .dem é apagado logo depois da análise. Não guardamos chat, voz nem posições quadro a quadro.</li>
            <li><strong>Cookie:</strong> um único cookie de sessão para manter você conectado. Sem rastreadores ou anúncios.</li>
          </ul>
        </section>
        <section className="stack tight">
          <h3>Quem vê o quê</h3>
          <ul className="stack tight muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li>A página de uma partida pode ser vista por quem tiver o link, como um placar de fim de jogo.</li>
            <li>O perfil com histórico e relatório só existe para quem entrou no site com a Steam, e pode ser tornado privado a qualquer momento.</li>
            <li>Quem enviou uma partida pode apagá-la. Você pode excluir sua conta na página do seu perfil.</li>
          </ul>
        </section>
        <section className="stack tight">
          <h3>Fontes</h3>
          <p className="muted">Demos enviadas pelos usuários, ranking oficial da Valve (GitHub) e, se configurada, a Steam Web API para nome e avatar. O site não faz scraping e não é afiliado à Valve.</p>
        </section>
      </div>
      )}
    </div>
  );
}
