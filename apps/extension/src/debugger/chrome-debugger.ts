import { browser } from 'wxt/browser';
import type { DebuggerGateway } from './sessions';

const PROTOCOL_VERSION = '1.3';

export const chromeDebugger: DebuggerGateway = {
  attach: (tabId) => browser.debugger.attach({ tabId }, PROTOCOL_VERSION),
  detach: (tabId) => browser.debugger.detach({ tabId }),
  send: (tabId, method, params) => browser.debugger.sendCommand({ tabId }, method, params),
  onDetach: (listener) => {
    browser.debugger.onDetach.addListener(({ tabId }, reason) => {
      if (tabId !== undefined) listener(tabId, reason);
    });
  },
};
