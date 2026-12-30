import { describe, expect, it, vi } from 'vitest';
import type { PrivateAreas } from '@/dom/types';
import { createScreenshotEngine, type ScreenshotDeps } from '@/screenshot/engine';

const shot = { png: 'png', width: 1200, height: 900 };

const view: PrivateAreas = {
  url: 'https://a.test/',
  title: 'A',
  viewport: { width: 800, height: 600, scrollX: 0, scrollY: 0, pixelRatio: 1.5, pinchZoom: 1 },
  areas: [{ x: 1, y: 2, width: 3, height: 4 }],
  frames: [],
  path: [],
};

function setup(overrides: Partial<ScreenshotDeps> = {}) {
  const deps = {
    connect: vi.fn<ScreenshotDeps['connect']>(() => Promise.resolve({ status: 'available' })),
    privateAreas: vi.fn<ScreenshotDeps['privateAreas']>(() => Promise.resolve(view)),
    capture: vi.fn<ScreenshotDeps['capture']>(() => Promise.resolve(shot)),
    encode: vi.fn<ScreenshotDeps['encode']>(() =>
      Promise.resolve({ data: 'webp', mediaType: 'image/webp', width: 800, height: 600 }),
    ),
    resetPinchZoom: vi.fn(() => Promise.resolve()),
    settle: () => Promise.resolve(),
  };
  return { deps, engine: createScreenshotEngine({ ...deps, ...overrides }) };
}

describe('screenshot engine', () => {
  it('returns an image that says where, when and for which task it was taken', async () => {
    const { deps, engine } = setup();
    const result = await engine.capture({ tabId: 7, taskId: 'task' });
    expect(result).toMatchObject({
      ok: true,
      screenshot: {
        tabId: 7,
        taskId: 'task',
        url: 'https://a.test/',
        data: 'webp',
        mediaType: 'image/webp',
        viewport: { width: 800, height: 600 },
      },
    });
    if (result.ok) expect(Math.abs(Date.now() - result.screenshot.capturedAt)).toBeLessThan(1000);
    expect(deps.encode).toHaveBeenCalledWith('png', {
      viewport: view.viewport,
      hide: [...view.areas, ...view.areas],
    });
  });

  it('keeps a short history per task and can forget it', async () => {
    const { engine } = setup();
    for (let i = 0; i < 25; i++) await engine.capture({ tabId: 1, taskId: 'a' });
    await engine.capture({ tabId: 1, taskId: 'b' });
    await engine.capture({ tabId: 1, taskId: null });
    expect(engine.history('a')).toHaveLength(20);
    expect(engine.history('b')).toHaveLength(1);
    engine.forget('a');
    expect(engine.history('a')).toEqual([]);
  });

  it('takes the picture again when the page moved meanwhile', async () => {
    const scrolled = { ...view, viewport: { ...view.viewport, scrollY: 50 } };
    const { deps, engine } = setup();
    deps.privateAreas.mockResolvedValueOnce(view).mockResolvedValue(scrolled);
    expect((await engine.capture({ tabId: 1, taskId: null })).ok).toBe(true);
    expect(deps.capture).toHaveBeenCalledTimes(2);
  });

  it('takes the picture again when it does not match the page size', async () => {
    // Chrome's debugging bar shrinks the page, and the page may learn about it a little later.
    const { deps, engine } = setup();
    deps.capture.mockResolvedValueOnce({ ...shot, height: 816 });
    expect((await engine.capture({ tabId: 1, taskId: null })).ok).toBe(true);
    expect(deps.capture).toHaveBeenCalledTimes(2);

    deps.capture.mockResolvedValue({ ...shot, height: 816 });
    expect(await engine.capture({ tabId: 1, taskId: null })).toMatchObject({ reason: 'changed' });
  });

  it('undoes pinch zoom first, so positions and covers are right', async () => {
    const zoomed = { ...view, viewport: { ...view.viewport, pinchZoom: 2 } };
    const { deps, engine } = setup();
    deps.privateAreas.mockResolvedValueOnce(zoomed).mockResolvedValueOnce(zoomed);
    expect((await engine.capture({ tabId: 1, taskId: null })).ok).toBe(true);
    expect(deps.resetPinchZoom).toHaveBeenCalledExactlyOnceWith(1);
    expect(deps.encode).toHaveBeenCalledOnce();
  });

  it('gives up on a page that never holds still, rather than risk showing private data', async () => {
    let scrollY = 0;
    const { deps, engine } = setup();
    deps.privateAreas.mockImplementation(() =>
      Promise.resolve({ ...view, viewport: { ...view.viewport, scrollY: ++scrollY } }),
    );
    expect(await engine.capture({ tabId: 1, taskId: null })).toMatchObject({
      ok: false,
      reason: 'changed',
    });
    expect(deps.encode).not.toHaveBeenCalled();
  });

  it('accepts a scrolling page that has nothing private on it', async () => {
    let scrollY = 0;
    const { deps, engine } = setup();
    deps.privateAreas.mockImplementation(() =>
      Promise.resolve({ ...view, areas: [], viewport: { ...view.viewport, scrollY: ++scrollY } }),
    );
    expect((await engine.capture({ tabId: 1, taskId: null })).ok).toBe(true);
  });

  it.each([
    ['restricted', { connect: () => Promise.resolve({ status: 'restricted' as const }) }],
    ['loading', { connect: () => Promise.resolve({ status: 'loading' as const }) }],
    ['closed', { connect: () => Promise.resolve({ status: 'closed' as const }) }],
    ['failed', { capture: () => Promise.reject(new Error('boom')) }],
    ['failed', { encode: () => Promise.reject(new Error('boom')) }],
  ])('reports %s', async (reason, overrides) => {
    const { engine } = setup(overrides);
    expect(await engine.capture({ tabId: 1, taskId: 'a' })).toMatchObject({ ok: false, reason });
    expect(engine.history('a')).toEqual([]);
  });

  it('times out when Chrome never answers, and still works afterwards', async () => {
    vi.useFakeTimers();
    try {
      const { deps, engine } = setup();
      deps.capture.mockReturnValueOnce(new Promise(() => undefined));
      const stuck = engine.capture({ tabId: 1, taskId: null });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await stuck).toMatchObject({ ok: false, reason: 'timeout' });
      expect((await engine.capture({ tabId: 1, taskId: null })).ok).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes one picture of a tab at a time', async () => {
    let running = 0;
    let most = 0;
    const { deps, engine } = setup();
    deps.capture.mockImplementation(async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
      return shot;
    });
    await Promise.all([1, 2, 3].map(() => engine.capture({ tabId: 1, taskId: null })));
    expect(most).toBe(1);
  });
});
