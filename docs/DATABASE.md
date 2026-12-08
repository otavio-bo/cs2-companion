# CS2 Companion — Modelo de Dados

SQLite local em `%APPDATA%\com.cs2companion.app\companion.db`, aberto pelo núcleo Rust (`rusqlite`, WAL, `foreign_keys = ON`).
Schema: [`src-tauri/migrations/`](../src-tauri/migrations). Validação: `npm run check:schema`.

## Migrações
- Arquivos `NNNN_nome.sql`, aplicados em ordem; a versão fica em `PRAGMA user_version`.
- **Nunca editar uma migração já publicada**: crie uma nova.
- Cada migração roda dentro de uma transação; em caso de falha, o banco continua na versão anterior.

## Grupos de tabelas

| Grupo | Tabelas | Módulo |
|---|---|---|
| App | `app_settings`, `notifications`, `activity_log` | Configurações, notificações, histórico de atividades |
| DataSync | `data_sources`, `sync_runs`, `http_cache`, `field_history` | Central Data Sync |
| Pro configs | `teams`, `pro_players`, `pro_player_settings`, `pro_player_gear`, `favorites` | Pro Player Configs |
| Miras | `crosshairs` | Crosshair Generator |
| Perfil | `user_profile`, `goals`, `achievements` | Profile & Progress |
| Partidas | `matches` | Match Analytics |
| Mapas | `maps`, `map_callouts`, `utility_lineups`, `strategies` | Maps & Strategies |
| Sistema | `games`, `performance_profiles`, `applied_changes`, `config_snapshots`, `hw_samples`, `benchmarks` | Optimizer + Gaming Hub |

## Proveniência e confiabilidade
Toda tabela com coluna `reliability` (hoje: `teams`, `pro_players`, `pro_player_settings`, `pro_player_gear`, `crosshairs`, `matches`) carrega o bloco completo abaixo. O `npm run check:schema` falha se alguma tabela nova esquecer uma coluna, a view `v_*` ou as regras de `CHECK`.

| Coluna | Significado |
|---|---|
| `source_id` | Fonte (`data_sources.id`) |
| `source_ref` | ID do registro na fonte; `UNIQUE(source_id, source_ref)` impede duplicatas |
| `source_url` | Link para conferir o dado original |
| `fetched_at` | Primeira obtenção |
| `verified_at` | Última vez em que a fonte confirmou o valor |
| `reliability` | Gravado: `verified` · `unavailable` · `demo` · `user` |
| `content_hash` | Hash do conteúdo normalizado, usado para detectar mudanças |

Regras garantidas pelo banco:
- `verified` exige `source_id` **e** `verified_at`: nada é marcado como verificado sem fonte e data.
- `stale` **não pode ser gravado**. As views `v_teams`, `v_pro_players`, `v_pro_player_settings`, `v_pro_player_gear`, `v_crosshairs` e `v_matches` expõem `effective_reliability`: um registro `verified` vira `stale` quando `verified_at` passa de `data_sources.stale_after_hours`. Também expõem `source_name`. **A leitura para a UI é sempre feita pelas views.**
- Mira com `origin = 'pro'` exige fonte, a menos que seja `demo`.
- Deduplicação: `UNIQUE(source_id, source_ref)` em todas as seis tabelas.

Quando o hash muda, o DataSync grava um `field_history` por campo alterado, ligado ao `sync_run` que detectou a mudança.

## Campos calculados
- `pro_player_settings.edpi = dpi × sensitivity`
- `matches.adr = damage / rounds`
- `matches.hs_pct = 100 × headshot_kills / kills`

São colunas geradas: o banco garante que nunca divergem dos valores de origem.

## Restauração
`applied_changes` registra toda alteração no Windows ou em arquivos do CS2. `config_snapshots` guarda o conteúdo anterior do arquivo, com SHA-256. Desfazer = regravar o snapshot e marcar `reverted_at`.
