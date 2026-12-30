/** `newValue` is absent when the key was removed. */
export type StorageChanges = Record<string, { newValue?: unknown }>;

/** The part of extension storage RULEX uses, so modules can be tested without a browser. */
export interface KeyValueArea {
  getAll: () => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
  remove: (keys: string[]) => Promise<void>;
  onChange: (listener: (changes: StorageChanges) => void) => () => void;
}
