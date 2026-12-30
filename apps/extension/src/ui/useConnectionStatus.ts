import { useEffect, useState } from 'react';
import type { Result } from '@/messaging/protocol';

export type ConnectionStatus =
  | { state: 'loading' }
  | { state: 'connected' }
  | { state: 'unavailable' }
  | { state: 'error'; message: string };

type Subscribe = (onChange: () => void) => () => void;

/**
 * Runs `check` on mount and again whenever `subscribe` reports a change.
 * Pass stable functions: a new identity restarts the check.
 */
export function useConnectionStatus(
  check: () => Promise<Result<unknown>>,
  subscribe: Subscribe,
): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>({ state: 'loading' });

  useEffect(() => {
    let latest = 0;
    const run = () => {
      const current = ++latest;
      void check().then((result) => {
        // A slower, older check must not overwrite a newer answer.
        if (current === latest) setStatus(toStatus(result));
      });
    };

    const unsubscribe = subscribe(run);
    run();
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [check, subscribe]);

  return status;
}

function toStatus(result: Result<unknown>): ConnectionStatus {
  if (result.ok) return { state: 'connected' };
  if (result.error.code === 'NO_RECEIVER') return { state: 'unavailable' };
  return { state: 'error', message: result.error.message };
}
