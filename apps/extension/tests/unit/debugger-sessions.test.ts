import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDebuggerSessions, type DebuggerGateway } from '@/debugger/sessions';

function setup() {
  let detached: (tabId: number, reason: string) => void = () => undefined;
  const gateway = {
    attach: vi.fn(() => Promise.resolve()),
    detach: vi.fn(() => Promise.resolve()),
    send: vi.fn((_tab: number, method: string) => Promise.resolve(method as unknown)),
    onDetach: (listener: typeof detached) => {
      detached = listener;
    },
  } satisfies DebuggerGateway;
  const sessions = createDebuggerSessions(gateway, { idleMs: 1000 });
  return {
    gateway,
    sessions,
    detached: (id: number, reason: string) => {
      detached(id, reason);
    },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('debugger sessions', () => {
  it('attaches once per tab and lets go when idle', async () => {
    const { gateway, sessions } = setup();
    expect(await Promise.all([sessions.send(1, 'A'), sessions.send(1, 'B')])).toEqual(['A', 'B']);
    await vi.advanceTimersByTimeAsync(900);
    await sessions.send(1, 'C');
    await vi.advanceTimersByTimeAsync(900);
    expect(gateway.attach).toHaveBeenCalledOnce();
    expect(gateway.detach).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(gateway.detach).toHaveBeenCalledExactlyOnceWith(1);
    await sessions.send(1, 'D');
    expect(gateway.attach).toHaveBeenCalledTimes(2);
  });

  it('does not let go while a command is still running', async () => {
    const { gateway, sessions } = setup();
    let finish: (value: unknown) => void = () => undefined;
    gateway.send.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const slow = sessions.send(1, 'Slow');
    await sessions.send(1, 'Fast');
    await vi.advanceTimersByTimeAsync(5000);
    expect(gateway.detach).not.toHaveBeenCalled();
    finish('done');
    expect(await slow).toBe('done');
  });

  it('attaches again after Chrome ended the session', async () => {
    const { gateway, sessions, detached } = setup();
    await sessions.send(1, 'A');
    detached(1, 'canceled_by_user');
    await vi.advanceTimersByTimeAsync(5000);
    expect(gateway.detach).not.toHaveBeenCalled();
    await sessions.send(1, 'B');
    expect(gateway.attach).toHaveBeenCalledTimes(2);
  });

  it('takes over a session left behind by an earlier worker', async () => {
    const { gateway, sessions } = setup();
    gateway.attach.mockRejectedValueOnce(new Error('Another debugger is already attached'));
    expect(await sessions.send(1, 'A')).toBe('A');
    expect(gateway.detach).toHaveBeenCalledOnce();
  });

  it('can try again after attaching failed', async () => {
    const { gateway, sessions } = setup();
    gateway.attach.mockRejectedValueOnce(new Error('Cannot access a chrome:// URL'));
    await expect(sessions.send(1, 'A')).rejects.toThrow('chrome://');
    expect(await sessions.send(1, 'A')).toBe('A');
  });
});
