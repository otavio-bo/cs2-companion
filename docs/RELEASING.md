# Como atualizar o CS2 Companion

Há dois tipos de atualização. Escolha o mais leve que resolve.

## 1. Conteúdo (sem versão nova): map pool, callouts, modelos de estratégia
Edite [`content/maps.json`](../content/maps.json) e faça push no branch `main`. Só isso.

- Todo app instalado confere esse arquivo pela fonte **Conteúdo do app (mapas)** do Data Sync
  toda vez que abre e a cada 12 horas. O usuário também pode clicar em **Sincronizar agora**.
- Quando um mapa entra ou sai do Active Duty, o usuário recebe uma notificação.
- O app só **adiciona** callouts e modelos que faltam e muda nome e status dos mapas.
  Nada que o usuário criou ou editou é apagado ou sobrescrito.
- O arquivo é validado inteiro antes de aplicar (`app_content::parse`). Se algo estiver fora do formato,
  nada muda e o erro aparece no Data Sync. O teste `repo_file_is_valid_and_applies_idempotently`
  valida o arquivo do repositório: rode `cargo test` antes do push.

Formato (schema 1): `maps[]` com `id` (`de_…`), `display_name`, `active_duty`,
e opcionalmente `callouts[] {name, area}` e `strategies[] {side, site, title, description, steps[]}`.

## 2. Código (versão nova com atualização automática)
A partir da 0.2.1 o app procura versões novas ao abrir e, se achar, baixa, instala e reabre sozinho.
Com o CS2 aberto, ou com "Instalar sozinho" desligado, ele só mostra a faixa e espera o clique.

### Chave de assinatura
As atualizações são assinadas. O app só instala pacotes assinados com a chave do projeto.
- Chave privada: `%USERPROFILE%\.tauri\cs2-companion-updater.key`. **Nunca** vai para o repositório.
- Chave pública: em `src-tauri/tauri.conf.json` → `plugins.updater.pubkey`.
- **Faça backup da chave privada.** Sem ela, não é possível publicar atualizações automáticas
  para quem já instalou o app; os usuários teriam de baixar o instalador manualmente.

### Passo a passo
1. Suba a versão em `package.json`, `src-tauri/Cargo.toml` e `src-tauri/tauri.conf.json`.
2. Compile com a chave:
   ```powershell
   $env:TAURI_SIGNING_PRIVATE_KEY = "$env:USERPROFILE\.tauri\cs2-companion-updater.key"
   $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""
   npm run tauri build
   ```
3. Escreva as notas da versão em um arquivo (ex.: `notas.md`) e gere o `latest.json`:
   ```powershell
   node scripts/make-latest-json.mjs "<target>\release\bundle\nsis" notas.md latest.json
   ```
4. Crie a release `vX.Y.Z` no GitHub com o instalador NSIS, o `.sig` dele, o MSI e o `latest.json`.

O app consulta `https://github.com/otavio-bo/cs2-companion/releases/latest/download/latest.json`,
então a release precisa ser a **mais recente** (não marcar como pré-release).
