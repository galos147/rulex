import { browser, type Browser } from 'wxt/browser';
import type { BrowserTab, TabGateway } from './browser-context';

function toBrowserTab(tab: Browser.tabs.Tab | undefined): BrowserTab | null {
  if (tab?.id === undefined) return null;
  return {
    id: tab.id,
    windowId: tab.windowId,
    url: tab.url ?? null,
    title: tab.title ?? null,
    loading: tab.status === 'loading',
  };
}

/** Its idea of the active tab is the one in the window this code runs in. */
export const chromeTabs: TabGateway = {
  getActiveTab: async () => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    return toBrowserTab(tab);
  },
  getTab: (tabId) => browser.tabs.get(tabId).then(toBrowserTab, () => null),
  send: (tabId, request) => browser.tabs.sendMessage(tabId, request, { frameId: 0 }),
  inject: async (tabId) => {
    await browser.scripting.executeScript({
      target: { tabId, allFrames: true },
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
