import type { ContentBlock } from '@rulex/protocol';
import type { BrowserTab, PageReading, TabGateway } from '@/context/browser-context';
import { readTab } from '@/context/read-tab';
import { isRecord } from '@/guards';
import type { Result } from '@/messaging/protocol';
import type { CaptureResult } from '@/screenshot/types';
import { formatPage, formatText, type PageFilter } from './format-page';

/** Content for a successful `tool_result`. */
export type ToolOutput = ContentBlock[];

/** The tab a request is about. It stays the same when the user switches tabs meanwhile. */
export interface PageTools {
  /** Rejects with an explanation for Claude when the tool can't do its work. */
  run: (tool: string, input: unknown) => Promise<ToolOutput>;
}

export type OpenPage = () => Promise<PageTools>;

interface PageToolsDeps {
  tabs: Pick<TabGateway, 'getActiveTab' | 'getTab' | 'send' | 'inject'>;
  capture: (tabId: number) => Promise<Result<CaptureResult>>;
}

const FILTERS: Record<string, PageFilter> = { interactive: 'interactive', all: 'all' };
/** Pages are often still loading, or replaced by a redirect, when Claude first looks. */
const ATTEMPTS = 10;
const RETRY_MS = 1000;

export function createPageTools({ tabs, capture }: PageToolsDeps): OpenPage {
  return async () => {
    const opened = await tabs.getActiveTab().catch(() => null);

    const currentTab = async (): Promise<BrowserTab> => {
      const tab = opened && (await tabs.getTab(opened.id));
      if (!tab) throw new Error('The tab this chat was about is closed.');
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
            return withTab(text(formatPage(page, filter)), opened, page);
          }
          case 'get_page_text': {
            const page = await read();
            return withTab(text(formatText(page)), opened, page);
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
            const { mediaType, data } = result.screenshot;
            const source = { type: 'base64', media_type: mediaType, data };
            return withTab(
              [{ type: 'image', source }, ...text('The part of the page that is on screen.')],
              opened,
              result.screenshot,
            );
          }
          default:
            throw new Error(`${tool} is not available. RULEX can only look at the page.`);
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
