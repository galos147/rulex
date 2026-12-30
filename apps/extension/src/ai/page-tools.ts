import type { ContentBlock } from '@rulex/protocol';
import { isLocalAddress, parseAddress } from '@/actions/address';
import { hostOf, isHistoryStep } from '@/actions/engine';
import type { ActionRequest, ActionResult, BrowserAction, Point } from '@/actions/types';
import type { BrowserTab, PageReading, TabGateway } from '@/context/browser-context';
import { readTab } from '@/context/read-tab';
import { isRecord } from '@/guards';
import type { Result } from '@/messaging/protocol';
import { toViewportPoint } from '@/screenshot/image-size';
import type { CaptureResult, Screenshot } from '@/screenshot/types';
import { formatPage, formatText, type PageFilter } from './format-page';
import { parseAction } from './parse-action';
import { createPermissions, type AskUser } from './permissions';

/** Content for a successful `tool_result`. */
export type ToolOutput = ContentBlock[];

/** The tab a request is about. It stays the same when the user switches tabs meanwhile. */
export interface PageTools {
  /** Rejects with an explanation for Claude when the tool can't do its work. */
  run: (tool: string, input: unknown) => Promise<ToolOutput>;
}

export type OpenPage = (options: {
  ask: AskUser;
  signal: AbortSignal;
  /** The chat has earlier messages, which may hold what was read on any site. */
  continued: boolean;
}) => Promise<PageTools>;

interface PageToolsDeps {
  tabs: Pick<TabGateway, 'getActiveTab' | 'getTab' | 'send' | 'inject'>;
  capture: (tabId: number) => Promise<Result<CaptureResult>>;
  act: (request: ActionRequest) => Promise<Result<ActionResult>>;
}

const FILTERS: Record<string, PageFilter> = { interactive: 'interactive', all: 'all' };
/** Pages are often still loading, or replaced by a redirect, when Claude first looks. */
const ATTEMPTS = 10;
const RETRY_MS = 1000;

export function createPageTools({ tabs, capture, act }: PageToolsDeps): OpenPage {
  return async ({ ask, signal, continued }) => {
    const permissions = createPermissions(ask);
    /** Claude's positions refer to the last image it saw. */
    let lastShot: Screenshot | null = null;
    const opened = await tabs.getActiveTab().catch(() => null);

    /** A website may not lead RULEX into the local network. The user's own local page is fine. */
    const refuseLocal = (url: string | null) => {
      if (isLocalAddress(url) && hostOf(url) !== hostOf(opened?.url ?? null)) {
        throw new Error('This page is on the local network, which RULEX doesn’t use.');
      }
    };

    /** Sites Claude has seen something of, which it could pass on. */
    const readHosts = new Set<string>(continued ? ['earlier messages'] : []);
    const show = (output: ToolOutput, page: { title: string; url: string }) => {
      refuseLocal(page.url);
      const host = hostOf(page.url);
      if (host !== null) readHosts.add(host);
      return withTab(output, opened, page);
    };

    const currentTab = async ({ leaving } = { leaving: false }): Promise<BrowserTab> => {
      const tab = opened && (await tabs.getTab(opened.id));
      if (!tab) throw new Error('The tab this chat was about is closed.');
      if (!leaving) refuseLocal(tab.url);
      return tab;
    };

    const read = async () => {
      const reading = await patiently(
        async () => readTab(tabs, await currentTab()),
        (result: PageReading) => !result.ok && isTemporary(result.reason),
      );
      if (!reading.ok) throw new Error(reading.message);
      return reading.page;
    };

    const toPage = (point: Point): Point => {
      if (!lastShot) throw new Error('Take a screenshot first, or use a reference from read_page.');
      const place = toViewportPoint(lastShot, point);
      if (!place) throw new Error('That position is outside the screenshot.');
      return place;
    };

    const perform = async (action: BrowserAction): Promise<ToolOutput> => {
      const { id, url } = await currentTab({ leaving: action.kind === 'navigate' });
      const host = hostOf(url);
      if (action.kind === 'navigate' && !isHistoryStep(action.to)) {
        await permissions.requireAddress(parseAddress(action.to), host, readHosts);
      } else {
        if (host === null) throw new Error('RULEX can only act on regular websites.');
        await permissions.requireSite(host);
      }

      let approved: string | null = null;
      for (;;) {
        // Stopping also answers an open question, so nothing may happen after it.
        signal.throwIfAborted();
        const reply = await act({ tabId: id, host, action, approved });
        if (!reply.ok) throw new Error(reply.error.message);
        const result = reply.data;
        if (result.status === 'failed') throw new Error(result.message);
        if (result.status === 'done') {
          if (action.kind === 'navigate') lastShot = null;
          return show(text(result.message), result);
        }
        await permissions.requireStep(action, result.target, host ?? 'this page');
        approved = result.target;
      }
    };

    return {
      run: async (tool, input) => {
        const options = isRecord(input) ? input : {};
        if (options.tab_id !== undefined && options.tab_id !== String(opened?.id)) {
          throw new Error('Only the tab the user had open can be used.');
        }
        switch (tool) {
          case 'read_page': {
            if (options.ref !== undefined) {
              throw new Error('Reading a single element is not supported. Read the page instead.');
            }
            const page = await read();
            const filter = FILTERS[String(options.filter)] ?? 'visible';
            return show(text(formatPage(page, filter)), page);
          }
          case 'get_page_text': {
            const page = await read();
            return show(text(formatText(page)), page);
          }
          case 'screenshot': {
            const { id } = await currentTab();
            const result = await patiently(
              async () => {
                const reply = await capture(id);
                if (!reply.ok) throw new Error(reply.error.message);
                return reply.data;
              },
              (shot) => !shot.ok && isTemporary(shot.reason),
            );
            if (!result.ok) throw new Error(result.message);
            lastShot = result.screenshot;
            const { mediaType, data } = result.screenshot;
            const source = { type: 'base64', media_type: mediaType, data };
            return show(
              [{ type: 'image', source }, ...text('The part of the page that is on screen.')],
              result.screenshot,
            );
          }
          case 'wait': {
            const seconds = Math.min(Math.max(Number(options.duration) || 1, 0), 30);
            await pause(seconds * 1000, signal);
            return text(`Waited ${String(seconds)} seconds.`);
          }
          default: {
            const action = parseAction(tool, options, toPage);
            if (!action) throw new Error(`${tool} is not available in RULEX.`);
            return perform(action);
          }
        }
      },
    };
  };
}

const isTemporary = (reason: string) => reason === 'loading' || reason === 'changed';

async function patiently<T>(attempt: () => Promise<T>, shouldRetry: (result: T) => boolean) {
  let result = await attempt();
  for (let tries = 1; tries < ATTEMPTS && shouldRetry(result); tries++) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    result = await attempt();
  }
  return result;
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('Stopped.'));
    });
  });
}

const text = (value: string): ToolOutput => [{ type: 'text', text: value }];

/** Tells Claude which page it is looking at. */
function withTab(
  output: ToolOutput,
  tab: BrowserTab | null,
  page: { title: string; url: string },
): ToolOutput {
  const entry = {
    tab_id: String(tab?.id),
    title: oneLine(page.title, 200),
    url: oneLine(page.url, 2000),
    active: true,
  };
  return [...output, { type: 'browser_state', tabs: [entry] }];
}

/** The API refuses control characters and line separators here. */
function oneLine(value: string, length: number): string {
  return value.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').slice(0, length);
}
