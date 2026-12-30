import { browser } from 'wxt/browser';
import { connectToPage } from '@/context/connect';
import { chromeTabs } from '@/context/chrome-tabs';
import type { DebuggerSessions } from '@/debugger/sessions';
import type { PrivateAreas } from '@/dom/types';
import { isRecord } from '@/guards';
import { sendRequest } from '@/messaging/client';
import { createRequest } from '@/messaging/protocol';
import { encodeForClaude } from '@/screenshot/encode';
import { framesToCover } from '@/screenshot/frame-safety';
import { pngSize } from '@/screenshot/image-size';
import { createScreenshotEngine, type ScreenshotEngine } from '@/screenshot/engine';

const SETTLE_MS = 150;
const FRAME_TIMEOUT_MS = 700;

/** Connects the screenshot engine to Chrome. */
export function createChromeScreenshots(sessions: DebuggerSessions): ScreenshotEngine {
  return createScreenshotEngine({
    connect: async (tabId) => {
      const tab = await chromeTabs.getTab(tabId);
      return tab ? connectToPage(chromeTabs, tab) : { status: 'closed' };
    },
    privateAreas: findPrivateAreas,
    capture: async (tabId) => {
      const result = await sessions.send(tabId, 'Page.captureScreenshot', { format: 'png' });
      if (!isRecord(result) || typeof result.data !== 'string') {
        throw new Error('Chrome returned no image.');
      }
      return { png: result.data, ...pngSize(result.data) };
    },
    resetPinchZoom: async (tabId) => {
      await sessions.send(tabId, 'Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    },
    encode: encodeForClaude,
    settle: () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS)),
  });
}

/** Private areas of the whole tab, including embedded frames that must be covered. */
async function findPrivateAreas(tabId: number): Promise<PrivateAreas> {
  const page = await askFrame(tabId, 0);
  if (!page.frames.some(({ onScreen }) => onScreen)) return page;
  const documents = await askEmbeddedFrames(tabId);
  return { ...page, areas: [...page.areas, ...framesToCover(page, documents)] };
}

/** The answers of all frames that gave one in time. */
async function askEmbeddedFrames(tabId: number): Promise<PrivateAreas[]> {
  // Running a trivial script everywhere is how to list frames without another permission.
  const listing = browser.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => true,
  });
  const frames = await withinFrameLimit(listing, []);
  const answers = await Promise.all(
    frames
      .filter(({ frameId }) => frameId !== 0)
      .map(({ frameId }) => withinFrameLimit(askFrame(tabId, frameId), null)),
  );
  return answers.filter((answer) => answer !== null);
}

/** Uses the fallback when a frame fails or is too slow, so one frame can't block a screenshot. */
function withinFrameLimit<T, F>(work: Promise<T>, fallback: F): Promise<T | F> {
  return Promise.race([
    work.catch(() => fallback),
    new Promise<F>((resolve) => {
      setTimeout(resolve, FRAME_TIMEOUT_MS, fallback);
    }),
  ]);
}

async function askFrame(tabId: number, frameId: number): Promise<PrivateAreas> {
  const reply = await sendRequest(createRequest('content/private-areas'), (request) =>
    browser.tabs.sendMessage(tabId, request, { frameId }),
  );
  if (!reply.ok) throw new Error(reply.error.message);
  return reply.data;
}
