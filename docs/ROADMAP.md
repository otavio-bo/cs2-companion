# CS2 Companion — Roadmap e Progresso

> Arquivo de continuidade: se a conversa ou o contexto acabar, retome daqui.
> Atualize ao concluir cada etapa. Uma fase só é marcada ✅ depois de testada.

## Status das fases

| Fase | Escopo | Status |
|---|---|---|
| 1 | Planejamento e arquitetura | ✅ concluída (2026-12-08) |
| 2 | Interface e identidade visual | ✅ concluída (2026-12-08) |
| 3 | Dashboard e perfil | ✅ concluída (2026-12-08) |
| 4 | Pro Player Configs | ✅ concluída (2026-12-08) |
| 5 | Crosshair Generator | ✅ concluída (2026-12-08) |
| 6 | Performance Optimizer | ✅ concluída (2026-12-08) |
| 7 | Match Analytics (GSI, demos, FACEIT) | ✅ concluída (2026-12-08) |
| 8 | Maps & Strategies | ✅ concluída (2026-12-08) |
| 9 | Data Sync e integrações | ✅ concluída (2026-12-08) |
| 10 | Gaming Hub | ✅ concluída (2026-12-08) |
| 11 | Testes e acabamento | ✅ concluída (2026-12-08) |
| 12 | Build final (NSIS/MSI, teste em máquina limpa) | 🟡 build, exe e instalador testados; falta máquina limpa |

Reorganização justificada: a **Fase 9 (Data Sync)** tem a infraestrutura (tabelas, registro de fontes, trait de adaptador) criada já na Fase 1, porque as Fases 4 e 7 dependem dela. Os adaptadores concretos continuam na Fase 9.

## Fase 1 — checklist
- [x] Análise de requisitos e arquitetura → `docs/ARCHITECTURE.md`
- [x] Viabilidade das fontes externas → `docs/DATA_SOURCES.md`
- [x] Modelo de dados + migração 0001 → `docs/DATABASE.md`, `src-tauri/migrations/0001_initial.sql`
- [x] Validação do schema (`npm run check:schema`)
- [x] Estrutura de pastas do front-end + tokens de design + utilitários testados (`npm test`, typecheck e `vite build` ok)
- [x] Núcleo Rust escrito: conexão, migrações, comandos `app_info` / `list_data_sources`, trait `SourceAdapter`, agenda com backoff, 12 testes (**ainda não compilado**)
- [x] Ícones gerados a partir de `app-icon.svg`
- [x] Correção de proveniência (achada pelo grafo do graphify): bloco completo em `crosshairs`, `matches` e `pro_player_gear`; `stale` calculado nas views `v_*` em vez de gravado; backoff movido para `datasync/schedule.rs`; `check:schema` com 49 verificações, testado contra um schema com defeitos propositais
- [x] Núcleo Rust compilado: 12 testes passando (Rust 1.100, MSVC Build Tools 2022)
- [x] `npm run tauri dev`: app abriu, criou o banco em %APPDATA% (schema v1, 9 fontes, 7 mapas), ~42 MB de RAM

## Fases 2–11 — o que foi verificado (2026-12-08)
- Núcleo Rust: ~80 comandos Tauri (`src-tauri/src/commands/*`), 42 testes passando (2 testes ao vivo ignorados por padrão).
- Front: 12 páginas (Dashboard, Pros, Miras, Partidas, Mapas, Desempenho, Gaming Hub, Data Sync, Perfil, Configurações, Ajuda, Onboarding), 11 testes vitest, typecheck limpo.
- App real rodado em `tauri dev` com captura de tela via CDP de todas as páginas, sem erros no console.
- Sincronização real: ranking da Valve (VRS) e GitHub. Repositórios de cheat são filtrados (`looks_like_cheat`).
- Onboarding detectou Steam, CS2 e a conta. Nenhuma alteração foi feita no Windows ou no CS2 do usuário durante os testes.
- Feed comunitário documentado em `docs/COMMUNITY_FEED.md`.

## Fase 12 — checklist
- [x] `npm run tauri build` (NSIS 4,4 MB + MSI 6,1 MB), copiados para `release/`. Precisou de `CARGO_BUILD_JOBS=2` por falta de RAM.
- [x] `.exe` de release aberto: 11 telas, gaveta do jogador e detalhe de mapa sem erros no console
- [x] Instalador NSIS rodado (`/S`, código 0): app em `%LOCALAPPDATA%\CS2 Companion`, atalhos no Menu Iniciar e na Área de Trabalho, registro em Aplicativos instalados; app instalado abriu as 11 telas sem erros
- [ ] Testar numa máquina limpa (sem Node/Rust)

## Decisões em aberto
- Licença com o ProSettings (contato com Wloka Digital GmbH) ou só o feed comunitário.
- Hospedagem do repositório do feed comunitário (conta GitHub do projeto).
- Assinatura de código do instalador (certificado), para evitar o aviso do SmartScreen.

## 0.2.0 (2026-12-08)
- [x] Cache no Active Duty no lugar de Overpass (migração 0003 + `content/maps.json`)
- [x] Fonte "Conteúdo do app": map pool, callouts e modelos atualizam sem reinstalar (testado: sincronizou do GitHub no app instalado)
- [x] Atualização automática assinada: 0.2.0 instalada por cima da 0.1.0, checagem retorna "versão mais recente" a partir do `latest.json` da release
- [ ] Testar o ciclo completo de download e instalação quando sair a 0.2.1
- Como publicar: `docs/RELEASING.md`. Chave privada em `%USERPROFILE%\.tauri\` (fora do repositório; fazer backup)

## 0.2.2 (2026-12-08)
- [x] A tela de configs de pros foi trocada pelo **Ranking de times** (pedido do usuário). Saíram o feed comunitário de configs,
      a importação e exportação de configs e a aba "De profissionais" do gerador de mira (migração 0004)
- [x] Ranking oficial da Valve conferido toda vez que o app abre e uma vez por dia, com notificação quando sai edição nova
- HLTV não é usada: sem API pública e com bloqueio a acesso automatizado

## Demos no app (2026-12-09)
- [x] Motor de análise movido para `src/demo/` e compartilhado com o site (`web/`): `analyze.ts`, `extract.ts`, `insights.ts`, leitor WASM (`parser.worker.ts` + `wasm/`)
- [x] Partidas → **Importar demos**: lista `game/csgo/replays`, lê o arquivo pelo núcleo (`demo_read` só aceita .dem com cabeçalho PBDEMS2), analisa na janela (WASM) e grava como partida `verified` da fonte `demo` (hash sha256 do arquivo, sem duplicar)
- [x] Clique numa partida de demo: placar dos 10 jogadores (ADR, KAST, Rating 1.0), rounds, aberturas, trocas e clutches
- [x] Testado no `tauri dev` pelo usuário; 44 testes Rust e 11 vitest passando
- [x] Importar sozinho a demo nova depois de cada partida (vigia da pasta de replays; o GSI lembra de baixar a demo) — 0.3.0
- O WASM do demoparser tem um ajuste local (ver `web/README.md`, "Arquivo único")

## 0.3.0 (2026-12-10)
- [x] Importação automática das demos, Rating CS2C por partida (`src/demo/rating.ts`), release publicada no GitHub
- [ ] Confirmar no app instalado que a 0.2.2 atualizou sozinha para a 0.3.0

## Histórico de demos e detalhes (2026-12-13)
- [x] Partidas → **Desempenho nas demos**: evolução do Rating CS2C (com média móvel de 10), ADR, KAST e HS%;
      mapas e lados (CT/TR); dicas automáticas (`insights.report`, comparando só com os jogadores das suas partidas);
      comparação entre partidas ou contra a média das últimas 20; jogadores que se repetem nas suas partidas
- [x] Detalhe da partida: linha do tempo dos rounds (feed de abates com tempo, troca e HS), áreas do mapa, armas (HS% por arma) e utilitária
- [x] A análise guarda o feed de abates por round (`RoundSummary.feed`); importar de novo a mesma demo atualiza a análise ("Reanalisar demo")
- [x] Pipeline de release: `.github/workflows/release.yml` publica ao enviar a tag `vX.Y.Z` (precisa dos secrets da chave; ver `docs/RELEASING.md`)
- [ ] Cadastrar os secrets `TAURI_SIGNING_PRIVATE_KEY` e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` no GitHub (só o dono do repositório)
- [ ] Backup da chave de assinatura fora deste PC
- A vigia de demos roda com a janela minimizada (o WebView2 não suspende janelas minimizadas). Fechar a janela encerra o app; não há bandeja.
