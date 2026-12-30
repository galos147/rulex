import { browser } from 'wxt/browser';
import type { Transport } from './client';

export const toBackground: Transport = (request) => browser.runtime.sendMessage(request);

/** Reaches the top frame of the active tab in the caller's window. */
export const toActiveTab: Transport = async (request) => {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) throw new Error('This window has no active tab.');
  return browser.tabs.sendMessage(tab.id, request, { frameId: 0 });
};
