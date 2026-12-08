> **Atualização (0.2.2):** o app deixou de mostrar configs de jogadores e usa só o ranking oficial da Valve. As seções sobre configs abaixo ficam como registro da análise.

# CS2 Companion — Viabilidade das Fontes Externas

> Verificado em **2026-12-08** (Fase 1). Reavaliar na Fase 9, antes de implementar cada adaptador.
> Regra do projeto: nenhuma fonte é integrada por scraping que viole termos ou contorne proteções.

## Resumo

| Fonte | API oficial? | Termos permitem uso automatizado? | Decisão |
|---|---|---|---|
| ProSettings.net | **Não** | **Não sem autorização.** O Legal Notice exige consentimento prévio por escrito para reproduzir dados. | Não integrar automaticamente. Adaptador fica `requires_authorization`. Pedir licença ou feed ao operador. |
| HLTV.org | **Não** | Desconhecido: os termos e o robots.txt devolvem 403 para acesso automatizado (Cloudflare). | Não integrar. Usar fontes oficiais ou abertas equivalentes (abaixo). |
| Steam Web API | **Sim** | Sim, sob os Steam Web API Terms of Use | Integrar. Chave fornecida pelo usuário. |
| GitHub REST API | **Sim** | Sim | Integrar (feed de configs da comunidade + rankings da Valve). |
| Game State Integration (CS2) | **Sim** (Valve, local) | Sim, é o mecanismo oficial | Integrar: fonte principal de estatísticas ao vivo. |
| Demos locais (`.dem`) | Formato aberto, parser MIT (`demoparser2`) | Sim, arquivos do próprio usuário | Integrar: estatísticas detalhadas por partida. |
| FACEIT Data API v4 | **Sim** | Sim, com chave de aplicação | Integrar como opcional. Chave fornecida pelo usuário. |
| Valve Regional Standings | Publicado pela Valve no GitHub | Sim (repositório público) | Integrar: ranking oficial de equipes no lugar do ranking da HLTV. |
| Liquipedia API | Sim (MediaWiki) | Sim, com limite de taxa e conteúdo CC-BY-SA | Avaliar na Fase 9 para equipes, elencos e torneios. |
| Leetify | Não confirmado | — | Verificar na Fase 9. Não foi possível confirmar uma API pública. |

## Detalhes por fonte

### 1. ProSettings.net
- **Verificado:** não há API nem feed RSS (`/feed/` devolve a página inicial). O `robots.txt` bloqueia buscas, filtros e os `.zip` de configs, e bloqueia por completo vários crawlers nomeados.
- **Termos:** a página `/legal-notice/` (Wloka Digital GmbH) declara o conteúdo protegido por direitos autorais e exige consentimento prévio por escrito para qualquer reprodução de informações ou dados.
- **Consequência:** o exemplo do briefing ("se o jogador mudar a sensibilidade no ProSettings, o app detecta") **não pode ser feito legalmente por scraping**.
- **Caminho proposto:**
  1. **Licença ou parceria** com o ProSettings. O adaptador `prosettings` já existe no registro de fontes, com status `requires_authorization`; com um feed autorizado, basta implementar `sync()`.
  2. **Feed comunitário aberto** (adaptador `community_feed`): um repositório público no GitHub com um arquivo JSON por jogador. Cada valor cita a fonte primária (stream, vídeo, tweet ou config publicada pelo próprio jogador) e a data de verificação. O app sincroniza via GitHub API com ETag e detecta mudanças por hash. A atualização no app é automática; a curadoria do repositório é humana e revisada.
  3. Enquanto nenhum dos dois existir, a biblioteca mostra **apenas** dados do usuário ou dados marcados como `demo`.

### 2. HLTV.org
- **Verificado:** não há API pública. Acesso automatizado aos termos e ao robots.txt recebe 403 (proteção Cloudflare). As bibliotecas "não oficiais" dependem de scraping e avisam sobre banimento de IP.
- **Decisão:** não integrar. Contornar a proteção violaria a regra do projeto.
- **Substitutos legítimos:**
  - Rankings: **Valve Regional Standings** (repositório público da Valve no GitHub).
  - Equipes, elencos e torneios: **Liquipedia API** (a avaliar; exige User-Agent identificado, limite de taxa e atribuição CC-BY-SA).
  - Partidas profissionais: avaliar a FACEIT (campeonatos) e a Liquipedia.
- O adaptador `hltv` fica no registro como `not_available`, com a justificativa, para ser reaberto se a HLTV oferecer acesso autorizado.

### 3. Steam Web API
- **Oficial:** `api.steampowered.com`. Requer uma **chave de API por desenvolvedor**, obtida pelo próprio usuário em `steamcommunity.com/dev/apikey`. O app **não** embute chave própria.
- **Dados úteis:**
  - `ISteamUser/GetPlayerSummaries`: nickname, avatar, perfil público.
  - `ISteamUser/ResolveVanityURL`: URL personalizada → SteamID64.
  - `ICSGOPlayers_730/GetNextMatchSharingCode`: lista os códigos de compartilhamento das partidas competitivas/premier. Exige SteamID, o **código de autenticação de histórico** (gerado pelo usuário no site da Steam) e um código conhecido.
- **Limitações:** a API **não** devolve estatísticas por partida, apenas os códigos. Baixar a demo a partir do código exige o Game Coordinator (cliente Steam logado), o que fica fora do escopo. Solução: ler as demos que o próprio CS2 baixa (aba Assistir) ou as que o usuário importa, e processá-las localmente.
- Códigos inválidos repetidos geram HTTP 503 temporário: o adaptador aplica *backoff*.

### 4. GitHub REST API
- **Oficial.** Sem autenticação: 60 req/h por IP. Respostas `304 Not Modified` (com ETag) não consomem cota. Token pessoal opcional (5.000 req/h), guardado no Credential Manager.
- **Uso:** feed comunitário de configs; Valve Regional Standings; descoberta de ferramentas e configs públicas (busca por tópicos `cs2`).
- Respeitar a licença de cada repositório; exibir a licença junto do conteúdo importado.

### 5. Game State Integration (GSI)
- Mecanismo oficial da Valve. O app grava `gamestate_integration_cs2companion.cfg` em `…\game\csgo\cfg\` (com confirmação) e sobe um servidor HTTP **local** (`127.0.0.1`, com token) que recebe o estado: mapa, placar, rounds, kills, deaths, assists, MVPs e dinheiro.
- Não envolve memória do processo nem risco de VAC.
- Limitação: só registra partidas jogadas com o app aberto. Não há histórico retroativo.

### 6. Demos (`.dem`)
- Parser: `demoparser2` (Rust, licença MIT). Extrai kills, dano (ADR), headshots, rounds e posições.
- Processado em segundo plano; o resultado vai para `matches` com `source = 'demo'`.

### 7. FACEIT Data API v4
- Oficial, `open.faceit.com/data/v4`, autenticação Bearer. Rotas: `/players?nickname=` → `player_id` → `/players/{id}/stats/cs2` e histórico de partidas.
- Chave de aplicação fornecida pelo usuário (o app não distribui chave). Confirmar o processo de registro em docs.faceit.com na Fase 9.

## Princípios aplicados em todas as fontes
1. Cada registro guarda `source_id`, `source_url`, `fetched_at`, `verified_at`, `reliability` e `content_hash`.
2. Falha de uma fonte → status `error` naquela fonte; o restante segue com o último dado válido, marcado como `stale` quando passa do limite.
3. Sem chave configurada → a fonte aparece como **"requer configuração"**, nunca como conectada.
4. Dados de exemplo só entram com `reliability = 'demo'` e são exibidos com selo "DEMONSTRATIVO".

## Fontes consultadas nesta verificação
- https://prosettings.net/robots.txt e https://prosettings.net/legal-notice/
- https://www.hltv.org (403 para acesso automatizado)
- https://developer.valvesoftware.com/wiki/Counter-Strike:_Global_Offensive_Access_Match_History
- https://partner.steamgames.com/doc/webapi_overview
- https://docs.faceit.com/docs/data-api/
