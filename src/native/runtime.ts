/** true quando a UI roda dentro do app Tauri (e não num navegador comum via `npm run dev`). */
export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}
