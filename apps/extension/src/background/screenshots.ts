import { connectToPage } from '@/context/connect';
import { chromeTabs } from '@/context/chrome-tabs';
import type { DebuggerSessions } from '@/debugger/sessions';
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
    privateAreas: async (tabId) => {
      const reply = await sendRequest(createRequest('content/private-areas'), (request) =>
        chromeTabs.send(tabId, request),
      );
      if (!reply.ok) throw new Error(reply.error.message);
      return reply.data;
    },
    capture: async (tabId) => {
      const result = await sessions.send(tabId, 'Page.captureScreenshot', { format: 'png' });
      if (!isRecord(result) || typeof result.data !== 'string') {
        throw new Error('Chrome returned no image.');
      }
      return { png: result.data, ...pngSize(result.data) };
    },
    encode: encodeForClaude,
    settle: () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS)),
  });
}
