import { browser } from 'wxt/browser';
import { sendRequest } from '@/messaging/client';
import { toBackground } from '@/messaging/transports';
import type { Platform } from '@/ui/App';

export const chromePlatform: Platform = {
  version: browser.runtime.getManifest().version,
  checkBackground: () => sendRequest('background/ping', toBackground),
};
