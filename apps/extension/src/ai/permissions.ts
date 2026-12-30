import type { BrowserAction } from '@/actions/types';
import type { Question } from '@/chat/service';

export type AskUser = (question: Question) => Promise<boolean>;

/** What the user agreed to while one message is answered. Nothing carries over to the next one. */
export interface Permissions {
  /** Throws when the user doesn't want RULEX to act on this site. */
  requireSite: (host: string) => Promise<void>;
  /**
   * Throws when the user doesn't want this address opened. An address can carry what RULEX read on
   * one site to another, so those are shown and asked about every time.
   */
  requireAddress: (url: URL, currentHost: string | null) => Promise<void>;
  /** Throws when the user doesn't want this step. Asked every time. */
  requireStep: (action: BrowserAction, target: string, host: string) => Promise<void>;
}

const DECLINED =
  'The user said no. Don’t try to reach the same goal another way; ask them instead.';

/** Longer paths could hold more than the name of a page. */
const MAX_PLAIN_PATH = 60;
const MAX_SHOWN = 300;

export function createPermissions(ask: AskUser): Permissions {
  const sites = new Set<string>();
  return {
    requireAddress: async (url, currentHost) => {
      const carriesData =
        url.host !== currentHost &&
        (url.search !== '' || url.hash !== '' || url.pathname.length > MAX_PLAIN_PATH);
      if (sites.has(url.host) && !carriesData) return;
      const { href } = url;
      const address =
        href.length > MAX_SHOWN
          ? `${href.slice(0, MAX_SHOWN)}… (${String(href.length)} characters in total)`
          : href;
      const warning = carriesData ? ' That site receives everything in this address.' : '';
      const allowed = await ask({
        title: `Let RULEX open and act on ${url.host}?`,
        detail: `Address: ${address}.${warning} RULEX can click and type there until this reply ends, and asks again before steps like buying, sending or deleting.`,
      });
      if (!allowed) throw new Error(DECLINED);
      sites.add(url.host);
    },
    requireSite: async (host) => {
      if (sites.has(host)) return;
      const allowed = await ask({
        title: `Let RULEX act on ${host}?`,
        detail:
          'It can click and type there until this reply ends. It asks again before steps like buying, sending or deleting.',
      });
      if (!allowed) throw new Error(DECLINED);
      sites.add(host);
    },
    requireStep: async (action, target, host) => {
      const step =
        action.kind === 'key'
          ? `press ${action.keys.join(', ')} in ${target}`
          : action.kind === 'set_value'
            ? `set ${target} to ${JSON.stringify(action.value)}`
            : `click ${target}`;
      const allowed = await ask({
        title: 'Allow this step?',
        detail: `RULEX wants to ${step} on ${host}. Check the page first: this may be hard to undo.`,
      });
      if (!allowed) throw new Error(DECLINED);
    },
  };
}
