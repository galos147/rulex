import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MessageErrorCode, Result } from '@/messaging/protocol';
import { useConnectionStatus } from '@/ui/useConnectionStatus';

afterEach(cleanup);

const noSubscription = () => () => undefined;
const ok: Result<unknown> = { ok: true, data: {} };
const failed = (code: MessageErrorCode): Result<unknown> => ({
  ok: false,
  error: { code, message: 'details' },
});

describe('useConnectionStatus', () => {
  it('starts loading, then connects', async () => {
    const check = () => Promise.resolve(ok);
    const { result } = renderHook(() => useConnectionStatus(check, noSubscription));
    expect(result.current).toEqual({ state: 'loading' });
    await waitFor(() => {
      expect(result.current).toEqual({ state: 'connected' });
    });
  });

  it('separates "nothing is listening" from a real error', async () => {
    const missing = () => Promise.resolve(failed('NO_RECEIVER'));
    const broken = () => Promise.resolve(failed('TIMEOUT'));
    const first = renderHook(() => useConnectionStatus(missing, noSubscription));
    const second = renderHook(() => useConnectionStatus(broken, noSubscription));
    await waitFor(() => {
      expect(first.result.current).toEqual({ state: 'unavailable' });
      expect(second.result.current).toEqual({ state: 'error', message: 'details' });
    });
  });

  it('checks again on a change, ignores the stale answer, and unsubscribes', async () => {
    const resolvers: ((value: Result<unknown>) => void)[] = [];
    const check = () => new Promise<Result<unknown>>((resolve) => resolvers.push(resolve));
    const unsubscribe = vi.fn();
    let notify: () => void = () => undefined;
    const subscribe = (onChange: () => void) => {
      notify = onChange;
      return unsubscribe;
    };
    const { result, unmount } = renderHook(() => useConnectionStatus(check, subscribe));
    act(() => {
      notify();
    });
    expect(resolvers).toHaveLength(2);
    await act(async () => {
      resolvers[1]?.(ok);
      await Promise.resolve();
      resolvers[0]?.(failed('NO_RECEIVER'));
      await Promise.resolve();
    });
    expect(result.current).toEqual({ state: 'connected' });
    unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
