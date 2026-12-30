import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendRequest } from '@/messaging/client';
import { createRequest } from '@/messaging/protocol';

const data = { service: 'content', ready: true } as const;

afterEach(() => {
  vi.useRealTimers();
});

describe('sendRequest', () => {
  it('sends the request and returns the validated reply', async () => {
    const transport = vi.fn(() => Promise.resolve({ ok: true, data }));
    expect(await sendRequest(createRequest('content/ping'), transport)).toEqual({ ok: true, data });
    expect(transport).toHaveBeenCalledWith({
      channel: 'rulex',
      type: 'content/ping',
      payload: null,
    });
  });

  it('distinguishes a missing receiver from other transport failures', async () => {
    const fail = (message: string) => () => Promise.reject(new Error(message));
    expect(
      await sendRequest(
        createRequest('content/ping'),
        fail('Could not establish connection. Receiving end does not exist.'),
      ),
    ).toMatchObject({ ok: false, error: { code: 'NO_RECEIVER' } });
    expect(await sendRequest(createRequest('content/ping'), fail('kaput'))).toEqual({
      ok: false,
      error: { code: 'TRANSPORT_FAILED', message: 'kaput' },
    });
  });

  it('reports an invalid reply', async () => {
    expect(
      await sendRequest(createRequest('content/ping'), () => Promise.resolve(undefined)),
    ).toMatchObject({
      ok: false,
      error: { code: 'INVALID_RESPONSE' },
    });
  });

  it('times out when nothing answers', async () => {
    vi.useFakeTimers();
    const result = sendRequest(
      createRequest('content/ping'),
      () => new Promise(() => undefined),
      1000,
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toMatchObject({ ok: false, error: { code: 'TIMEOUT' } });
  });
});
