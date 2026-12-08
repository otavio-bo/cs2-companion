import { BookOpen, GitBranch, Star } from 'lucide-react';
import { useApp } from '@/app/AppContext';
import { api } from '@/services/api';
import { useAsync } from '@/hooks/useAsync';
import { Async, Card, Empty, ExtLink, PageHeader } from '@/ui';
import { timeAgo } from '@/utils/format';

const FAQ: [string, string][] = [
  ['De onde vêm as configs dos profissionais?', 'Elencos e equipes vêm do ranking oficial que a Valve publica no GitHub. Configurações (sensibilidade, mira, resolução) só aparecem quando um feed comunitário com fonte citada é conectado, ou quando você importa um arquivo. Sites como HLTV e ProSettings não são usados porque não oferecem API ou proíbem coleta automatizada.'],
  ['O que significam os selos?', 'Verificado: confirmado na fonte dentro do prazo da fonte. Desatualizado: o prazo passou sem nova confirmação. DEMONSTRATIVO: dado fictício para conhecer o app. Seu dado: informado ou importado por você.'],
  ['Como o app aplica configs ao CS2?', 'Grava somente o arquivo cs2companion.cfg na pasta de configs do jogo, depois de mostrar o conteúdo exato e pedir confirmação. No jogo, rode “exec cs2companion” no console, ou adicione ao autoexec pelo app. O arquivo anterior fica guardado e pode ser restaurado em Desempenho → Histórico.'],
  ['Como as partidas são registradas?', 'Pelo Game State Integration (GSI), recurso oficial da Valve: o app instala um arquivo na pasta do CS2 e recebe o estado da partida só em 127.0.0.1. Também é possível importar da FACEIT (com sua chave) ou registrar manualmente.'],
  ['O otimizador aumenta meu FPS?', 'Não há promessa de ganho. Os ajustes (plano de energia, Modo de Jogo, GPU preferida, programas na inicialização) são seguros e reversíveis, mas o efeito varia. Meça com PresentMon ou CapFrameX antes e depois e compare em Desempenho → Medições.'],
  ['Onde ficam minhas chaves de API?', 'No Gerenciador de Credenciais do Windows. Elas não ficam no banco do app, em arquivos nem em backups.'],
  ['Por que a temperatura da CPU não aparece?', 'O Windows não expõe esse sensor sem drivers de terceiros com acesso de kernel. O app não instala esse tipo de driver. Temperatura da GPU aparece em placas NVIDIA (NVML).'],
  ['Como desfazer tudo?', 'Desempenho → Histórico lista cada alteração feita pelo app no Windows e no CS2, com botão Desfazer. Perfis têm “Reverter perfil”.'],
];

export default function Help() {
  const { dataVersion } = useApp();
  const repos = useAsync(() => api.communityRepos(), [dataVersion]);
  return (
    <div className="page">
      <PageHeader eyebrow="Ajuda" title="Ajuda e recursos" desc="Como o app funciona, de onde vêm os dados e ferramentas da comunidade." />
      <div className="grid g2">
        <Card title="Perguntas frequentes" icon={<BookOpen size={16} />}>
          <div className="stack">
            {FAQ.map(([q, a]) => (
              <details key={q} style={{ borderBottom: '1px solid #1c1f2c', paddingBottom: 10 }}>
                <summary className="strong" style={{ cursor: 'pointer' }}>{q}</summary>
                <p className="muted small" style={{ marginTop: 6 }}>{a}</p>
              </details>
            ))}
          </div>
        </Card>
        <div className="stack">
          <Card title="Atalhos úteis no CS2">
            <dl className="kv">
              <dt>Abrir console</dt><dd><span className="kbd">'</span> ou <span className="kbd">~</span> (ative em Jogo → Console de desenvolvedor)</dd>
              <dt>Aplicar config do app</dt><dd><span className="kbd">exec cs2companion</span></dd>
              <dt>Ver FPS</dt><dd><span className="kbd">cl_showfps 1</span> (o app não altera isso sozinho)</dd>
            </dl>
          </Card>
          <Card title="Fontes oficiais usadas">
            <div className="stack tight small">
              <ExtLink href="https://github.com/ValveSoftware/counter-strike_regional_standings">Valve Regional Standings (GitHub)</ExtLink>
              <ExtLink href="https://developer.valvesoftware.com/wiki/Counter-Strike:_Global_Offensive_Game_State_Integration">Game State Integration (Valve)</ExtLink>
              <ExtLink href="https://developer.valvesoftware.com/wiki/Steam_Web_API">Steam Web API</ExtLink>
              <ExtLink href="https://docs.faceit.com/docs/data-api/data">FACEIT Data API</ExtLink>
              <ExtLink href="https://github.com/GameTechDev/PresentMon">PresentMon (medição de FPS)</ExtLink>
            </div>
          </Card>
        </div>
      </div>
      <Card title="Projetos da comunidade" icon={<GitBranch size={16} />} sub="Repositórios públicos com o tópico cs2 (via GitHub API, fonte “GitHub REST API” no Data Sync)">
        <Async state={repos.state} reload={repos.reload}>
          {(list) => list.length === 0 ? <Empty title="Nenhum repositório sincronizado">Ative a fonte “GitHub REST API” na Central Data Sync.</Empty> : (
            <div className="grid g3">
              {list.map((r) => (
                <div key={r.id} className="card" style={{ background: 'var(--bg)' }}>
                  <div className="row between nowrap"><ExtLink href={r.htmlUrl}>{r.fullName}</ExtLink><span className="row nowrap small muted"><Star size={12} /> {r.stars}</span></div>
                  <p className="small muted" style={{ margin: '6px 0' }}>{r.description ?? 'Sem descrição.'}</p>
                  <div className="tiny muted">{r.license ?? 'licença não informada'}{r.pushedAt ? ` · atualizado ${timeAgo(r.pushedAt)}` : ''}</div>
                </div>
              ))}
            </div>
          )}
        </Async>
      </Card>
    </div>
  );
}
