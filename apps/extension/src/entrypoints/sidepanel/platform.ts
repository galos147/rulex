import { browser } from 'wxt/browser';
import { sendRequest } from '@/messaging/client';
import { createRequest } from '@/messaging/protocol';
import { toBackground } from '@/messaging/transports';
import type { Platform } from '@/ui/App';

/** Longer than the engine's own limit, so its explanation arrives first. */
const CAPTURE_TIMEOUT_MS = 30_000;

export const chromePlatform: Platform = {
  version: browser.runtime.getManifest().version,
  capture: (tabId) =>
    sendRequest(
      createRequest('background/capture', { tabId, taskId: null }),
      toBackground,
      CAPTURE_TIMEOUT_MS,
    ),
  checkBackground: () => sendRequest(createRequest('background/ping'), toBackground),
};
