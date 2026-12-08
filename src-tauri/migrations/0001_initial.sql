-- CS2 Companion — migração 0001 (schema inicial)
-- Convenções:
--   * datas em texto ISO-8601 UTC (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
--   * JSON em colunas TEXT validadas com json_valid()
--   * toda tabela com coluna `reliability` carrega o bloco de proveniência completo:
--       source_id, source_ref, source_url, fetched_at, verified_at, reliability, content_hash
--     (verificado por scripts/check-schema.mjs)
--   * reliability GRAVADA: verified | unavailable | demo | user
--     'stale' NUNCA é gravado: depende da idade de verified_at e é calculado nas views v_*
--     (coluna effective_reliability). A UI deve ler sempre das views.
--   * 'verified' exige source_id e verified_at (CHECK): nada vira "verificado" sem fonte e data.

PRAGMA foreign_keys = ON;

-- ───────────────────────────── App ─────────────────────────────
CREATE TABLE app_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL CHECK (json_valid(value)),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE notifications (
  id          INTEGER PRIMARY KEY,
  level       TEXT NOT NULL CHECK (level IN ('info','success','warning','error')),
  category    TEXT NOT NULL,                     -- datasync, optimizer, app_update…
  title       TEXT NOT NULL,
  body        TEXT,
  link        TEXT,                              -- rota interna, ex. /pro-configs/42
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  read_at     TEXT
);
CREATE INDEX idx_notifications_unread ON notifications(read_at, created_at DESC);

CREATE TABLE activity_log (
  id          INTEGER PRIMARY KEY,
  type        TEXT NOT NULL,                     -- crosshair_applied, favorite_added…
  payload     TEXT CHECK (payload IS NULL OR json_valid(payload)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_activity_created ON activity_log(created_at DESC);

-- ─────────────────────────── DataSync ──────────────────────────
CREATE TABLE data_sources (
  id                     TEXT PRIMARY KEY,       -- 'steam', 'github', 'prosettings'…
  name                   TEXT NOT NULL,
  kind                   TEXT NOT NULL CHECK (kind IN ('official_api','public_repo','local','licensed_feed','community_feed')),
  base_url               TEXT,
  terms_url              TEXT,
  availability           TEXT NOT NULL CHECK (availability IN ('available','requires_key','requires_authorization','not_available')),
  availability_note      TEXT NOT NULL,          -- justificativa exibida na Central Data Sync
  enabled                INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  status                 TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle','syncing','ok','error','disabled','needs_config')),
  sync_interval_minutes  INTEGER NOT NULL DEFAULT 1440 CHECK (sync_interval_minutes >= 15),
  stale_after_hours      INTEGER NOT NULL DEFAULT 168,
  last_sync_at           TEXT,
  last_success_at        TEXT,
  next_sync_at           TEXT,
  consecutive_failures   INTEGER NOT NULL DEFAULT 0,
  last_error             TEXT
);

CREATE TABLE sync_runs (
  id               INTEGER PRIMARY KEY,
  source_id        TEXT NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
  trigger          TEXT NOT NULL CHECK (trigger IN ('scheduled','manual','startup')),
  started_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at      TEXT,
  status           TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','ok','partial','error')),
  items_checked    INTEGER NOT NULL DEFAULT 0,
  items_created    INTEGER NOT NULL DEFAULT 0,
  items_updated    INTEGER NOT NULL DEFAULT 0,
  items_unchanged  INTEGER NOT NULL DEFAULT 0,
  error            TEXT
);
CREATE INDEX idx_sync_runs_source ON sync_runs(source_id, started_at DESC);

CREATE TABLE http_cache (
  url            TEXT PRIMARY KEY,
  etag           TEXT,
  last_modified  TEXT,
  status_code    INTEGER NOT NULL,
  body           BLOB,
  fetched_at     TEXT NOT NULL,
  expires_at     TEXT
);

-- Histórico genérico de alterações campo a campo (qualquer entidade)
CREATE TABLE field_history (
  id           INTEGER PRIMARY KEY,
  entity_type  TEXT NOT NULL,                    -- 'pro_player_settings', 'team'…
  entity_id    INTEGER NOT NULL,
  field        TEXT NOT NULL,
  old_value    TEXT,
  new_value    TEXT,
  source_id    TEXT REFERENCES data_sources(id) ON DELETE SET NULL,
  sync_run_id  INTEGER REFERENCES sync_runs(id) ON DELETE SET NULL,
  changed_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_field_history_entity ON field_history(entity_type, entity_id, changed_at DESC);

-- ───────────────────── Equipes e jogadores pro ─────────────────
CREATE TABLE teams (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  country_code  TEXT,
  logo_path     TEXT,
  source_id     TEXT REFERENCES data_sources(id) ON DELETE SET NULL,
  source_ref    TEXT,
  source_url    TEXT,
  fetched_at    TEXT,
  verified_at   TEXT,
  reliability   TEXT NOT NULL CHECK (reliability IN ('verified','unavailable','demo','user')),
  content_hash  TEXT,
  CHECK (reliability <> 'verified' OR (source_id IS NOT NULL AND verified_at IS NOT NULL)),
  UNIQUE (source_id, source_ref)
);

CREATE TABLE pro_players (
  id            INTEGER PRIMARY KEY,
  nickname      TEXT NOT NULL,
  real_name     TEXT,
  country_code  TEXT,
  team_id       INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  avatar_path   TEXT,
  avatar_license TEXT,
  source_id     TEXT REFERENCES data_sources(id) ON DELETE SET NULL,
  source_ref    TEXT,
  source_url    TEXT,
  fetched_at    TEXT,
  verified_at   TEXT,
  reliability   TEXT NOT NULL CHECK (reliability IN ('verified','unavailable','demo','user')),
  content_hash  TEXT,
  CHECK (reliability <> 'verified' OR (source_id IS NOT NULL AND verified_at IS NOT NULL)),
  UNIQUE (source_id, source_ref)
);
CREATE INDEX idx_pro_players_nick ON pro_players(nickname COLLATE NOCASE);
CREATE INDEX idx_pro_players_team ON pro_players(team_id);

-- Configuração atual de um jogador (1:1). Mudanças vão para field_history.
CREATE TABLE pro_player_settings (
  player_id           INTEGER PRIMARY KEY REFERENCES pro_players(id) ON DELETE CASCADE,
  dpi                 INTEGER CHECK (dpi IS NULL OR dpi > 0),
  sensitivity         REAL CHECK (sensitivity IS NULL OR sensitivity > 0),
  edpi                REAL GENERATED ALWAYS AS (CASE WHEN dpi IS NOT NULL AND sensitivity IS NOT NULL THEN dpi * sensitivity END) VIRTUAL,
  zoom_sensitivity    REAL,
  polling_rate_hz     INTEGER,
  resolution_w        INTEGER,
  resolution_h        INTEGER,
  aspect_ratio        TEXT,                      -- '16:9', '4:3'…
  scaling_mode        TEXT,                      -- 'native', 'stretched', 'black_bars'
  refresh_rate_hz     INTEGER,
  crosshair_code      TEXT,                      -- CSGO-xxxxx-xxxxx-…
  viewmodel           TEXT CHECK (viewmodel IS NULL OR json_valid(viewmodel)),
  video_settings      TEXT CHECK (video_settings IS NULL OR json_valid(video_settings)),
  launch_options      TEXT,
  source_id           TEXT REFERENCES data_sources(id) ON DELETE SET NULL,
  source_ref          TEXT,
  source_url          TEXT,
  fetched_at          TEXT,
  verified_at         TEXT,
  reliability         TEXT NOT NULL CHECK (reliability IN ('verified','unavailable','demo','user')),
  content_hash        TEXT,
  CHECK (reliability <> 'verified' OR (source_id IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE pro_player_gear (
  id            INTEGER PRIMARY KEY,
  player_id     INTEGER NOT NULL REFERENCES pro_players(id) ON DELETE CASCADE,
  gear_type     TEXT NOT NULL CHECK (gear_type IN ('mouse','keyboard','headset','monitor','mousepad','other')),
  product_name  TEXT NOT NULL,
  source_id     TEXT REFERENCES data_sources(id) ON DELETE SET NULL,
  source_ref    TEXT,
  source_url    TEXT,
  fetched_at    TEXT,
  verified_at   TEXT,
  reliability   TEXT NOT NULL CHECK (reliability IN ('verified','unavailable','demo','user')),
  content_hash  TEXT,
  CHECK (reliability <> 'verified' OR (source_id IS NOT NULL AND verified_at IS NOT NULL)),
  UNIQUE (player_id, gear_type)
);

-- Favoritos polimórficos (jogadores, miras, estratégias, lineups, jogos)
CREATE TABLE favorites (
  entity_type  TEXT NOT NULL CHECK (entity_type IN ('pro_player','crosshair','strategy','lineup','game')),
  entity_id    INTEGER NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (entity_type, entity_id)
);

-- ─────────────────────────── Miras ─────────────────────────────
CREATE TABLE crosshairs (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  share_code  TEXT,
  params      TEXT NOT NULL CHECK (json_valid(params)),  -- cor, tamanho, gap, outline…
  origin      TEXT NOT NULL CHECK (origin IN ('user','pro','library','imported')),
  player_id   INTEGER REFERENCES pro_players(id) ON DELETE SET NULL,
  source_id     TEXT REFERENCES data_sources(id) ON DELETE SET NULL,
  source_ref    TEXT,
  source_url    TEXT,
  fetched_at    TEXT,
  verified_at   TEXT,
  reliability   TEXT NOT NULL DEFAULT 'user' CHECK (reliability IN ('verified','unavailable','demo','user')),
  content_hash  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (reliability <> 'verified' OR (source_id IS NOT NULL AND verified_at IS NOT NULL)),
  -- mira atribuída a um pro precisa de fonte, a menos que seja explicitamente demonstrativa
  CHECK (origin <> 'pro' OR source_id IS NOT NULL OR reliability = 'demo'),
  UNIQUE (source_id, source_ref)
);

-- ──────────────────────── Perfil e progresso ───────────────────
CREATE TABLE user_profile (
  id           INTEGER PRIMARY KEY CHECK (id = 1),  -- linha única
  nickname     TEXT,
  avatar_path  TEXT,
  steam_id64   TEXT CHECK (steam_id64 IS NULL OR (length(steam_id64) = 17 AND steam_id64 GLOB '7656119[0-9]*')),
  faceit_id    TEXT,
  onboarded_at TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE goals (
  id          INTEGER PRIMARY KEY,
  metric      TEXT NOT NULL CHECK (metric IN ('kd','adr','hs_pct','win_rate','matches_played','custom')),
  title       TEXT NOT NULL,
  target      REAL NOT NULL,
  baseline    REAL,
  starts_on   TEXT NOT NULL,
  ends_on     TEXT,
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','achieved','failed','archived')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE achievements (
  key          TEXT PRIMARY KEY,                 -- definições ficam no código
  unlocked_at  TEXT NOT NULL,
  context      TEXT CHECK (context IS NULL OR json_valid(context))
);

-- ─────────────────────────── Partidas ──────────────────────────
CREATE TABLE matches (
  id            INTEGER PRIMARY KEY,
  -- origem: gsi | demo | steam | faceit (data_sources.id); NULL = lançada pelo usuário ou demonstrativa
  source_id     TEXT REFERENCES data_sources(id) ON DELETE SET NULL,
  source_ref    TEXT,                            -- sharecode, id FACEIT, hash da demo, id da sessão GSI…
  source_url    TEXT,
  fetched_at    TEXT,
  verified_at   TEXT,
  content_hash  TEXT,
  map_name      TEXT,
  game_mode     TEXT,                            -- premier, competitive, wingman, faceit
  played_at     TEXT NOT NULL,
  duration_s    INTEGER,
  result        TEXT CHECK (result IN ('win','loss','tie') OR result IS NULL),
  score_own     INTEGER,
  score_enemy   INTEGER,
  kills         INTEGER,
  deaths        INTEGER,
  assists       INTEGER,
  damage        INTEGER,
  rounds        INTEGER,
  headshot_kills INTEGER,
  mvps          INTEGER,
  adr           REAL GENERATED ALWAYS AS (CASE WHEN rounds > 0 AND damage IS NOT NULL THEN CAST(damage AS REAL) / rounds END) VIRTUAL,
  hs_pct        REAL GENERATED ALWAYS AS (CASE WHEN kills > 0 AND headshot_kills IS NOT NULL THEN 100.0 * headshot_kills / kills END) VIRTUAL,
  reliability   TEXT NOT NULL CHECK (reliability IN ('verified','unavailable','demo','user')),
  raw           TEXT CHECK (raw IS NULL OR json_valid(raw)),
  imported_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (reliability <> 'verified' OR (source_id IS NOT NULL AND verified_at IS NOT NULL)),
  UNIQUE (source_id, source_ref)
);
CREATE INDEX idx_matches_played ON matches(played_at DESC);
CREATE INDEX idx_matches_map ON matches(map_name);

-- ─────────────────────── Mapas e estratégias ───────────────────
CREATE TABLE maps (
  id            TEXT PRIMARY KEY,                -- 'de_mirage'
  display_name  TEXT NOT NULL,
  active_duty   INTEGER NOT NULL DEFAULT 1 CHECK (active_duty IN (0,1)),
  radar_asset   TEXT,
  asset_license TEXT
);

CREATE TABLE map_callouts (
  id      INTEGER PRIMARY KEY,
  map_id  TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  name    TEXT NOT NULL,
  area    TEXT,                                  -- 'A', 'B', 'Mid', 'T Spawn'…
  x       REAL CHECK (x IS NULL OR x BETWEEN 0 AND 1),  -- posição normalizada no radar (definida pelo usuário)
  y       REAL CHECK (y IS NULL OR y BETWEEN 0 AND 1),
  UNIQUE (map_id, name)
);

CREATE TABLE utility_lineups (
  id            INTEGER PRIMARY KEY,
  map_id        TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  utility_type  TEXT NOT NULL CHECK (utility_type IN ('smoke','flash','molotov','he')),
  side          TEXT NOT NULL CHECK (side IN ('T','CT')),
  site          TEXT CHECK (site IN ('A','B','Mid') OR site IS NULL),
  title         TEXT NOT NULL,
  from_x REAL, from_y REAL, to_x REAL, to_y REAL,
  throw_type    TEXT,                            -- 'left_click', 'jumpthrow', 'run_jumpthrow'…
  instructions  TEXT,
  media_path    TEXT,
  origin        TEXT NOT NULL CHECK (origin IN ('builtin','user','imported')),
  author        TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_lineups_map ON utility_lineups(map_id, utility_type);

CREATE TABLE strategies (
  id           INTEGER PRIMARY KEY,
  map_id       TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  side         TEXT NOT NULL CHECK (side IN ('T','CT')),
  site         TEXT CHECK (site IN ('A','B','Mid') OR site IS NULL),
  title        TEXT NOT NULL,
  description  TEXT,
  steps        TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(steps)),
  lineup_ids   TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(lineup_ids)),
  origin       TEXT NOT NULL CHECK (origin IN ('builtin','user','imported')),
  author       TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ─────────────────── Gaming Hub e desempenho ───────────────────
CREATE TABLE games (
  id              INTEGER PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE,          -- 'cs2'
  name            TEXT NOT NULL,
  launcher        TEXT NOT NULL CHECK (launcher IN ('steam','epic','battlenet','riot','other')),
  launcher_app_id TEXT,                          -- '730' para o CS2
  install_path    TEXT,
  executable      TEXT,
  first_class     INTEGER NOT NULL DEFAULT 0 CHECK (first_class IN (0,1)),  -- módulo dedicado (CS2)
  detected_at     TEXT,
  last_seen_at    TEXT
);

CREATE TABLE performance_profiles (
  id           INTEGER PRIMARY KEY,
  game_id      INTEGER REFERENCES games(id) ON DELETE CASCADE,  -- NULL = perfil global
  name         TEXT NOT NULL,
  description  TEXT,
  actions      TEXT NOT NULL CHECK (json_valid(actions)),  -- lista de ações da allowlist
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Toda alteração feita fora do app (Windows ou arquivos do jogo), para restauração
CREATE TABLE applied_changes (
  id            INTEGER PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('cs2_cfg','cs2_autoexec','cs2_gsi','power_plan','game_mode','gpu_preference','startup_app','other')),
  target        TEXT NOT NULL,                   -- caminho do arquivo, chave, nome do app…
  description   TEXT NOT NULL,
  before_value  TEXT,
  after_value   TEXT,
  profile_id    INTEGER REFERENCES performance_profiles(id) ON DELETE SET NULL,
  applied_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reverted_at   TEXT
);

CREATE TABLE config_snapshots (
  id          INTEGER PRIMARY KEY,
  change_id   INTEGER REFERENCES applied_changes(id) ON DELETE SET NULL,
  file_path   TEXT NOT NULL,
  content     BLOB NOT NULL,
  sha256      TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Amostras de hardware (retenção limitada pelo app, ex. 7 dias)
CREATE TABLE hw_samples (
  ts        TEXT PRIMARY KEY,
  cpu_pct   REAL, gpu_pct REAL, ram_pct REAL,
  cpu_temp  REAL, gpu_temp REAL                  -- NULL quando o sensor não estiver disponível
) WITHOUT ROWID;

-- Medições reais de FPS (PresentMon) para comparar antes e depois
CREATE TABLE benchmarks (
  id           INTEGER PRIMARY KEY,
  game_id      INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  label        TEXT NOT NULL,
  profile_id   INTEGER REFERENCES performance_profiles(id) ON DELETE SET NULL,
  started_at   TEXT NOT NULL,
  duration_s   INTEGER NOT NULL,
  avg_fps      REAL NOT NULL,
  p1_low_fps   REAL,
  p01_low_fps  REAL,
  frametime_ms REAL,
  tool         TEXT NOT NULL DEFAULT 'presentmon',
  notes        TEXT
);

-- ─────────────── Views de leitura com confiabilidade efetiva ───────────────
-- Única implementação da regra "verificado há mais de stale_after_hours = antigo".
-- O núcleo Rust lê destas views; a UI recebe effective_reliability pronta.
CREATE VIEW v_teams AS
  SELECT t.*,
         s.name AS source_name,
         CASE
           WHEN t.reliability <> 'verified' THEN t.reliability
           WHEN julianday(t.verified_at) IS NULL THEN 'unavailable'
           WHEN (julianday('now') - julianday(t.verified_at)) * 24 > COALESCE(s.stale_after_hours, 168) THEN 'stale'
           ELSE 'verified'
         END AS effective_reliability
  FROM teams t LEFT JOIN data_sources s ON s.id = t.source_id;

CREATE VIEW v_pro_players AS
  SELECT t.*,
         s.name AS source_name,
         CASE
           WHEN t.reliability <> 'verified' THEN t.reliability
           WHEN julianday(t.verified_at) IS NULL THEN 'unavailable'
           WHEN (julianday('now') - julianday(t.verified_at)) * 24 > COALESCE(s.stale_after_hours, 168) THEN 'stale'
           ELSE 'verified'
         END AS effective_reliability
  FROM pro_players t LEFT JOIN data_sources s ON s.id = t.source_id;

CREATE VIEW v_pro_player_settings AS
  SELECT t.*,
         s.name AS source_name,
         CASE
           WHEN t.reliability <> 'verified' THEN t.reliability
           WHEN julianday(t.verified_at) IS NULL THEN 'unavailable'
           WHEN (julianday('now') - julianday(t.verified_at)) * 24 > COALESCE(s.stale_after_hours, 168) THEN 'stale'
           ELSE 'verified'
         END AS effective_reliability
  FROM pro_player_settings t LEFT JOIN data_sources s ON s.id = t.source_id;

CREATE VIEW v_pro_player_gear AS
  SELECT t.*,
         s.name AS source_name,
         CASE
           WHEN t.reliability <> 'verified' THEN t.reliability
           WHEN julianday(t.verified_at) IS NULL THEN 'unavailable'
           WHEN (julianday('now') - julianday(t.verified_at)) * 24 > COALESCE(s.stale_after_hours, 168) THEN 'stale'
           ELSE 'verified'
         END AS effective_reliability
  FROM pro_player_gear t LEFT JOIN data_sources s ON s.id = t.source_id;

CREATE VIEW v_crosshairs AS
  SELECT t.*,
         s.name AS source_name,
         CASE
           WHEN t.reliability <> 'verified' THEN t.reliability
           WHEN julianday(t.verified_at) IS NULL THEN 'unavailable'
           WHEN (julianday('now') - julianday(t.verified_at)) * 24 > COALESCE(s.stale_after_hours, 168) THEN 'stale'
           ELSE 'verified'
         END AS effective_reliability
  FROM crosshairs t LEFT JOIN data_sources s ON s.id = t.source_id;

CREATE VIEW v_matches AS
  SELECT t.*,
         s.name AS source_name,
         CASE
           WHEN t.reliability <> 'verified' THEN t.reliability
           WHEN julianday(t.verified_at) IS NULL THEN 'unavailable'
           WHEN (julianday('now') - julianday(t.verified_at)) * 24 > COALESCE(s.stale_after_hours, 168) THEN 'stale'
           ELSE 'verified'
         END AS effective_reliability
  FROM matches t LEFT JOIN data_sources s ON s.id = t.source_id;

-- ───────────────────────── Dados iniciais ──────────────────────
INSERT INTO data_sources (id, name, kind, base_url, terms_url, availability, availability_note, enabled, status, sync_interval_minutes, stale_after_hours) VALUES
 ('gsi',         'CS2 Game State Integration', 'local',          NULL, 'https://developer.valvesoftware.com/wiki/Counter-Strike:_Global_Offensive_Game_State_Integration', 'available', 'Oficial da Valve. Estatísticas ao vivo das suas partidas, sem tocar no processo do jogo.', 0, 'needs_config', 15, 8760),
 ('demo',        'Demos locais (.dem)',         'local',          NULL, NULL, 'available', 'Processa demos baixadas pelo CS2 ou importadas por você.', 0, 'needs_config', 60, 8760),
 ('steam',       'Steam Web API',               'official_api',   'https://api.steampowered.com', 'https://steamcommunity.com/dev/apiterms', 'requires_key', 'Requer sua chave de API Steam e, para histórico, o código de autenticação de partidas.', 0, 'needs_config', 360, 168),
 ('faceit',      'FACEIT Data API',             'official_api',   'https://open.faceit.com/data/v4', 'https://docs.faceit.com', 'requires_key', 'Requer chave de aplicação FACEIT fornecida por você.', 0, 'needs_config', 360, 168),
 ('github',      'GitHub REST API',             'public_repo',    'https://api.github.com', 'https://docs.github.com/site-policy/github-terms/github-terms-of-service', 'available', 'API oficial. 60 req/h sem token; respostas 304 não consomem cota.', 1, 'idle', 1440, 336),
 ('valve_vrs',   'Valve Regional Standings',    'public_repo',    'https://github.com/ValveSoftware/counter-strike_regional_standings', NULL, 'available', 'Ranking oficial de equipes publicado pela Valve no GitHub.', 1, 'idle', 1440, 336),
 ('community_feed','Feed comunitário de configs','community_feed', 'https://api.github.com', NULL, 'available', 'Repositório público no GitHub com configs de pros, cada valor citando a fonte primária. Informe o repositório (dono/nome) para ativar.', 0, 'needs_config', 720, 720),
 ('prosettings', 'ProSettings.net',             'licensed_feed',  'https://prosettings.net', 'https://prosettings.net/legal-notice/', 'requires_authorization', 'Sem API pública. Os termos exigem consentimento por escrito para reproduzir dados. Integração depende de licença.', 0, 'disabled', 1440, 720),
 ('hltv',        'HLTV.org',                    'licensed_feed',  'https://www.hltv.org', NULL, 'not_available', 'Sem API pública e com bloqueio a acesso automatizado. Substituído por Valve Regional Standings e Liquipedia.', 0, 'disabled', 1440, 168);

INSERT INTO maps (id, display_name, active_duty) VALUES
 ('de_mirage','Mirage',1), ('de_inferno','Inferno',1), ('de_dust2','Dust II',1),
 ('de_ancient','Ancient',1), ('de_nuke','Nuke',1), ('de_anubis','Anubis',1), ('de_overpass','Overpass',1);

INSERT INTO games (slug, name, launcher, launcher_app_id, executable, first_class) VALUES
 ('cs2', 'Counter-Strike 2', 'steam', '730', 'cs2.exe', 1);

INSERT INTO user_profile (id) VALUES (1);

INSERT INTO app_settings (key, value) VALUES
 ('ui.theme',            '"dark"'),
 ('ui.language',         '"pt-BR"'),
 ('dashboard.layout',    '["profile","recent_matches","hardware","current_config","notifications","shortcuts","app_updates"]'),
 ('datasync.auto',       'true'),
 ('hardware.sample_interval_s', '2'),
 ('hardware.retention_days',    '7');
