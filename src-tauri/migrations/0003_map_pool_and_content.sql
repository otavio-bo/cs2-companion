-- CS2 Companion — migração 0003: Cache volta ao Active Duty no lugar de Overpass (julho de 2026)
-- e fonte remota de conteúdo do app, para atualizar mapas sem reinstalar.

UPDATE maps SET active_duty = 0 WHERE id = 'de_overpass';
INSERT INTO maps (id, display_name, active_duty) VALUES ('de_cache','Cache',1)
  ON CONFLICT(id) DO UPDATE SET active_duty = 1;

INSERT OR IGNORE INTO map_callouts (map_id, name, area) VALUES
('de_cache','T Spawn','T'),
('de_cache','T Ramp','T'),
('de_cache','A Main','A'),
('de_cache','Squeaky','A'),
('de_cache','Forklift','A'),
('de_cache','Quad','A'),
('de_cache','Truck','A'),
('de_cache','Default A','A'),
('de_cache','Headshot','A'),
('de_cache','Highway','A'),
('de_cache','Mid','Mid'),
('de_cache','Garage','Mid'),
('de_cache','White Box','Mid'),
('de_cache','Z Connector','Mid'),
('de_cache','Vent','Mid'),
('de_cache','B Main','B'),
('de_cache','B Site','B'),
('de_cache','Heaven','B'),
('de_cache','Checkers','B'),
('de_cache','Sunroom','B'),
('de_cache','Boost','B'),
('de_cache','CT Spawn','CT');

INSERT INTO strategies (map_id, side, site, title, description, steps, origin, author) VALUES
('de_cache','T','A','Modelo: execução no A','Modelo editável: entrada coordenada no bombsite A com utilitários de corte de visão e flash de entrada. Ajuste as granadas na aba Utilitários.','["Juntar o time perto da entrada do A", "Smokes nos ângulos de rotação", "Flash de entrada e molotov no canto padrão", "Entrada em dupla e trade", "Plantar e posicionar para o pós-plant"]','builtin','CS2 Companion'),
('de_cache','T','B','Modelo: execução no B','Modelo editável: entrada coordenada no bombsite B.','["Controle da entrada do B", "Smoke na rotação do CT", "Flash de entrada", "Entrada e trade", "Plantar e cobrir o pós-plant"]','builtin','CS2 Companion'),
('de_cache','CT',NULL,'Modelo: defesa padrão 2-1-2','Modelo editável de setup defensivo: dois no A, um no meio, dois no B, com rotação pelo meio.','["Dois jogadores segurando o A", "Um jogador controlando o meio", "Dois jogadores no B", "Guardar utilitários para retake", "Comunicar e rotacionar pelo meio"]','builtin','CS2 Companion');

INSERT INTO data_sources (id, name, kind, base_url, terms_url, availability, availability_note, enabled, status, sync_interval_minutes, stale_after_hours) VALUES
 ('app_content', 'Conteúdo do app (mapas)', 'public_repo', 'https://github.com/otavio-bo/cs2-companion', 'https://docs.github.com/site-policy/github-terms/github-terms-of-service', 'available', 'Map pool, callouts e modelos de estratégia publicados no repositório do CS2 Companion. Atualiza sem reinstalar o app; nunca sobrescreve o que você editou.', 1, 'idle', 720, 720);
