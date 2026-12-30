import { browser, type Browser } from 'wxt/browser';
import type { TabGateway } from './browser-context';

/** Follows the active tab of the window this code runs in. */
export const chromeTabs: TabGateway = {
  getActiveTab: async () => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) return null;
    return {
      id: tab.id,
      windowId: tab.windowId,
      url: tab.url ?? null,
      title: tab.title ?? null,
      loading: tab.status === 'loading',
    };
  },
  send: (tabId, request) => browser.tabs.sendMessage(tabId, request, { frameId: 0 }),
  inject: async (tabId) => {
    await browser.scripting.executeScript({
      target: { tabId },
      files: ['/content-scripts/content.js'],
    });
  },
  onChange: (listener) => {
    const onActivated = () => {
      listener();
    };
    const onUpdated = (
      _tabId: number,
      change: Browser.tabs.OnUpdatedInfo,
      tab: Browser.tabs.Tab,
    ) => {
      const relevant = change.status ?? change.url ?? change.title;
      if (tab.active && relevant !== undefined) listener();
    };
    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onUpdated.addListener(onUpdated);
    return () => {
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onUpdated.removeListener(onUpdated);
    };
  },
};
