import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { openPanelOnToolbarClick } from '@/background/side-panel';
import { createRouter } from '@/messaging/router';
import { restrictStorage } from '@/storage/local-area';

export default defineBackground(() => {
  // Listeners must be registered synchronously so Chrome can wake the worker for them.
  browser.runtime.onMessage.addListener(
    createRouter(browser.runtime.id, {
      'background/ping': () => ({
        service: 'background',
        version: browser.runtime.getManifest().version,
      }),
    }),
  );
  void restrictStorage();
  void openPanelOnToolbarClick();
});
