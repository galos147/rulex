import { browser } from 'wxt/browser';
import type { Transport } from './client';

export const toBackground: Transport = (request) => browser.runtime.sendMessage(request);
