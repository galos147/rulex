import { describe, expect, it, vi } from 'vitest';
import { createBrowserContext, type BrowserTab, type TabGateway } from '@/context/browser-context';
import type { PageSnapshot } from '@/dom/types';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const NO_RECEIVER = new Error('Could not establish connection. Receiving end does not exist.');

const page: PageSnapshot = {
  document: 'd1',
  url: 'https://a.test/',
  title: 'A',
  language: 'en',
  capturedAt: 1,
  viewport: { width: 1, height: 1, scrollX: 0, scrollY: 0, pageWidth: 1, pageHeight: 1 },
  nodes: [],
  truncated: false,
};
const site: BrowserTab = {
  id: 1,
  windowId: 1,
  url: 'https://a.test/',
  title: 'A',
  loading: false,
};

function setup(first: BrowserTab | null = site) {
  const env = { tab: first, listening: true, injectable: true, notify: (): void => undefined };
  const gateway = {
    getActiveTab: vi.fn(() => Promise.resolve(env.tab)),
    getTab: () => Promise.resolve(env.tab),
    inject: vi.fn(() => {
      if (!env.injectable) return Promise.reject(new Error('Cannot access a chrome:// URL'));
      env.listening = true;
      return Promise.resolve();
    }),
    send: vi.fn((_tabId: number, request: { type: string }) => {
      if (!env.listening) return Promise.reject(NO_RECEIVER);
      const data = request.type === 'content/ping' ? { service: 'content', ready: true } : page;
      return Promise.resolve({ ok: true, data } as unknown);
    }),
    onChange: (listener: () => void) => {
      env.notify = listener;
      return () => undefined;
    },
  } satisfies TabGateway;
  const context = createBrowserContext(gateway);
  return { env, gateway, context };
}

describe('browser context', () => {
  it('reports the active tab and follows changes', async () => {
    const { env, context } = setup();
    context.start();
    await flush();
    expect(context.getState()).toEqual({ status: 'available', tab: site });
    env.tab = { ...site, id: 2, url: 'https://b.test/', title: 'B' };
    env.notify();
    await flush();
    expect(context.getState().tab).toMatchObject({ id: 2, title: 'B' });
  });

  it('adds itself to a tab that was open before RULEX was installed', async () => {
    const { env, gateway, context } = setup();
    env.listening = false;
    await context.refresh();
    expect(gateway.inject).toHaveBeenCalledExactlyOnceWith(1);
    expect(context.getState().status).toBe('available');
  });

  it('marks pages Chrome protects as restricted', async () => {
    const { env, context } = setup({ ...site, url: null, title: null });
    env.listening = false;
    env.injectable = false;
    await context.refresh();
    expect(context.getState().status).toBe('restricted');
    expect(await context.readPage()).toMatchObject({ ok: false, reason: 'restricted' });
  });

  it('waits for a loading page instead of injecting into it', async () => {
    const { env, gateway, context } = setup({ ...site, loading: true });
    env.listening = false;
    await context.refresh();
    expect(context.getState().status).toBe('loading');
    expect(gateway.inject).not.toHaveBeenCalled();
  });

  it('notices that a page became ready even when Chrome sends no event', async () => {
    vi.useFakeTimers();
    try {
      const { env, context } = setup({ ...site, loading: true });
      env.listening = false;
      const stop = context.start();
      await vi.advanceTimersByTimeAsync(2500);
      expect(context.getState().status).toBe('loading');
      // The page is usable although it never reports that it finished loading.
      env.listening = true;
      await vi.advanceTimersByTimeAsync(1000);
      expect(context.getState().status).toBe('available');
      stop();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('handles a window without a usable tab', async () => {
    const { context } = setup(null);
    await context.refresh();
    expect(context.getState()).toEqual({ status: 'restricted', tab: null });
  });

  it('ignores the answer about a tab that is no longer active', async () => {
    const { env, gateway, context } = setup();
    let release: (tab: BrowserTab) => void = () => undefined;
    gateway.getActiveTab.mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve)),
    );
    const slow = context.refresh();
    env.tab = { ...site, id: 2 };
    await context.refresh();
    release(site);
    await slow;
    expect(context.getState().tab?.id).toBe(2);
  });

  it('reads the page and says which tab it came from', async () => {
    const { context } = setup();
    expect(await context.readPage()).toEqual({ ok: true, page, tab: site });
  });

  it.each([
    ['navigated', { ...site, url: 'https://a.test/next' }],
    ['switched tab', { ...site, id: 9 }],
  ])('discards a reading when the user %s meanwhile', async (_name, next) => {
    const { env, gateway, context } = setup();
    const answer = gateway.send.getMockImplementation();
    gateway.send.mockImplementation((tabId, request) => {
      if (request.type === 'content/read-page') env.tab = next;
      return answer?.(tabId, request) ?? Promise.resolve(undefined);
    });
    expect(await context.readPage()).toMatchObject({ ok: false, reason: 'changed' });
  });
});
