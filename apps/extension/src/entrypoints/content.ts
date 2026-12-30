import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createElementRefs } from '@/dom/element-refs';
import { readPage } from '@/dom/read-page';
import { createRouter } from '@/messaging/router';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  main(ctx) {
    const refs = createElementRefs();
    const listener = createRouter(browser.runtime.id, {
      'content/ping': () => ({ service: 'content', ready: true }),
      'content/read-page': () => readPage(refs),
    });
    browser.runtime.onMessage.addListener(listener);
    // A newer copy of this script takes over, for example after RULEX is updated.
    ctx.onInvalidated(() => {
      browser.runtime.onMessage.removeListener(listener);
    });
  },
});
