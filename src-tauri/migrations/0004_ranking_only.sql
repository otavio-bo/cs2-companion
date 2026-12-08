-- CS2 Companion — migração 0004: o app passa a mostrar só o ranking de times.
-- Saem as fontes que existiam apenas para configs de jogadores.
DELETE FROM data_sources WHERE id IN ('community_feed', 'prosettings');
UPDATE data_sources
   SET availability_note = 'Sem API pública e com bloqueio a acesso automatizado; os termos não permitem coletar o ranking. O app usa o ranking oficial da Valve.'
 WHERE id = 'hltv';
UPDATE data_sources
   SET availability_note = 'Ranking oficial de equipes publicado pela Valve no GitHub. Conferido toda vez que o app abre e uma vez por dia.'
 WHERE id = 'valve_vrs';
