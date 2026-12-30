import type { BrowserTab } from '@/context/browser-context';
import { redactUrl } from '@/dom/sensitive';
import { isRecord } from '@/guards';
import { errorMessage } from '@/messaging/errors';
import { isLocalAddress, parseAddress } from './address';
import { parseKey } from './keys';
import type {
  ActionRequest,
  ActionResult,
  Point,
  SetValueRequest,
  TargetQuestion,
  TargetReport,
} from './types';

/** What the engine needs from Chrome, so it can be tested without a browser. */
export interface ActionDeps {
  getTab: (tabId: number) => Promise<BrowserTab | null>;
  /** Makes sure the content script is there; throws when the page can't be used. */
  connect: (tab: BrowserTab) => Promise<void>;
  inspect: (tabId: number, question: TargetQuestion) => Promise<TargetReport>;
  setValue: (tabId: number, request: SetValueRequest) => Promise<string>;
  /** Sends a debugger command. */
  send: (tabId: number, method: string, params?: Record<string, unknown>) => Promise<unknown>;
  open: (tabId: number, to: 'back' | 'forward' | 'reload' | URL) => Promise<void>;
  /** Counts the tabs a page opens until the returned function is called. */
  watchNewTabs: (tabId: number) => () => number;
  wait: (ms: number) => Promise<void>;
}

export interface ActionEngine {
  act: (request: ActionRequest) => Promise<ActionResult>;
}

const NOTCH_PIXELS = 100;
const COMMAND_TIMEOUT_MS = 5000;
/** Time for a click to start loading another page. */
const REACTION_MS = 300;
const POLL_MS = 200;
const MAX_LOADING_MS = 15_000;

/** Carries out one action, after checking that it is still the one the user allowed. */
export function createActionEngine(deps: ActionDeps): ActionEngine {
  /** The last action of each tab; the next one waits for it. */
  const queue = new Map<number, Promise<unknown>>();

  /** Fails when the tab is gone or shows a site the user didn't allow. */
  const checkTab = async ({ tabId, host }: ActionRequest): Promise<BrowserTab> => {
    const tab = await deps.getTab(tabId);
    if (!tab) throw new Error('The tab is closed.');
    if (hostOf(tab.url) !== host) {
      throw new Error('The tab moved to another website in the meantime. Look at it again first.');
    }
    return tab;
  };

  const send = (tabId: number, method: string, params: Record<string, unknown>) =>
    Promise.race([
      deps.send(tabId, method, params),
      deps.wait(COMMAND_TIMEOUT_MS).then(() => {
        throw new Error(
          'The page doesn’t respond. It may be showing a message the user has to answer first.',
        );
      }),
    ]);

  const mouse = (tabId: number, type: string, { x, y }: Point, extra = {}) =>
    send(tabId, 'Input.dispatchMouseEvent', { type, x, y, ...extra });

  const middle = async (tabId: number): Promise<Point> => {
    const metrics = await send(tabId, 'Page.getLayoutMetrics', {});
    const view = isRecord(metrics) ? metrics.cssVisualViewport : null;
    const { clientWidth, clientHeight } = isRecord(view) ? view : {};
    if (typeof clientWidth !== 'number' || typeof clientHeight !== 'number') {
      throw new Error('The size of the page is unknown.');
    }
    return { x: clientWidth / 2, y: clientHeight / 2 };
  };

  /** Returns the description, or a result when the action must not go on. */
  const inspect = async (
    request: ActionRequest,
    question: TargetQuestion,
  ): Promise<{ report: TargetReport } | { stop: ActionResult }> => {
    const report = await deps.inspect(request.tabId, question);
    if (report.document !== request.document || report.host !== request.host) {
      return { stop: failed('The page changed. Look at it again.') };
    }
    if (report.refusal) {
      return { stop: failed(`Can’t use ${report.description}. ${report.refusal}`) };
    }
    // The agreement covers exactly this target; a page can't swap it for another one.
    if (report.consequential && request.approved !== report.description) {
      return { stop: { status: 'needs_approval', target: report.description } };
    }
    return { report };
  };

  const perform = async (
    request: ActionRequest,
  ): Promise<string | { message: string; detail: string } | ActionResult> => {
    const { tabId, action } = request;
    switch (action.kind) {
      case 'navigate': {
        const to = isHistoryStep(action.to) ? action.to : parseAddress(action.to);
        await deps.open(tabId, to);
        return typeof to === 'string' ? `Went ${to}.` : `Opened ${redactUrl(to.href)}.`;
      }
      case 'click':
      case 'hover': {
        const found = await inspect(request, { use: action.kind, target: action.target });
        if ('stop' in found) return found.stop;
        const { point, description } = found.report;
        if (!point) throw new Error(`There is no place to click on ${description}.`);
        await checkTab(request);
        await mouse(tabId, 'mouseMoved', point);
        if (action.kind === 'hover') return `The pointer is over ${description}.`;
        for (let clickCount = 1; clickCount <= action.count; clickCount++) {
          // The page may have put something else under the pointer in the meantime.
          const again = await inspect(request, { use: 'click', target: point });
          if ('stop' in again || again.report.description !== description) {
            const before = clickCount > 1 ? `Clicked ${String(clickCount - 1)} times. ` : '';
            return failed(`${before}The page changed under the pointer. Look at it again.`);
          }
          await checkTab(request);
          const click = { button: 'left', clickCount };
          await mouse(tabId, 'mousePressed', point, { ...click, buttons: 1 });
          await mouse(tabId, 'mouseReleased', point, click);
        }
        return `Clicked ${description}.`;
      }
      case 'scroll_to': {
        const question = { use: 'hover', target: { ref: action.ref } } as const;
        const found = await inspect(request, question);
        return 'stop' in found ? found.stop : `${found.report.description} is on screen.`;
      }
      case 'scroll': {
        const notches = Math.min(Math.max(Math.round(action.notches), 1), 10);
        const distance = notches * NOTCH_PIXELS;
        const sign = action.direction === 'up' || action.direction === 'left' ? -1 : 1;
        const sideways = action.direction === 'left' || action.direction === 'right';
        const at = action.at ?? (await middle(tabId));
        await checkTab(request);
        await mouse(tabId, 'mouseWheel', at, {
          deltaX: sideways ? sign * distance : 0,
          deltaY: sideways ? 0 : sign * distance,
        });
        return `Scrolled ${action.direction}.`;
      }
      case 'type': {
        const found = await inspect(request, { use: 'type' });
        if ('stop' in found) return found.stop;
        await checkTab(request);
        await send(tabId, 'Input.insertText', { text: action.text });
        return `Typed into ${found.report.description}.`;
      }
      case 'key': {
        // All of them first, so a mistake in the last one doesn't leave the work half done.
        const presses = action.keys.map(parseKey);
        for (const [index, press] of presses.entries()) {
          const found = await inspect(request, { use: 'key', key: press.key });
          if ('stop' in found) {
            if (index === 0) return found.stop;
            const reason =
              found.stop.status === 'failed'
                ? found.stop.message
                : 'The next one needs the user’s permission, so press it in a call of its own.';
            return failed(`Pressed only the first ${String(index)} keys. ${reason}`);
          }
          await checkTab(request);
          const { key, code, keyCode, modifiers, text } = press;
          const event = { key, code, modifiers, windowsVirtualKeyCode: keyCode };
          await send(tabId, 'Input.dispatchKeyEvent', {
            type: text ? 'keyDown' : 'rawKeyDown',
            ...event,
            ...(text ? { text } : {}),
          });
          await send(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', ...event });
        }
        return `Pressed ${action.keys.join(', ')}.`;
      }
      case 'set_value': {
        const { ref, value } = action;
        const found = await inspect(request, { use: 'set_value', target: { ref } });
        if ('stop' in found) return found.stop;
        await checkTab(request);
        const detail = await deps.setValue(tabId, { ref, value });
        return { message: `Filled in ${found.report.description}.`, detail };
      }
    }
  };

  /** Waits while the page loads, and returns the tab as it is then. */
  const settle = async (tabId: number): Promise<BrowserTab> => {
    await deps.wait(REACTION_MS);
    for (let waited = 0; ; waited += POLL_MS) {
      const tab = await deps.getTab(tabId);
      if (!tab) throw new Error('The action closed the tab.');
      if (!tab.loading || waited >= MAX_LOADING_MS) return tab;
      await deps.wait(POLL_MS);
    }
  };

  /** True when the step ended on a local page other than one the user had open already. */
  const ledToLocalPage = ({ url }: BrowserTab, { host }: ActionRequest) =>
    isLocalAddress(url) && hostOf(url) !== host;

  const leave = async (request: ActionRequest) => {
    try {
      await deps.open(request.tabId, 'back');
      if (!ledToLocalPage(await settle(request.tabId), request)) return;
    } catch {
      // There is nothing to go back to.
    }
    await deps.open(request.tabId, new URL('about:blank'));
  };

  const run = async (request: ActionRequest): Promise<ActionResult> => {
    const stopWatching = deps.watchNewTabs(request.tabId);
    try {
      const tab = await checkTab(request);
      if (request.action.kind !== 'navigate') {
        await deps.connect(tab);
        // Pages behave as if they are in front, also while the user looks at another tab.
        await send(request.tabId, 'Emulation.setFocusEmulationEnabled', { enabled: true });
      }
      const outcome = await perform(request);
      if (typeof outcome !== 'string' && 'status' in outcome) return outcome;

      const after = await settle(request.tabId);
      if (ledToLocalPage(after, request)) {
        await leave(request);
        return failed('This led to the local network, so RULEX left that page again.');
      }
      const newTabs = stopWatching();
      const { message, detail } = typeof outcome === 'string' ? { message: outcome } : outcome;
      const notes = [message];
      if (after.loading) notes.push('The page is still loading.');
      if (newTabs > 0) notes.push('This opened a new tab, which RULEX can’t use yet.');
      return {
        status: 'done',
        message: notes.join(' '),
        ...(detail === undefined ? {} : { detail }),
        url: redactUrl(after.url ?? ''),
        title: after.title ?? '',
      };
    } catch (error) {
      return failed(errorMessage(error));
    } finally {
      stopWatching();
    }
  };

  return {
    act: (request) => {
      const previous = queue.get(request.tabId) ?? Promise.resolve();
      const result = previous.then(() => run(request));
      queue.set(request.tabId, result);
      void result.then(() => {
        if (queue.get(request.tabId) === result) queue.delete(request.tabId);
      });
      return result;
    },
  };
}

export function hostOf(url: string | null): string | null {
  if (url === null || !URL.canParse(url)) return null;
  const { protocol, host } = new URL(url);
  return protocol === 'http:' || protocol === 'https:' ? host : null;
}

export function isHistoryStep(to: string): to is 'back' | 'forward' | 'reload' {
  return to === 'back' || to === 'forward' || to === 'reload';
}

function failed(message: string): ActionResult {
  return { status: 'failed', message };
}
