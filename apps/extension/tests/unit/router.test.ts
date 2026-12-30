import { describe, expect, it, vi } from 'vitest';
import { createRequest } from '@/messaging/protocol';
import { createRouter } from '@/messaging/router';

const SELF = 'rulex-id';
const data = { service: 'background', version: '0.1.0' } as const;

describe('createRouter', () => {
  it('replies with the handler result and keeps the channel open', async () => {
    const send = vi.fn();
    const route = createRouter(SELF, { 'background/ping': () => data });
    expect(route(createRequest('background/ping'), { id: SELF }, send)).toBe(true);
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledExactlyOnceWith({ ok: true, data });
    });
  });

  it.each([
    [
      'throws',
      () => {
        throw new Error('boom');
      },
    ],
    ['rejects', () => Promise.reject(new Error('boom'))],
  ])('reports a handler that %s', async (_name, handler) => {
    const send = vi.fn();
    createRouter(SELF, { 'background/ping': handler })(
      createRequest('background/ping'),
      { id: SELF },
      send,
    );
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledWith({
        ok: false,
        error: { code: 'HANDLER_FAILED', message: 'boom' },
      });
    });
  });

  it('rejects unknown types and types it has no handler for', () => {
    const route = createRouter(SELF, { 'background/ping': () => data });
    for (const type of ['nope', 'content/ping']) {
      const send = vi.fn();
      expect(route({ channel: 'rulex', type }, { id: SELF }, send)).toBe(false);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          ok: false,
          error: expect.objectContaining({ code: 'UNKNOWN_MESSAGE' }) as unknown,
        }),
      );
    }
  });

  it('passes the payload on, and can refuse senders outside the extension’s own pages', async () => {
    const handler = vi.fn(() => ({ ok: false, reason: 'closed', message: '' }) as const);
    const origin = 'chrome-extension://rulex-id/';
    const route = createRouter(SELF, { 'background/capture': handler }, { onlyFrom: origin });
    const payload = { tabId: 1, taskId: null };
    const request = createRequest('background/capture', payload);
    const send = vi.fn();
    // A content script has the extension's id, but the address of the web page it runs in.
    for (const url of ['https://evil.test/', undefined]) {
      expect(route(request, { id: SELF, ...(url && { url }) }, send)).toBe(false);
    }
    expect(handler).not.toHaveBeenCalled();
    expect(route(request, { id: SELF, url: `${origin}sidepanel.html` }, send)).toBe(true);
    await vi.waitFor(() => {
      expect(handler).toHaveBeenCalledExactlyOnceWith(payload);
    });
  });

  it('ignores other extensions and messages that are not RULEX messages', () => {
    const send = vi.fn();
    const handler = vi.fn(() => data);
    const route = createRouter(SELF, { 'background/ping': handler });
    expect(route(createRequest('background/ping'), { id: 'someone-else' }, send)).toBe(false);
    expect(route({ hello: 'world' }, { id: SELF }, send)).toBe(false);
    expect(handler).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
