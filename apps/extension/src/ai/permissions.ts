import type { BrowserAction } from '@/actions/types';
import { addressSoundsConsequential } from '@/dom/consequences';
import type { Question } from '@/chat/service';

export type AskUser = (question: Question) => Promise<boolean>;

/** What the user agreed to while one message is answered. Nothing carries over to the next one. */
export interface Permissions {
  /** Throws when the user doesn't want RULEX to act on this site. */
  requireSite: (host: string) => Promise<void>;
  /**
   * Throws when the user doesn't want this address opened. An address can carry what RULEX read on
   * one site to another, so those are shown and
   * asked about, even on a site that is already allowed.
   */
  requireAddress: (
    url: URL,
    currentHost: string | null,
    readHosts: Iterable<string>,
  ) => Promise<void>;
  /** Throws when the user doesn't want this step. Asked every time. */
  requireStep: (action: BrowserAction, target: string, host: string) => Promise<void>;
}

export class DeclinedError extends Error {
  constructor() {
    super('The user said no. Don’t try to reach the same goal another way; ask them instead.');
  }
}

const MAX_SHOWN = 300;

export function createPermissions(ask: AskUser): Permissions {
  const sites = new Set<string>();
  const addresses = new Set<string>();
  return {
    requireAddress: async (url, currentHost, readHosts) => {
      const { href, host } = url;
      const saysMore = url.search !== '' || url.hash !== '' || url.pathname !== '/';
      const comesFromElsewhere = [currentHost, ...readHosts].some((other) => other !== host);
      const carriesData = saysMore && comesFromElsewhere;
      const acts = addressSoundsConsequential(url);
      // Opening an address that does something does it again, so that is never remembered.
      if (!acts && (addresses.has(href) || (sites.has(host) && !carriesData))) return;
      const address =
        href.length > MAX_SHOWN
          ? `${href.slice(0, MAX_SHOWN)}… (${String(href.length)} characters in total)`
          : href;
      const warning =
        (carriesData ? ' That site receives everything in this address.' : '') +
        (acts ? ' Opening it may already change something.' : '');
      const allowed = await ask({
        title: `Let RULEX open and act on ${host}?`,
        detail: `Address: ${address}.${warning} RULEX can click and type there until this reply ends, and asks again before steps like buying, sending or deleting.`,
      });
      if (!allowed) throw new DeclinedError();
      sites.add(host);
      addresses.add(href);
    },
    requireSite: async (host) => {
      if (sites.has(host)) return;
      const allowed = await ask({
        title: `Let RULEX act on ${host}?`,
        detail:
          'It can click and type there until this reply ends. It asks again before steps like buying, sending or deleting.',
      });
      if (!allowed) throw new DeclinedError();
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
      if (!allowed) throw new DeclinedError();
    },
  };
}
