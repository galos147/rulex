import { browser } from 'wxt/browser';
import type { KeyValueArea, StorageChanges } from './area';

export const localArea: KeyValueArea = {
  getAll: () => browser.storage.local.get(null),
  set: (items) => browser.storage.local.set(items),
  remove: (keys) => browser.storage.local.remove(keys),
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
