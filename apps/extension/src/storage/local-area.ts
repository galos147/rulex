import { browser } from 'wxt/browser';
import type { KeyValueArea, StorageChanges } from './area';

let restriction: Promise<void> | undefined;

/**
 * Hides storage from content scripts, which run inside web page processes and don't need it.
 * Chrome allows them by default.
 */
export function restrictStorage(): Promise<void> {
  restriction ??= browser.storage.local
    .setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
    .catch((error: unknown) => {
      console.error('[RULEX] Could not restrict storage access.', error);
    });
  return restriction;
}

/** Every operation waits for the restriction, so nothing is stored before it applies. */
export const localArea: KeyValueArea = {
  getAll: async () => {
    await restrictStorage();
    return browser.storage.local.get(null);
  },
  set: async (items) => {
    await restrictStorage();
    await browser.storage.local.set(items);
  },
  remove: async (keys) => {
    await restrictStorage();
    await browser.storage.local.remove(keys);
  },
  onChange: (listener) => {
    const handle = (changes: StorageChanges) => {
      listener(changes);
    };
    browser.storage.local.onChanged.addListener(handle);
    return () => {
      browser.storage.local.onChanged.removeListener(handle);
    };
  },
};
