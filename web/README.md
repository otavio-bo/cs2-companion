# Site do CS2 Companion

Versão web da análise de partidas: o jogador entra com a Steam, envia a demo (`.dem`) e recebe estatísticas avançadas, um perfil com evolução e um relatório do que treinar. Também mostra o ranking oficial da Valve (VRS) e os mapas e callouts do app.

## O que tem na versão 1

| Página | Conteúdo |
|---|---|
| `/` | Apresentação, como baixar a demo e as partidas recentes. |
| `/enviar` | Upload da demo com progresso. Exige login. A demo é apagada depois da análise. |
| `/partida/:id` | Placar com K/D/A, ADR, HS%, KAST e Rating 1.0. Abas de aberturas, trocas e clutches, utilitária, CT × TR e multikills, mais a linha de rounds. |
| `/jogador/:steamid` | Filtros por período, mapa e tipo. Totais, relatório, gráficos de evolução, comparação de períodos, mapas (CT e TR), clutches 1v1 a 1v5, utilitária e regiões. |
| `/ranking` | Top 100 do VRS, atualizado a cada 6 horas. |
| `/mapas` | Map pool e callouts (mesma fonte do app: `content/maps.json`). |
| `/privacidade` | O que é guardado e quem vê. |

## De onde vêm os números
- **Demo oficial** lida pelo [demoparser2](https://github.com/LaihoE/demoparser) (MIT). Os eventos usados são `player_death`, `player_hurt`, `player_blind`, granadas, `round_freeze_end` e `round_end`.
- O cálculo fica em [`server/analyze.ts`](server/analyze.ts) e é uma função pura, testada. As regras são estas:
  - **Dano:** limitado à vida que o jogador tinha, como no placar do jogo.
  - **Troca:** vingar um companheiro em até 5 s.
  - **KAST:** abate, assistência (inclusive com flash), sobreviveu ou foi trocado.
  - **Clutch:** começa quando o jogador fica sozinho vivo com pelo menos 1 inimigo vivo, e é vencido se o time dele ganhar o round.
  - **Rating:** HLTV **Rating 1.0**, que tem fórmula pública. O 2.0 nunca foi publicado, então não é imitado.
- **Validação:** uma partida real da [awpy-fixtures](https://github.com/pnxenopoulos/awpy-fixtures), com números do csstats.gg.
  - K/D/A, HS% e KAST batem exatamente.
  - O ADR fica dentro de ±5, a mesma tolerância que o awpy usa entre fontes.
  - Para rodar a validação, baixe a demo `valve-de_mirage-472514809.dem` e execute:
    ```powershell
    $env:DEMO_FIXTURE="C:\caminho\valve-de_mirage-472514809.dem"; npm test
    ```
- **Relatório:** compara o jogador só com os **outros jogadores das mesmas partidas**, nunca com médias inventadas. Com menos de 3 partidas, ele avisa em vez de concluir.

## Rodar localmente
Requisitos: Node.js 22.18 ou mais novo. O Node roda os `.ts` direto e o SQLite já vem embutido.

```powershell
npm install            # na raiz (React, Vite)
cd web; npm install    # dependências do servidor
npm run build          # gera web/dist
$env:DEV_LOGIN="1"; npm start
```

Abra http://localhost:8787.
- `DEV_LOGIN=1` libera `/api/auth/dev?steamid=...` para testar sem a Steam. Ele fica **desligado sempre que `NODE_ENV=production`**.
- Para editar o frontend com recarga automática, deixe o `npm start` rodando e use `npm run dev:client` (porta 5174, com proxy para a API).

Testes: `npm test`. Typecheck: `npm run typecheck`.

## Variáveis de ambiente
| Variável | Padrão | Para quê |
|---|---|---|
| `BASE_URL` | `http://localhost:PORT` | Endereço público. É usado no retorno do login Steam e precisa ser `https://` em produção (o cookie fica `Secure`). |
| `PORT` / `HOST` | `8787` / `127.0.0.1` | Onde o servidor escuta. |
| `DATA_DIR` | `web/data` | Banco SQLite e uploads temporários. |
| `STEAM_API_KEY` | (vazio) | Opcional: busca nome e avatar na Steam Web API. Sem a chave, o nome vem das demos. Fica só no servidor. |
| `MAX_UPLOAD_MB` | `600` | Tamanho máximo da demo. |
| `UPLOADS_PER_HOUR` | `20` | Limite de envios por usuário. |
| `NODE_ENV` | | Use `production` no servidor. |

## Colocar no ar
Qualquer VPS com 1 a 2 GB de RAM serve para começar.

```powershell
docker build -f web/Dockerfile -t cs2-companion-web .
docker run -d -p 8787:8787 -v cs2web:/data -e BASE_URL=https://seu-dominio.com cs2-companion-web
```

Na frente do servidor, coloque um proxy com HTTPS (Caddy, por exemplo: `seu-dominio.com { reverse_proxy localhost:8787 }`). Faça backup diário do volume `/data` (arquivo `site.db`).

## Arquivo único (sem servidor)
`npm run build:standalone` gera **`web/standalone/index.html`**: um único arquivo com o site inteiro.
- **Como funciona:**
  - a demo é lida **no navegador**, pelo demoparser2 compilado para WebAssembly;
  - roda a mesma análise do site, em [`server/analyze.ts`](server/analyze.ts);
  - as partidas ficam salvas no IndexedDB do navegador;
  - não tem login, a demo não sai do computador e não precisa de servidor.
- **Publicar:** arraste o arquivo para [app.netlify.com/drop](https://app.netlify.com/drop), ou use qualquer hospedagem estática (GitHub Pages, Cloudflare Pages).
- **Diferenças para o site com servidor:**
  - não tem perfis públicos nem links de partida para outras pessoas;
  - o histórico fica só naquele navegador.
- **O leitor WASM fica em `client/local/wasm/`.** Para atualizar a partir do [demoparser](https://github.com/LaihoE/demoparser), em `src/wasm`:
  ```powershell
  rustup target add wasm32-unknown-unknown
  cargo build --release --target wasm32-unknown-unknown
  wasm-bindgen --target web --out-dir <cs2-companion>/web/client/local/wasm target/wasm32-unknown-unknown/release/demoparser2.wasm
  ```
  A versão do `wasm-bindgen` precisa ser a mesma do `Cargo.lock` do demoparser.
  Antes de compilar, aplique dois ajustes no clone do demoparser:
  - `src/parser/src/parse_demo.rs` chama `std::time::Instant::now()` sempre (para medir tempo). No WASM isso trava com `RuntimeError: unreachable`. Troque por `prof.then(std::time::Instant::now)` (e `_prof` na primeira ocorrência) e use `.unwrap()` dentro dos `if prof`.
  - `csgoproto/build.rs` e `parser/build.rs` precisam de `protoc` e de um `cargo run` aninhado. O `protobuf.rs` já vem gerado no repositório, então os dois podem virar `fn main() {}`.
  Depois confira: a análise da mesma demo pelo WASM tem de sair idêntica à do servidor.

## Próximos passos (versão 2)
- Sincronização automática das partidas da Valve. Usa o código de autenticação do histórico e a API `GetNextMatchSharingCode`. O download da demo depende do coordenador de jogo da Valve.
- Partidas da FACEIT pela Data API oficial. O download de demos exige aprovação da FACEIT.
- Plano premium e anúncios nas páginas públicas.
