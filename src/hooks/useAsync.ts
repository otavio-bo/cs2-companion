import { useCallback, useEffect, useState } from 'react';

export type AsyncState<T> =
  | { status: 'loading' }
  | { status: 'ok'; data: T }
  | { status: 'error'; error: Error };

/** Executa uma função assíncrona ao montar e expõe `reload`. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<AsyncState<T>>({ status: 'loading' });
  const run = useCallback(fn, deps);
  const reload = useCallback(() => {
    setState({ status: 'loading' });
    run().then(
      (data) => setState({ status: 'ok', data }),
      (error: unknown) => setState({ status: 'error', error: error instanceof Error ? error : new Error(String(error)) }),
    );
  }, [run]);
  useEffect(reload, [reload]);
  return { state, reload };
}
