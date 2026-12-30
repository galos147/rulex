import { browser } from 'wxt/browser';
import type { ActionRequest } from '@/actions/types';
import { sendRequest } from '@/messaging/client';
import { createRequest } from '@/messaging/protocol';
import { toBackground } from '@/messaging/transports';
import type { Platform } from '@/ui/App';

/** Longer than the engine's own limit, so its explanation arrives first. */
const CAPTURE_TIMEOUT_MS = 30_000;
const ACTION_TIMEOUT_MS = 60_000;

/** Asks the service worker to carry out one step on a page. */
export const act = (request: ActionRequest) =>
  sendRequest(createRequest('background/act', request), toBackground, ACTION_TIMEOUT_MS);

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
