O acesso ao SQLite é feito **somente** pelo núcleo Rust (`src-tauri/src/db`).
Esta pasta guarda os tipos de linha/DTO que a UI recebe dos comandos, quando
não pertencem a um domínio específico em `src/types`.
