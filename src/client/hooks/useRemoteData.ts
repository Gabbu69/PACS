import { useCallback, useEffect, useEffectEvent, useState } from 'react';

export type RemoteState = 'loading' | 'ready' | 'empty' | 'demo' | 'error';

interface UseRemoteDataOptions<T> {
  load: (signal: AbortSignal) => Promise<T>;
  demo?: T;
  isEmpty?: (value: T) => boolean;
  dependencies?: readonly unknown[];
}

interface RemoteDataResult<T> {
  data: T | undefined;
  state: RemoteState;
  error: string | null;
  reload: () => void;
}

function defaultEmpty(value: unknown): boolean {
  return value === null || value === undefined || (Array.isArray(value) && value.length === 0);
}

export function useRemoteData<T>({
  load,
  demo,
  isEmpty = defaultEmpty,
  dependencies = [],
}: UseRemoteDataOptions<T>): RemoteDataResult<T> {
  const [data, setData] = useState<T>();
  const [state, setState] = useState<RemoteState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const runCurrentLoad = useEffectEvent(async (signal: AbortSignal) => {
    try {
      const value = await load(signal);
      if (signal.aborted) return;
      setData(value);
      setState(isEmpty(value) ? 'empty' : 'ready');
      setError(null);
    } catch (reason) {
      if (signal.aborted) return;
      const message = reason instanceof Error ? reason.message : 'The local request failed.';
      const status =
        reason && typeof reason === 'object' && 'status' in reason
          ? (reason as { status?: unknown }).status
          : undefined;
      setError(message);
      if (demo !== undefined && status === 0) {
        setData(demo);
        setState('demo');
      } else {
        setData(undefined);
        setState('error');
      }
    }
  });

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setState('loading');
      setError(null);
      void runCurrentLoad(controller.signal);
    });

    return () => controller.abort();
    // The caller owns the dependency list so request identity does not cause refetch loops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, ...dependencies]);

  const reload = useCallback(() => {
    setState('loading');
    setError(null);
    setRevision((current) => current + 1);
  }, []);

  return { data, state, error, reload };
}
