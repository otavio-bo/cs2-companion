# CS2 Companion — Arquitetura Técnica

> Documento da Fase 1. Fonte de verdade para decisões de arquitetura.
> Atualize este arquivo sempre que uma decisão mudar.

## 1. Decisão de stack

| Camada | Escolha | Motivo |
|---|---|---|
| Shell desktop | **Tauri 2** | Usa o WebView2 já presente no Windows 10/11. Instalador de ~5–10 MB e ~40–80 MB de RAM em repouso, contra ~150–250 MB do Electron. O requisito "baixo consumo de CPU e memória" pesa a favor do Tauri. |
| Núcleo nativo | **Rust** | Acesso direto a APIs do Windows (WMI, registro, processos, plano de energia), SQLite embutido, rede fora do navegador (sem CORS, chaves fora do JS) e processamento em segundo plano. |
| Interface | **React 19 + TypeScript + Vite** | Ecossistema maduro, tipagem forte, build rápido. |
| Estado de UI | **Zustand** | Leve e sem boilerplate. O estado persistente fica no SQLite, não no front. |
| Gráficos | **Recharts** | Declarativo, SVG, bom para séries temporais e comparações. |
| Ícones | **lucide-react** | Conjunto consistente, licença ISC. |
| Banco | **SQLite** via `rusqlite` (feature `bundled`) | Arquivo único em `%APPDATA%\com.cs2companion.app\`, transações, sem servidor. |
| Segredos | **Windows Credential Manager** via crate `keyring` | Chaves de API do usuário (Steam, FACEIT) nunca vão para o banco nem para o código. |
| Hardware | `sysinfo` (CPU/RAM/processos/discos), `nvml-wrapper` (GPU NVIDIA), WMI (CPU/placa) | Ver limitações na seção 6. |
| Instalador | Bundler do Tauri: **NSIS (.exe)** e **MSI** | Instalação por usuário, sem precisar de administrador. |
| Testes | `vitest` (front), `cargo test` (núcleo) | |

### Por que não Electron?
O Electron evitaria instalar Rust, mas embute um Chromium inteiro por app. Para um companion que fica aberto ao lado do jogo, a diferença de memória e de CPU em segundo plano importa. O custo do Tauri é a toolchain de build (Rust + MSVC Build Tools), e esse custo é só de desenvolvimento: o usuário final não precisa de nada além do WebView2, que já vem no Windows 11 e no Windows 10 atualizado. O instalador NSIS faz o bootstrap do WebView2 quando ele falta.

## 2. Visão em camadas

```
┌─────────────────────────────────────────────────────────────┐
│  UI (React/TS)  pages → components → hooks → services       │
│                 Só apresentação e estado de tela.            │
└──────────────────────────┬──────────────────────────────────┘
                           │ invoke() / eventos (IPC tipado)
┌──────────────────────────▼──────────────────────────────────┐
│  Comandos Tauri (Rust)  commands/*  — fronteira validada     │
├─────────────────────────────────────────────────────────────┤
│  Domínio / serviços  (regras de negócio, sem UI)             │
│   pro_configs · crosshair · analytics · maps · profile       │
│   optimizer · gaming_hub                                     │
├───────────────┬───────────────────┬─────────────────────────┤
│  DataSync     │  Native            │  Database               │
│  agendador,   │  hardware, CS2,    │  rusqlite, migrações,   │
│  adaptadores, │  GSI, processos,   │  repositórios           │
│  cache HTTP   │  registro, energia │                         │
└───────────────┴───────────────────┴─────────────────────────┘
```

Regras:
1. A UI **nunca** acessa rede externa nem disco diretamente; tudo passa por comandos.
2. Cada módulo de domínio é dono das suas tabelas e expõe funções; comandos são finos.
3. Toda escrita fora do app (arquivos `.cfg` do CS2, configurações do Windows) passa por `native::changes`, que salva um *snapshot* antes e registra em `applied_changes`, para permitir desfazer.
4. Cada fonte externa é um **adaptador** isolado. Se um falhar, ele marca o próprio status como `error` e nada mais é afetado.

## 3. Estrutura de pastas

```
cs2-companion/
├─ docs/                      Documentação (arquitetura, fontes, banco, roadmap)
├─ src/                       Front-end React
│  ├─ assets/                 Imagens, fontes, radares de mapas (com licença)
│  ├─ components/             Componentes reutilizáveis (design system)
│  ├─ pages/                  Uma pasta por módulo (Dashboard, ProConfigs…)
│  ├─ hooks/                  Hooks React (useInvoke, useHardware…)
│  ├─ services/               Clientes tipados dos comandos Tauri
│  ├─ database/               Tipos de linhas/DTOs espelhando o schema
│  ├─ integrations/           Metadados das fontes externas (exibição)
│  ├─ datasync/               Lógica de status/frescor dos dados (pura, testável)
│  ├─ native/                 Ponte para recursos nativos (detecção Tauri)
│  ├─ types/                  Tipos compartilhados
│  ├─ utils/                  Funções puras (eDPI, formatação…)
│  └─ styles/                 Tokens do design system e CSS global
├─ src-tauri/                 Núcleo Rust
│  ├─ migrations/             SQL versionado (0001_initial.sql, …)
│  ├─ src/
│  │  ├─ commands/            Comandos expostos à UI
│  │  ├─ db/                  Conexão, migrações, repositórios
│  │  ├─ datasync/            Agendador, trait SourceAdapter, adaptadores, cache
│  │  ├─ native/              Hardware, detecção do CS2/jogos, GSI, mudanças
│  │  ├─ domain/              Regras de negócio por módulo
│  │  └─ error.rs             Tipo de erro único serializável
│  ├─ capabilities/           Permissões do Tauri (mínimas)
│  └─ tauri.conf.json
└─ package.json
```

## 4. DataSync

- `SourceAdapter` (trait Rust): `id()`, `capabilities()`, `health_check()`, `sync(ctx) -> SyncReport`.
- O agendador roda em uma task `tokio` e respeita `sync_interval_minutes` de cada fonte, com *backoff* exponencial após erros e limite de requisições por fonte.
- O cache HTTP (`http_cache`) guarda ETag/Last-Modified e usa requisições condicionais.
- **Detecção de mudanças:** cada registro sincronizado tem `content_hash`. Se o hash mudar, o diff campo a campo vai para `field_history` e gera uma notificação, quando relevante.
- **Deduplicação:** chave única `(source_id, source_ref)` em todas as entidades sincronizadas.
- **Confiabilidade:** o banco grava `verified` · `unavailable` · `demo` · `user`. O estado `stale` nunca é gravado: as views `v_*` o calculam a partir de `verified_at` e de `data_sources.stale_after_hours`, e entregam `effective_reliability` pronta. A UI só escolhe rótulo e cor (`src/datasync/reliability.ts`).
- **Agenda:** intervalo por fonte e adiamento progressivo após falhas (15 min → 24 h) em `src-tauri/src/datasync/schedule.rs`.
- **Proveniência** (garantida pelo banco): `verified` exige `source_id` e `verified_at`; uma mira atribuída a um pro exige fonte ou o selo `demo`. Isso é garantido por `CHECK` no SQLite, não por disciplina no código.

Detalhes por fonte: [DATA_SOURCES.md](DATA_SOURCES.md).

## 5. Segurança

- Nenhuma chave no código. As chaves do **usuário** ficam no Credential Manager; o app não distribui chave própria.
- CSP restrita no `tauri.conf.json`; a UI não faz `fetch` para fora.
- *Capabilities* mínimas: sem acesso genérico a shell ou sistema de arquivos pela UI.
- Alterações no Windows: só itens de uma lista permitida (plano de energia, Modo de Jogo, GPU scheduling, apps de inicialização do usuário). Nada de desativar serviços, mexer em Defender ou Windows Update, ou fazer "tweaks" de registro sem fonte. Cada item tem explicação, confirmação e restauração.
- Gravação nos `.cfg` do CS2: backup automático em `config_snapshots` e escrita em um arquivo próprio (`cs2companion.cfg`) quando possível, em vez de sobrescrever o `config.cfg` do usuário.

## 6. Limitações técnicas conhecidas

| Área | Limitação | Tratamento |
|---|---|---|
| Temperatura de CPU | O Windows não expõe temperatura de CPU de forma confiável sem driver em modo kernel. `MSAcpi_ThermalZoneTemperature` exige admin e frequentemente devolve valores da placa, não do núcleo. | Mostrar "indisponível" em vez de um número errado. Opcional futuro: ler o servidor WMI do LibreHardwareMonitor se o usuário já o tiver instalado. |
| Temperatura/uso de GPU | NVIDIA: NVML (confiável). AMD: ADLX (SDK em C++, integração mais cara). Intel: limitado. | NVIDIA na v1; AMD planejado; uso de GPU genérico via contadores de desempenho do Windows (`GPU Engine`). |
| FPS | Medir FPS exige ETW/PresentMon. | Integração com o PresentMon (MIT) como ferramenta opcional nas comparações antes/depois. Sem promessa de ganho. |
| Estatísticas de partidas | A Valve não oferece API de estatísticas por partida. | Fontes reais: Game State Integration (oficial, ao vivo), códigos de compartilhamento + demo (Steam), FACEIT Data API. Ver DATA_SOURCES.md. |
| Aplicar configs ao CS2 | Mudanças em `.cfg` com o jogo aberto só valem após `exec` ou reinício. | Avisar o usuário; gerar `exec cs2companion` para colar no console. |
| Anti-cheat | Qualquer injeção ou leitura de memória do CS2 é proibida (risco de VAC). | O app só usa arquivos de configuração, GSI e demos. Nunca toca no processo do jogo. |
| Build | Requer Rust + MSVC Build Tools + WebView2 SDK na máquina de desenvolvimento. | Documentado em BUILD.md. |
