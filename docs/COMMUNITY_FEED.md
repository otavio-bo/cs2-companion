# Feed comunitário de configs (schema 1)

O adaptador `community_feed` lê, de cada repositório GitHub cadastrado em **Data Sync → Feed comunitário**,
o arquivo `cs2-companion-feed.json` na raiz do branch padrão
(`https://raw.githubusercontent.com/<dono>/<repo>/HEAD/cs2-companion-feed.json`).

## Formato
```json
{
  "schema": 1,
  "players": [
    {
      "nickname": "exemplo",
      "real_name": "Nome Real",
      "country": "BR",
      "settings": {
        "dpi": 400, "sensitivity": 1.5, "zoom_sensitivity": 1.0, "polling_rate_hz": 1000,
        "resolution": "1280x960", "aspect_ratio": "4:3", "scaling_mode": "stretched", "refresh_rate_hz": 360,
        "crosshair_code": "CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx",
        "viewmodel": { "viewmodel_fov": 68, "viewmodel_offset_x": 2.5 },
        "video": { "mat_vsync": 0 },
        "launch_options": "-novid"
      },
      "gear": { "mouse": "…", "monitor": "…" },
      "source": { "url": "https://…", "verified_at": "2026-12-01" }
    }
  ]
}
```

## Regras aplicadas pelo app
- `schema` precisa ser `1`. Outro valor gera um erro de sincronização visível no Data Sync.
- Cada jogador **precisa** de `source.url` em `https://` e de `source.verified_at`. Sem fonte, o registro é ignorado.
- Os valores entram com confiabilidade `verified` e ficam `stale` depois de `stale_after_hours` da fonte.
- Mudanças são detectadas por hash. Cada campo alterado vai para `field_changes`, que aparece como histórico no perfil do jogador.
- Repositório aceito: `dono/repo`, só letras, números, `-`, `_` e `.`, sem parte começando por `.`, até 100 caracteres.
- Dados importados manualmente pelo usuário (`pro_import`) ficam como `user` e nunca sobrescrevem dados `verified`.
- Dados de demonstração nunca são exportados.

## Curadoria
O app não faz scraping. O feed deve ser mantido por pessoas, com fonte primária para cada valor:
stream, vídeo, post ou config publicada pelo próprio jogador.
