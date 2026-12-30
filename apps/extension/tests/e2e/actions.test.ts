import { fileURLToPath } from 'node:url';
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Dialog,
  type Page,
} from '@playwright/test';
import type { browser } from 'wxt/browser';
import type { ActionResult, BrowserAction } from '@/actions/types';
import type { PageSnapshot } from '@/dom/types';
import { ACTION_PAGE, SIMPLE_PAGE } from './pages';

// Real actions in a real browser, sent the way the panel sends them.
declare const chrome: typeof browser;

const EXTENSION_PATH = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const ORDER = 'https://shop.example/order';

let context: BrowserContext;
let panel: Page;
let site: Page;
let tabId: number;

test.beforeEach(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    viewport: null,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--window-size=1300,900',
    ],
  });
  await context.route('http://127.0.0.1:8787/**', (route) => route.abort());
  await context.route('https://*.example/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: route.request().url() === ORDER ? ACTION_PAGE : SIMPLE_PAGE,
    }),
  );
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  panel = await context.newPage();
  await panel.goto(`chrome-extension://${new URL(worker.url()).host}/sidepanel.html`);
  site = await context.newPage();
  await site.goto(ORDER);
  tabId = await panel.evaluate(
    async (url) => (await chrome.tabs.query({})).find((tab) => tab.url === url)?.id ?? -1,
    ORDER,
  );
});

test.afterEach(async () => {
  await context.close();
});

/** The page load that was read last. */
let seen: string | null = null;

function act(action: BrowserAction, approved: string | null = null): Promise<ActionResult> {
  return panel.evaluate(
    async (payload) => {
      const request = { channel: 'rulex', type: 'background/act', payload };
      const reply: { data: ActionResult } = await chrome.runtime.sendMessage(request);
      return reply.data;
    },
    { tabId, host: 'shop.example', document: seen, action, approved },
  );
}

/** Reads the page and returns the reference of the control with this name. */
async function ref(name: string): Promise<string> {
  const page = await panel.evaluate(async (id) => {
    const request = { channel: 'rulex', type: 'content/read-page', payload: null };
    const reply: { data: PageSnapshot } = await chrome.tabs.sendMessage(id, request, {
      frameId: 0,
    });
    return reply.data;
  }, tabId);
  seen = page.document;
  const found = page.nodes.find((node) => node.kind === 'control' && node.name === name);
  if (found?.kind !== 'control') throw new Error(`No control named ${name}`);
  return found.ref;
}
const click = async (name: string, approved: string | null = null, count: 1 | 2 | 3 = 1) =>
  act({ kind: 'click', target: { ref: await ref(name) }, count }, approved);
const log = () => site.evaluate(() => (window as unknown as { log: string[] }).log);
const failed = (part: string) => ({
  status: 'failed',
  message: expect.stringContaining(part) as unknown,
});

test('clicks, scrolls to and hovers over elements like a user', async () => {
  expect(await click('Next')).toMatchObject({ status: 'done', message: 'Clicked button "Next".' });
  expect(await click('Shadow')).toMatchObject({ message: 'Clicked button "Shadow".' });
  expect(await click('Far below')).toMatchObject({ status: 'done' });
  expect(await log()).toEqual(['click next true', 'click host true', 'click far true']);

  await click('Next', null, 2);
  expect((await log()).at(-1)).toBe('dblclick next true');
  const next = await site.locator('#next').boundingBox();
  const point = { x: (next?.x ?? 0) + 5, y: (next?.y ?? 0) + 5 };
  expect(await act({ kind: 'hover', target: point })).toMatchObject({ status: 'done' });
  expect(await site.locator('#next').evaluate((element) => element.matches(':hover'))).toBe(true);

  const before = await site.evaluate(() => scrollY);
  await act({ kind: 'scroll', at: point, direction: 'down', notches: 5 });
  await expect.poll(() => site.evaluate(() => scrollY)).toBe(before + 500);
});

test('never takes an element for one of the page before it', async () => {
  const old = await ref('Next');
  const box = await site.locator('#next').boundingBox();
  const point = { x: (box?.x ?? 0) + 5, y: (box?.y ?? 0) + 5 };
  await site.reload();
  expect(await act({ kind: 'click', target: point, count: 1 })).toEqual(failed('page changed'));
  expect(await act({ kind: 'key', keys: ['Tab'] })).toEqual(failed('page changed'));
  // Reading gives every element of the new page a reference.
  expect(await ref('Next')).not.toBe(old);
  expect(await act({ kind: 'click', target: { ref: old }, count: 1 })).toEqual(failed('stale'));
  expect(await log()).toEqual([]);
});

test('refuses what a user could not click, and asks before consequences', async () => {
  expect(await click('Later')).toEqual(failed('disabled'));
  expect(await click('Behind')).toEqual(failed('covered by area "Cookies"'));
  expect(await act({ kind: 'click', target: { ref: 'e999' }, count: 1 })).toEqual(failed('stale'));
  expect(await click('Buy now')).toEqual({ status: 'needs_approval', target: 'button "Buy now"' });
  expect(await click('Send message')).toMatchObject({ status: 'needs_approval' });
  const card = await site.locator('iframe').boundingBox();
  const inside = { x: (card?.x ?? 0) + 20, y: (card?.y ?? 0) + 20 };
  expect(await act({ kind: 'click', target: inside, count: 1 })).toEqual({
    status: 'needs_approval',
    target: 'embedded page "Card form"',
  });
  expect(await click('Continue')).toEqual(failed('changed under the pointer'));
  const icon = await site.locator('#icon').boundingBox();
  const middle = { x: (icon?.x ?? 0) + 10, y: (icon?.y ?? 0) + 10 };
  expect(await act({ kind: 'click', target: middle, count: 1 })).toEqual({
    status: 'needs_approval',
    target: 'unnamed area',
  });
  // The keyboard is no way around it.
  expect(await act({ kind: 'key', keys: ['Enter'] })).toMatchObject({ status: 'needs_approval' });
  await site.locator('#terms').focus();
  for (const key of ['space', 'Enter']) {
    expect(await act({ kind: 'key', keys: [key] })).toEqual({
      status: 'needs_approval',
      target: 'checkbox "I agree to the terms"',
    });
  }
  expect(await log()).toEqual([]);
  expect(await click('Buy now', 'button "Buy now"')).toMatchObject({ status: 'done' });
  expect(await log()).toEqual(['click buy true']);
});

test('types and presses keys, but never into private fields', async () => {
  await ref('Next');
  expect(await act({ kind: 'type', text: 'x' })).toEqual(failed('No text field'));
  await click('Name');
  await act({ kind: 'key', keys: ['ctrl+a'] });
  expect(await act({ kind: 'type', text: 'Dana é 👋' })).toMatchObject({ status: 'done' });
  await expect(site.getByLabel('Name')).toHaveValue('Dana é 👋');
  await act({ kind: 'key', keys: ['Backspace', 'Home', 'A'] });
  await expect(site.getByLabel('Name')).toHaveValue('ADana é ');

  // Enter would press "Send message" here, but only searches in the search field.
  const enter: BrowserAction = { kind: 'key', keys: ['Enter'] };
  expect(await act(enter)).toEqual({ status: 'needs_approval', target: 'textbox "Name"' });
  await act({ kind: 'key', keys: ['Tab'] });
  expect(await act({ kind: 'type', text: 'secret' })).toEqual(failed('private field'));
  const password = await ref('Password');
  expect(await act({ kind: 'set_value', ref: password, value: 'secret' })).toEqual(
    failed('private field'),
  );
  await expect(site.locator('[name=password]')).toHaveValue('');
  await click('Search');
  expect(await act(enter)).toMatchObject({ status: 'done' });
  expect((await log()).filter((entry) => entry.startsWith('submit'))).toEqual([
    'submit search true',
  ]);
});

test('keeps references and private fields when the page script is added again', async () => {
  const next = await ref('Next');
  const password = await ref('Password');
  await site.locator('[name=password]').evaluate((field) => {
    field.setAttribute('type', 'text');
    field.removeAttribute('name');
    field.closest('label')?.firstChild?.replaceWith('Nickname ');
  });
  await panel.evaluate(
    (id) =>
      chrome.scripting.executeScript({
        target: { tabId: id },
        files: ['/content-scripts/content.js'],
      }),
    tabId,
  );
  expect(await act({ kind: 'click', target: { ref: next }, count: 1 })).toMatchObject({
    status: 'done',
  });
  expect(await act({ kind: 'set_value', ref: password, value: 'x' })).toEqual(
    failed('private field'),
  );
});

test('fills in form fields the way the page expects', async () => {
  const set = async (name: string, value: string | boolean) =>
    act({ kind: 'set_value', ref: await ref(name), value });
  expect(await set('Name', 'Noa')).toMatchObject({
    message: 'Filled in textbox "Name".',
    detail: 'The field now contains "Noa".',
  });
  expect(await set('Gift wrap', true)).toMatchObject({ status: 'done' });
  expect(await set('Colour', 'Red')).toMatchObject({ status: 'done' });
  expect(await set('Colour', 'Green')).toEqual(failed('no option'));
  expect(await set('Next', 'x')).toEqual(failed('isn’t a form field'));
  await expect(site.getByLabel('Name')).toHaveValue('Noa');
  await expect(site.getByLabel('Gift wrap')).toBeChecked();
  await expect(site.getByLabel('Colour')).toHaveValue('r');
  const entries = await log();
  for (const entry of ['input name', 'change name', 'change gift', 'change colour']) {
    expect(entries.some((text) => text.startsWith(entry))).toBe(true);
  }
});

test('opens pages and goes back, but not to local addresses', async () => {
  expect(await click('Second page')).toMatchObject({
    status: 'done',
    title: 'Test site',
    url: 'https://shop.example/second',
  });
  expect(await act({ kind: 'navigate', to: 'back' })).toMatchObject({ status: 'done', url: ORDER });
  expect(await act({ kind: 'navigate', to: 'http://127.0.0.1:8787/' })).toEqual(failed('refused'));
  expect(site.url()).toBe(ORDER);
  expect(await act({ kind: 'navigate', to: 'other.example' })).toMatchObject({
    status: 'done',
    url: 'https://other.example/',
  });
  // Permission was for the shop only.
  expect(await act({ kind: 'type', text: 'x' })).toEqual(failed('another website'));
});

test('notices new tabs and messages that block the page', async () => {
  const next = await ref('Next');
  expect(await click('Preview')).toMatchObject({
    message: expect.stringContaining('opened a new tab'),
  });
  await site.bringToFront();
  const shown: Dialog[] = [];
  site.on('dialog', (dialog) => shown.push(dialog));
  expect(await click('Greet')).toEqual(failed('doesn’t respond'));
  expect(shown).toHaveLength(1);
  await shown[0]?.accept();
  const again: BrowserAction = { kind: 'click', target: { ref: next }, count: 1 };
  expect(await act(again)).toMatchObject({ status: 'done' });
});

test('takes no orders from web pages', async () => {
  const outcome = await panel.evaluate(async (id) => {
    const [injected] = await chrome.scripting.executeScript({
      target: { tabId: id },
      args: [id],
      func: async (own: number) => {
        const action = { kind: 'navigate', to: 'https://other.example/' };
        const payload = { tabId: own, host: 'shop.example', action, approved: null };
        const request = { channel: 'rulex', type: 'background/act', payload };
        try {
          return ((await chrome.runtime.sendMessage(request)) as unknown) ?? 'no answer';
        } catch {
          return 'no answer';
        }
      },
    });
    return injected?.result;
  }, tabId);
  expect(outcome).toBe('no answer');
  expect(site.url()).toBe(ORDER);
});
