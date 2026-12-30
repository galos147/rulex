import type { Connection } from '@/context/connect';
import type { PrivateAreas, Rect } from '@/dom/types';
import { errorMessage } from '@/messaging/errors';
import type { EncodedImage } from './encode';
import type {
  CaptureFailureReason,
  CaptureRequest,
  CaptureResult,
  Screenshot,
  Size,
} from './types';

/** A base64 PNG and its size in physical pixels. */
interface Capture extends Size {
  png: string;
}

export interface ScreenshotDeps {
  /** Checks that the tab exists and RULEX can work in it. */
  connect: (tabId: number) => Promise<Connection | { status: 'closed' }>;
  privateAreas: (tabId: number) => Promise<PrivateAreas>;
  /** Captures the visible part of the tab. */
  capture: (tabId: number) => Promise<Capture>;
  encode: (
    png: string,
    options: { viewport: Size; hide: readonly Rect[] },
  ) => Promise<EncodedImage>;
  resetPinchZoom: (tabId: number) => Promise<void>;
  /** Waits briefly before trying again. */
  settle: () => Promise<void>;
}

export interface ScreenshotEngine {
  capture: (request: CaptureRequest) => Promise<CaptureResult>;
  /** Oldest first. Kept in memory only. */
  history: (taskId: string) => readonly Screenshot[];
  forget: (taskId: string) => void;
}

const TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 6;
const MAX_HISTORY = 20;

const MESSAGES = {
  restricted: 'Chrome doesn’t allow this page to be captured.',
  loading: 'The page is still loading.',
  closed: 'The tab was closed.',
  changed: 'The page kept changing while it was being captured.',
  timeout: 'Chrome took too long to capture the page.',
};

class CaptureError extends Error {
  constructor(readonly reason: keyof typeof MESSAGES) {
    super(MESSAGES[reason]);
  }
}

export function createScreenshotEngine(deps: ScreenshotDeps): ScreenshotEngine {
  const histories = new Map<string, Screenshot[]>();
  /** The last capture of each tab; the next one waits for it. */
  const queue = new Map<number, Promise<unknown>>();

  const take = async ({ tabId, taskId }: CaptureRequest): Promise<Screenshot> => {
    const connection = await deps.connect(tabId);
    if (connection.status === 'error') throw new Error(connection.message);
    if (connection.status !== 'available') throw new CaptureError(connection.status);

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      if (attempt > 1) await deps.settle();
      const before = await deps.privateAreas(tabId);
      const shot = await deps.capture(tabId);
      const after = await deps.privateAreas(tabId);
      if (before.viewport.pinchZoom !== 1 || after.viewport.pinchZoom !== 1) {
        await deps.resetPinchZoom(tabId);
        continue;
      }
      if (!fillsViewport(shot, after) || !matches(before, after)) continue;

      const image = await deps.encode(shot.png, {
        viewport: after.viewport,
        hide: [...before.areas, ...after.areas],
      });
      const { width, height } = after.viewport;
      return {
        id: crypto.randomUUID(),
        tabId,
        taskId,
        url: after.url,
        title: after.title,
        capturedAt: Date.now(),
        ...image,
        viewport: { width, height },
      };
    }
    throw new CaptureError('changed');
  };

  const remember = (screenshot: Screenshot) => {
    if (screenshot.taskId === null) return;
    const history = histories.get(screenshot.taskId) ?? [];
    histories.set(screenshot.taskId, [...history, screenshot].slice(-MAX_HISTORY));
  };

  const attempt = async (request: CaptureRequest): Promise<CaptureResult> => {
    try {
      const screenshot = await withTimeout(take(request));
      remember(screenshot);
      return { ok: true, screenshot };
    } catch (error) {
      const reason: CaptureFailureReason = error instanceof CaptureError ? error.reason : 'failed';
      return { ok: false, reason, message: errorMessage(error) };
    }
  };

  return {
    capture: (request) => {
      const previous = queue.get(request.tabId) ?? Promise.resolve();
      const result = previous.then(() => attempt(request));
      queue.set(request.tabId, result);
      void result.then(() => {
        if (queue.get(request.tabId) === result) queue.delete(request.tabId);
      });
      return result;
    },
    history: (taskId) => histories.get(taskId) ?? [],
    forget: (taskId) => {
      histories.delete(taskId);
    },
  };
}

/**
 * True when the image can be trusted to match the page. Movement matters only when there is
 * something to cover; a page that scrolls by itself is otherwise fine.
 */
function matches(before: PrivateAreas, after: PrivateAreas): boolean {
  if (before.url !== after.url) return false;
  const { viewport: a } = before;
  const { viewport: b } = after;
  if (a.width !== b.width || a.height !== b.height) return false;
  if (before.areas.length === 0 && after.areas.length === 0) return true;
  return (
    a.scrollX === b.scrollX &&
    a.scrollY === b.scrollY &&
    JSON.stringify(before.areas) === JSON.stringify(after.areas)
  );
}

/**
 * True when the image shows the page at the size the page reports. They differ for a moment while
 * Chrome's debugging bar appears or the window is resized, and positions would then be off.
 */
function fillsViewport(shot: Size, { viewport }: PrivateAreas): boolean {
  const { width, height, pixelRatio } = viewport;
  const tolerance = pixelRatio + 1; // CSS sizes are rounded to whole pixels.
  return (
    Math.abs(shot.width - width * pixelRatio) <= tolerance &&
    Math.abs(shot.height - height * pixelRatio) <= tolerance
  );
}

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new CaptureError('timeout'));
    }, TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
