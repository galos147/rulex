import {
  ChatServiceError,
  type ChatService,
  type Connection,
  type ReplyOptions,
} from '@/chat/service';
import type { KeyValueArea, StorageChanges } from '@/storage/area';
import { createStore } from '@/store';

/** In-memory stand-in for chrome.storage.local, including its change events. */
export function memoryArea(initial: Record<string, unknown> = {}) {
  const items = new Map(Object.entries(initial));
  const listeners = new Set<(changes: StorageChanges) => void>();
  const emit = (changes: StorageChanges) => {
    listeners.forEach((listener) => {
      listener(changes);
    });
  };
  const area: KeyValueArea = {
    getAll: () => Promise.resolve(structuredClone(Object.fromEntries(items))),
    set: (values) => {
      for (const [key, value] of Object.entries(values)) {
        items.set(key, structuredClone(value));
        emit({ [key]: { newValue: structuredClone(value) } });
      }
      return Promise.resolve();
    },
    remove: (keys) => {
      for (const key of keys) {
        items.delete(key);
        emit({ [key]: {} });
      }
      return Promise.resolve();
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { area, items };
}

/** What the chat sees while the RULEX server isn't running. */
export const offlineService: ChatService = {
  connection: createStore<Connection>({ status: 'offline', message: 'Start the server.' }),
  reply: () => Promise.reject(new ChatServiceError('NOT_CONNECTED', 'Start the server.')),
};

/** A service whose replies the test controls. */
export function manualService() {
  const calls: {
    texts: string[];
    options: ReplyOptions;
    resolve: (text: string) => void;
    reject: (error: Error) => void;
  }[] = [];
  const service: ChatService = {
    connection: createStore<Connection>({ status: 'ready' }),
    reply: (messages, options) =>
      new Promise((resolve, reject) => {
        calls.push({ texts: messages.map((m) => m.text), options, resolve, reject });
      }),
  };
  const call = (index: number) => {
    const found = calls[index];
    if (!found) throw new Error(`No call ${String(index)}`);
    return found;
  };
  return { service, calls, call };
}
