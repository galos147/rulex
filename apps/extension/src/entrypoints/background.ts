import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { createChromeScreenshots } from '@/background/screenshots';
import { openPanelOnToolbarClick } from '@/background/side-panel';
import { chromeDebugger } from '@/debugger/chrome-debugger';
import { createDebuggerSessions } from '@/debugger/sessions';
import { createRouter } from '@/messaging/router';
import { restrictStorage } from '@/storage/local-area';

/** Long enough to span an agent's steps, short enough that Chrome's debugging bar goes away. */
const DEBUGGER_IDLE_MS = 5000;

export default defineBackground(() => {
  const screenshots = createChromeScreenshots(
    createDebuggerSessions(chromeDebugger, { idleMs: DEBUGGER_IDLE_MS }),
  );

  // Listeners must be registered synchronously so Chrome can wake the worker for them.
  browser.runtime.onMessage.addListener(
    createRouter(
      browser.runtime.id,
      {
        'background/ping': () => ({
          service: 'background',
          version: browser.runtime.getManifest().version,
        }),
        'background/capture': screenshots.capture,
      },
      { onlyFrom: browser.runtime.getURL('/') },
    ),
  );
  void restrictStorage();
  void openPanelOnToolbarClick();
});
