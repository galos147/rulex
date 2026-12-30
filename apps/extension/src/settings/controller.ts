import { isRecord } from '@/guards';
import type { KeyValueArea } from '@/storage/area';
import { createStore, type ReadableStore } from '@/store';

export interface Settings {
  sendKey: 'enter' | 'mod-enter';
  textSize: 'default' | 'large';
}

export const DEFAULT_SETTINGS: Settings = { sendKey: 'enter', textSize: 'default' };

export interface SettingsController extends ReadableStore<Settings> {
  load: () => Promise<void>;
  update: (changes: Partial<Settings>) => void;
}

const KEY = 'settings';

export function createSettingsController(area: KeyValueArea): SettingsController {
  const store = createStore(DEFAULT_SETTINGS);
  return {
    getState: store.getState,
    subscribe: store.subscribe,
    load: async () => {
      try {
        store.setState(parse((await area.getAll())[KEY]));
      } catch (error) {
        console.error('[RULEX] Could not load settings; using defaults.', error);
      }
    },
    update: (changes) => {
      const next = { ...store.getState(), ...changes };
      store.setState(next);
      area.set({ [KEY]: next }).catch((error: unknown) => {
        console.error('[RULEX] Could not save settings.', error);
      });
    },
  };
}

function parse(value: unknown): Settings {
  const stored = isRecord(value) ? value : {};
  return {
    sendKey: stored.sendKey === 'mod-enter' ? 'mod-enter' : DEFAULT_SETTINGS.sendKey,
    textSize: stored.textSize === 'large' ? 'large' : DEFAULT_SETTINGS.textSize,
  };
}
