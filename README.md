<p align="center">
  <img src="app-icon.svg" width="96" alt="">
</p>

<h1 align="center">CS2 Companion</h1>

<p align="center">
  App desktop para Windows que reúne ranking oficial de times, gerador de miras, estatísticas de partidas,
  mapas e táticas e monitoramento de desempenho para Counter-Strike 2.
</p>

<p align="center">
  <a href="https://github.com/otavio-bo/cs2-companion/releases/latest"><b>⬇ Baixar para Windows</b></a>
  ·
  <a href="https://otavio-bo.github.io/cs2-companion/">Página do projeto</a>
</p>

![Dashboard](docs/screenshots/dashboard.png)

## Recursos

| Módulo | O que faz |
|---|---|
| **Dashboard** | Widgets personalizáveis: desempenho, partidas recentes, hardware ao vivo, sua config do CS2 e notificações. |
| **Ranking de times** | Ranking oficial da Valve (VRS), verificado ao abrir o app e todo dia, com aviso quando sai uma edição nova. |
| **Gerador de mira** | Prévia ao vivo, códigos `CSGO-…` de importação e exportação, biblioteca e aplicação no jogo com confirmação. |
| **Partidas** | K/D, ADR, HS% e taxa de vitória por mapa e ao longo do tempo, via Game State Integration oficial ou FACEIT. |
| **Mapas e táticas** | Ancient, Anubis, Cache, Dust II, Inferno, Mirage e Nuke: callouts, utilitários e estratégias editáveis e compartilháveis. O map pool se atualiza sozinho. |
| **Desempenho** | CPU, GPU, RAM e temperaturas, processos, inicialização, perfis, medições de FPS (PresentMon/CapFrameX) e histórico. |
| **Gaming Hub** | Jogos instalados da Steam e da Epic, com perfis por jogo. |
| **Data Sync** | De onde vem cada dado, quando foi atualizado, o que mudou e qual a confiabilidade. |

<table>
  <tr>
    <td><img src="docs/screenshots/datasync.png" alt="Data Sync"></td>
    <td><img src="docs/screenshots/crosshair.png" alt="Gerador de mira"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/optimizer.png" alt="Desempenho"></td>
    <td><img src="docs/screenshots/maps.png" alt="Mapas e táticas"></td>
  </tr>
</table>

## Site (análise de partidas pela demo)
Em [`web/`](web/README.md) está a versão web: entre com a Steam, envie a demo (`.dem`) da partida e veja:
- ADR, KAST, HS%, first kills, trocas, clutches 1v1 a 1v5, multikills, utilitária e Rating 1.0;
- desempenho por mapa e por lado;
- evolução e um relatório do que treinar.

Tudo é calculado a partir dos eventos da demo, e nada é estimado.

## Princípios
1. **Nada inventado.** Dados de exemplo levam o selo *DEMONSTRATIVO* e podem ser removidos com um clique.
2. **Proveniência.** Todo dado externo guarda fonte, data de obtenção, data de verificação e confiabilidade.
3. **Sem scraping.** Só APIs oficiais, abertas ou autorizadas. Repositórios de cheat nunca são listados.
4. **Você no controle.** Toda alteração no Windows ou no CS2 é explicada, pede confirmação e pode ser desfeita.
5. **Não mexe no jogo.** Nada lê nem escreve na memória do CS2. As partidas vêm da Game State Integration oficial da Valve, e as configs são arquivos `.cfg` comuns.
6. **Sem promessa de FPS.** Ganhos só são mostrados quando medidos antes e depois.

## Instalação
1. Baixe `CS2 Companion_x.y.z_x64-setup.exe` na [página de releases](https://github.com/otavio-bo/cs2-companion/releases/latest).
2. Execute. O app é instalado só para o seu usuário, sem pedir administrador.
3. Pronto: a partir da 0.2.1, o app se atualiza sozinho ao abrir. Com o CS2 aberto, ele só avisa e deixa para a próxima vez.

> O instalador ainda não tem assinatura digital, então o Windows SmartScreen pode mostrar um aviso.
> Clique em **Mais informações → Executar assim mesmo**.

Requisitos: Windows 10 ou 11, 64 bits. O WebView2 já vem no Windows 11 e o instalador o baixa se faltar.

## Compilar a partir do código
Pré-requisitos: Node.js 22.5+, Rust (MSVC) e Visual Studio Build Tools 2022. Detalhes em [docs/BUILD.md](docs/BUILD.md).

```powershell
npm install
npm run tauri dev     # modo desenvolvimento
npm run tauri build   # instaladores NSIS e MSI
```

**Stack:** Tauri 2 (Rust) · React 19 + TypeScript · SQLite

## Documentação
- [Arquitetura](docs/ARCHITECTURE.md)
- [Fontes de dados e termos de uso](docs/DATA_SOURCES.md)
- [Modelo de dados](docs/DATABASE.md)
- [Build e distribuição](docs/BUILD.md)
- [Como publicar atualizações](docs/RELEASING.md)
- [Roadmap](docs/ROADMAP.md)

## Aviso legal
CS2 Companion é um projeto independente, sem vínculo com a Valve Corporation.
Counter-Strike e Counter-Strike 2 são marcas da Valve Corporation.

## Licença
[MIT](LICENSE)
