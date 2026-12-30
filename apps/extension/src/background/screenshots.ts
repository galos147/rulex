import { browser } from 'wxt/browser';
import { connectToPage } from '@/context/connect';
import { chromeTabs } from '@/context/chrome-tabs';
import type { DebuggerSessions } from '@/debugger/sessions';
import type { PrivateAreas } from '@/dom/types';
import { isRecord } from '@/guards';
import { sendRequest } from '@/messaging/client';
import { createRequest } from '@/messaging/protocol';
import { encodeForClaude } from '@/screenshot/encode';
import { pngSize } from '@/screenshot/image-size';
import { createScreenshotEngine, type ScreenshotEngine } from '@/screenshot/engine';

const SETTLE_MS = 150;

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

/**
 * Private areas of the whole tab. A frame can't tell where it is on the page, so when any frame holds
 * private data, or can't be checked, every visible frame is covered.
 */
async function findPrivateAreas(tabId: number): Promise<PrivateAreas> {
  const page = await areasInFrame(tabId, 0);
  if (page.frames.length === 0) return page;
  const mustCover = await framesHoldPrivateData(tabId).catch(() => true);
  return mustCover ? { ...page, areas: [...page.areas, ...page.frames] } : page;
}

async function framesHoldPrivateData(tabId: number): Promise<boolean> {
  // Running a trivial script everywhere is how to list frames without another permission.
  const frames = await browser.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => true,
  });
  const checks = await Promise.all(
    frames
      .filter(({ frameId }) => frameId !== 0)
      .map(({ frameId }) =>
        areasInFrame(tabId, frameId).then(
          ({ areas }) => areas.length > 0,
          () => true,
        ),
      ),
  );
  return checks.includes(true);
}

async function areasInFrame(tabId: number, frameId: number): Promise<PrivateAreas> {
  const reply = await sendRequest(createRequest('content/private-areas'), (request) =>
    browser.tabs.sendMessage(tabId, request, { frameId }),
  );
  if (!reply.ok) throw new Error(reply.error.message);
  return reply.data;
}
