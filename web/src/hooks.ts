import { useCallback, useEffect, useRef, useState } from 'react';

export type AsyncState<T> =
  | { status: 'loading' }
  | { status: 'error'; error: Error }
  | { status: 'ready'; data: T };

/**
 * Fetches on mount and whenever `key` or a retry changes. `fn` is read through a
 * ref so callers do not need to memoize it.
 */
export function useAsync<T>(
  key: string,
  fn: (signal: AbortSignal) => Promise<T>,
): { state: AsyncState<T>; reload: () => void } {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const [state, setState] = useState<AsyncState<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: key and attempt define when to refetch
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    fnRef.current(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ status: 'ready', data });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: 'error',
          error:
            error instanceof Error ? error : new Error('Unexpected error.'),
        });
      },
    );
    return () => controller.abort();
  }, [key, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { state, reload };
}
