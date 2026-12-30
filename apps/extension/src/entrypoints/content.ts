import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createRouter } from '@/messaging/router';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  main() {
    browser.runtime.onMessage.addListener(
      createRouter(browser.runtime.id, {
        'content/ping': () => ({ service: 'content', ready: true }),
      }),
    );
  },
});
