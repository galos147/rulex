import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createElementRefs } from '@/dom/element-refs';
import { findPrivateAreas } from '@/dom/private-areas';
import { readPage } from '@/dom/read-page';
import { watchPasswordFields } from '@/dom/sensitive';
import { shared } from '@/dom/shared';
import { inspectTarget, setValue } from '@/dom/targets';
import { createRouter } from '@/messaging/router';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  // Screenshots need to know about private fields inside embedded frames, including ones without
  // an address of their own.
  allFrames: true,
  matchAboutBlank: true,
  matchOriginAsFallback: true,
  main(ctx) {
    const stopWatching = watchPasswordFields(document);
    const refs = shared('refs', createElementRefs);
    const listener = createRouter(browser.runtime.id, {
      'content/ping': () => ({ service: 'content', ready: true }),
      'content/read-page': () => readPage(refs),
      'content/private-areas': findPrivateAreas,
      'content/inspect-target': (question) => inspectTarget(question, refs),
      'content/set-value': (request) => setValue(request, refs),
    });
    browser.runtime.onMessage.addListener(listener);
    // A newer copy of this script takes over, for example after RULEX is updated.
    ctx.onInvalidated(() => {
      stopWatching();
      browser.runtime.onMessage.removeListener(listener);
    });
  },
});
