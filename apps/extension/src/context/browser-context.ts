import type { PageSnapshot } from '@/dom/types';
import { errorMessage } from '@/messaging/errors';
import type { RulexRequest } from '@/messaging/protocol';
import { createStore, type ReadableStore } from '@/store';
import { connectToPage } from './connect';
import { CHANGED, readTab } from './read-tab';

export interface BrowserTab {
  id: number;
  windowId: number;
  /** Null when Chrome does not share the address, as on its own pages. */
  url: string | null;
  title: string | null;
  loading: boolean;
}

/** The Chrome calls the context needs, so it can be tested without a browser. */
export interface TabGateway {
  getActiveTab: () => Promise<BrowserTab | null>;
  /** Null when the tab no longer exists. */
  getTab: (tabId: number) => Promise<BrowserTab | null>;
  send: (tabId: number, request: RulexRequest) => Promise<unknown>;
  /** Adds the content script; rejects on pages Chrome protects. */
  inject: (tabId: number) => Promise<void>;
  /** Reports tab switches, navigation and loading. */
  onChange: (listener: () => void) => () => void;
}

export type ContextState =
  | { status: 'loading'; tab: BrowserTab | null }
  | { status: 'available'; tab: BrowserTab }
  | { status: 'restricted'; tab: BrowserTab | null }
  | { status: 'error'; tab: BrowserTab | null; message: string };

export type PageReading =
  | { ok: true; page: PageSnapshot; tab: BrowserTab }
  | { ok: false; reason: 'restricted' | 'loading' | 'changed' | 'failed'; message: string };

export interface BrowserContext extends ReadableStore<ContextState> {
  /** Follows the active tab until the returned function is called. */
  start: () => () => void;
  refresh: () => Promise<ContextState>;
  readPage: () => Promise<PageReading>;
}

const LOADING_RECHECK_MS = 1000;

export function createBrowserContext(gateway: TabGateway): BrowserContext {
  const store = createStore<ContextState>({ status: 'loading', tab: null });
  let latest = 0;
  let following = false;
  let recheck: ReturnType<typeof setTimeout> | undefined;

  const inspect = async (): Promise<ContextState> => {
    let tab: BrowserTab | null = null;
    try {
      tab = await gateway.getActiveTab();
      if (!tab) return { status: 'restricted', tab };

      return { ...(await connectToPage(gateway, tab)), tab };
    } catch (error) {
      return { status: 'error', tab, message: errorMessage(error) };
    }
  };

  const refresh = async (): Promise<ContextState> => {
    const current = ++latest;
    const state = await inspect();
    // A slower, older check must not overwrite a newer answer.
    if (current === latest) {
      store.setState(state);
      clearTimeout(recheck);
      // Some pages are usable long before they finish loading, and some never finish.
      if (following && state.status === 'loading') {
        recheck = setTimeout(() => void refresh(), LOADING_RECHECK_MS);
      }
    }
    return state;
  };

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    refresh,
    start: () => {
      following = true;
      const unsubscribe = gateway.onChange(() => void refresh());
      void refresh();
      return () => {
        following = false;
        clearTimeout(recheck);
        unsubscribe();
      };
    },
    readPage: async () => {
      const { tab } = await refresh();
      const reading = await readTab(gateway, tab);
      if (!reading.ok) return reading;
      const active = await gateway.getActiveTab().catch(() => null);
      return active?.id === tab?.id ? reading : CHANGED;
    },
  };
}
