import { browser, type Browser } from 'wxt/browser';
import { sendRequest } from '@/messaging/client';
import { toActiveTab, toBackground } from '@/messaging/transports';
import type { Platform } from '@/ui/App';

export const chromePlatform: Platform = {
  version: browser.runtime.getManifest().version,
  checkBackground: () => sendRequest('background/ping', toBackground),
  checkPage: () => sendRequest('content/ping', toActiveTab),
  onPageChange: (listener) => {
    const onActivated = () => {
      listener();
    };
    const onUpdated = (_tabId: number, change: Browser.tabs.OnUpdatedInfo) => {
      if (change.status === 'complete') listener();
    };
    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onUpdated.addListener(onUpdated);
    return () => {
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onUpdated.removeListener(onUpdated);
    };
  },
};
