import { browser } from 'wxt/browser';
import type { DebuggerGateway } from './sessions';

const PROTOCOL_VERSION = '1.3';
/** Chrome's debugging bar slides in after attaching and makes the page shorter. */
const BAR_ANIMATION_MS = 400;

export const chromeDebugger: DebuggerGateway = {
  attach: async (tabId) => {
    await browser.debugger.attach({ tabId }, PROTOCOL_VERSION);
    await new Promise((resolve) => setTimeout(resolve, BAR_ANIMATION_MS));
  },
  detach: (tabId) => browser.debugger.detach({ tabId }),
  send: (tabId, method, params) => browser.debugger.sendCommand({ tabId }, method, params),
  onDetach: (listener) => {
    browser.debugger.onDetach.addListener(({ tabId }, reason) => {
      if (tabId !== undefined) listener(tabId, reason);
    });
  },
};
