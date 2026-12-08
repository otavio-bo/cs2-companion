# CS2 Companion — Build

## Pré-requisitos (máquina de desenvolvimento, Windows 10/11 x64)
| Ferramenta | Versão | Instalação |
|---|---|---|
| Node.js | ≥ 22.5 (usa `node:sqlite` no check do schema) | https://nodejs.org |
| Rust (MSVC) | stable ≥ 1.77 | `winget install Rustlang.Rustup` e depois `rustup default stable-msvc` |
| Visual Studio Build Tools | 2022, carga "Desenvolvimento para desktop com C++" | `winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"` |
| WebView2 Runtime | qualquer | Já vem no Windows 11 e no Windows 10 atualizado |

O usuário final **não** precisa de nada disso: o instalador traz o app e faz o bootstrap do WebView2, se faltar.

## Atenção: caminho longo (MAX_PATH)
Se o projeto estiver numa pasta de caminho longo, o build do Rust pode falhar por limite de 260 caracteres.
Aponte o diretório de saída para um caminho curto antes de compilar:
```powershell
$env:CARGO_TARGET_DIR = "C:\cs2c-target"
```
Nesse caso, as saídas abaixo ficam em `$env:CARGO_TARGET_DIR\release\…` em vez de `src-tauri/target/release/…`.
elease…` em vez de `src-tauri/target/release/…`.

## Atenção: memória no build de release
O perfil de release usa `codegen-units=1`, e cada `rustc` pode passar de 1 GB. Com pouca RAM livre, o compilador
morre com `0xC000012D` ou `0xC0000409`. Nesse caso, limite os jobs paralelos:
```powershell
$env:CARGO_BUILD_JOBS = "2"
```

## Comandos
```powershell
npm install               # dependências do front
npm run check:schema      # valida as migrações SQL (sem Rust)
npm test                  # testes do front (vitest)
npm run typecheck         # TypeScript
cd src-tauri; cargo test  # testes do núcleo Rust
npm run tauri dev         # app em modo desenvolvimento
npm run tauri build       # gera os instaladores
```

## Saídas do build
- `src-tauri/target/release/cs2-companion.exe`: executável
- `src-tauri/target/release/bundle/nsis/CS2 Companion_<versão>_x64-setup.exe`: instalador NSIS (por usuário, sem admin)
- `src-tauri/target/release/bundle/msi/CS2 Companion_<versão>_x64_en-US.msi`: instalador MSI

## Ícones
Fonte: `app-icon.svg`. Para regenerar: `npx tauri icon app-icon.svg` (depois apague `icons/android`, `icons/ios` e `icon.icns`).

## Pendências de distribuição
- Assinatura de código (certificado Authenticode) para evitar o aviso do SmartScreen.
- Atualização automática (`tauri-plugin-updater`) com chave de assinatura própria, guardada fora do repositório.
