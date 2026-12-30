import { isRecord } from '@/guards';
import type { KeyValueArea } from '@/storage/area';
import { createStore, type ReadableStore } from '@/store';

/** A saved prompt, inserted by typing "/" and its name. */
export interface Shortcut {
  id: string;
  name: string;
  prompt: string;
}

export interface ShortcutsState {
  /** Sorted by name. */
  items: readonly Shortcut[];
  saveFailed: boolean;
}

export interface ShortcutInput {
  /** Present when editing an existing shortcut. */
  id?: string | undefined;
  name: string;
  prompt: string;
}

export interface ShortcutsController extends ReadableStore<ShortcutsState> {
  load: () => Promise<void>;
  /** Returns a message for the user when the input can't be saved, otherwise null. */
  save: (input: ShortcutInput) => string | null;
  remove: (id: string) => void;
}

const KEY = 'shortcuts';

export function createShortcutsController(area: KeyValueArea): ShortcutsController {
  const store = createStore<ShortcutsState>({ items: [], saveFailed: false });

  const write = (next: Shortcut[]) => {
    const items = sort(next);
    store.setState({ ...store.getState(), items });
    area.set({ [KEY]: items }).then(
      () => {
        if (store.getState().saveFailed) store.setState({ ...store.getState(), saveFailed: false });
      },
      (error: unknown) => {
        console.error('[RULEX] Could not save shortcuts.', error);
        store.setState({ ...store.getState(), saveFailed: true });
      },
    );
  };

  area.onChange((changes) => {
    const change = changes[KEY];
    if (change) store.setState({ ...store.getState(), items: parse(change.newValue) });
  });

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    load: async () => {
      try {
        store.setState({ ...store.getState(), items: parse((await area.getAll())[KEY]) });
      } catch (error) {
        console.error('[RULEX] Could not load shortcuts.', error);
      }
    },
    save: (input) => {
      const name = input.name.trim().replace(/^\//, '').replace(/\s+/g, '-').toLowerCase();
      const prompt = input.prompt.trim();
      const others = store.getState().items.filter((item) => item.id !== input.id);
      if (!name) return 'Enter a name.';
      if (!/^[\p{L}\p{M}\p{N}_-]+$/u.test(name)) {
        return 'Use only letters, numbers, hyphens and underscores in the name.';
      }
      if (!prompt) return 'Enter the prompt to insert.';
      if (others.some((item) => item.name === name)) return `/${name} already exists.`;
      write([...others, { id: input.id ?? crypto.randomUUID(), name, prompt }]);
      return null;
    },
    remove: (id) => {
      write(store.getState().items.filter((item) => item.id !== id));
    },
  };
}

/** Undefined unless the draft is a single word starting with "/". */
export function matchShortcuts(
  draft: string,
  items: readonly Shortcut[],
): readonly Shortcut[] | undefined {
  const query = /^\/(\S*)$/.exec(draft)?.[1]?.toLowerCase();
  return query === undefined ? undefined : items.filter((item) => item.name.startsWith(query));
}

function parse(value: unknown): Shortcut[] {
  return Array.isArray(value) ? sort(value.filter(isShortcut)) : [];
}

function sort(items: Shortcut[]): Shortcut[] {
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

function isShortcut(value: unknown): value is Shortcut {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.prompt === 'string'
  );
}
