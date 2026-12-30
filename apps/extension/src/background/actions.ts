import { browser, type Browser } from 'wxt/browser';
import { createActionEngine, type ActionEngine } from '@/actions/engine';
import { chromeTabs } from '@/context/chrome-tabs';
import { connectToPage } from '@/context/connect';
import type { DebuggerSessions } from '@/debugger/sessions';
import { sendRequest } from '@/messaging/client';
import { createRequest } from '@/messaging/protocol';

/** Connects the action engine to Chrome. */
export function createChromeActions(sessions: DebuggerSessions): ActionEngine {
  return createActionEngine({
    getTab: chromeTabs.getTab,
    connect: async (tab) => {
      const connection = await connectToPage(chromeTabs, tab);
      if (connection.status === 'available') return;
      throw new Error(
        connection.status === 'error'
          ? connection.message
          : connection.status === 'loading'
            ? 'The page is still loading.'
            : 'Chrome doesn’t allow RULEX to use this page.',
      );
    },
    inspect: async (tabId, question) => {
      const reply = await sendRequest(
        createRequest('content/inspect-target', question),
        (request) => chromeTabs.send(tabId, request),
      );
      if (!reply.ok) throw new Error(reply.error.message);
      return reply.data;
    },
    setValue: async (tabId, request) => {
      const reply = await sendRequest(createRequest('content/set-value', request), (message) =>
        chromeTabs.send(tabId, message),
      );
      if (!reply.ok) throw new Error(reply.error.message);
      return reply.data;
    },
    send: sessions.send,
    open: async (tabId, to) => {
      if (to === 'back') await browser.tabs.goBack(tabId);
      else if (to === 'forward') await browser.tabs.goForward(tabId);
      else if (to === 'reload') await browser.tabs.reload(tabId);
      else await browser.tabs.update(tabId, { url: to.href });
    },
    watchNewTabs: (tabId) => {
      let count = 0;
      const listener = (tab: Browser.tabs.Tab) => {
        if (tab.openerTabId === tabId) count++;
      };
      browser.tabs.onCreated.addListener(listener);
      return () => {
        browser.tabs.onCreated.removeListener(listener);
        return count;
      };
    },
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
}
