import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { browser } from 'wxt/browser';
import { startFakeClaude } from '../../../server/tests/fake-claude';
import { SHOP_PAGE } from './pages';

// The real extension and the real server; only Claude itself is replaced.
declare const chrome: typeof browser;

const EXTENSION_PATH = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const SERVER_FOLDER = fileURLToPath(new URL('../../../server', import.meta.url));

// The server has one fixed address, so these tests can't run side by side.
test.describe.configure({ mode: 'serial' });

let fake: Awaited<ReturnType<typeof startFakeClaude>>;
let server: ChildProcess | undefined;
let context: BrowserContext;
let panel: Page;
let site: Page;

async function startServer() {
  const child = spawn(process.execPath, ['src/main.ts'], {
    cwd: SERVER_FOLDER,
    env: { ...process.env, ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: fake.url },
  });
  server = child;
  await new Promise<void>((resolve, reject) => {
    let output = '';
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes('Connected to Claude')) resolve();
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('exit', () => {
      reject(new Error(`The server stopped: ${output}`));
    });
  });
}

test.beforeEach(async () => {
  fake = await startFakeClaude();
  await startServer();
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    viewport: null,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--window-size=1300,900',
    ],
  });
  await context.route('https://shop.example/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: SHOP_PAGE }),
  );
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  panel = await context.newPage();
  await panel.goto(`chrome-extension://${new URL(worker.url()).host}/sidepanel.html`);
  site = await context.newPage();
  await site.goto('https://shop.example/shop');
});

test.afterEach(async () => {
  await context.close();
  server?.kill();
  await fake.close();
});

/** Sends without bringing the panel's tab forward, so the shop stays the active tab. */
async function send(text: string) {
  await panel.getByRole('textbox', { name: 'Message RULEX' }).evaluate((element, value) => {
    const input = element as HTMLTextAreaElement;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
      input,
      value,
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, text);
  await panel.getByRole('button', { name: 'Send' }).evaluate((button) => {
    (button as HTMLButtonElement).click();
  });
}

const tool = (id: string, name: string, input: object) => ({
  type: 'tool_use',
  id,
  name,
  toolset_name: 'browser',
  input,
});

test('answers by reading and looking at the page', async () => {
  await expect(panel.getByTestId('agent-status')).toHaveAttribute('data-state', 'ready');
  fake.plan(
    {
      stopReason: 'tool_use',
      content: [tool('t1', 'read_page', { filter: 'all' }), tool('t2', 'screenshot', {})],
    },
    { content: [{ type: 'text', text: 'This shop sells lamps.' }] },
  );
  await send('What is this page?');
  await expect(panel.getByRole('log')).toContainText('This shop sells lamps.', { timeout: 15_000 });

  const messages = fake.requests[1]?.body.messages as { content: unknown }[];
  const results = messages.at(-1)?.content as { is_error: boolean; content: object[] }[];
  expect(results.map(({ is_error }) => is_error)).toEqual([false, false]);
  const expectedTab = expect.objectContaining({ url: 'https://shop.example/shop' }) as object;
  expect(results[0]?.content.at(-1)).toEqual({ type: 'browser_state', tabs: [expectedTab] });
  expect(results[1]?.content[0]).toMatchObject({
    type: 'image',
    source: { media_type: 'image/webp' },
  });
  // Neither the page nor the picture ends up on disk.
  const saved = await panel.evaluate(async () => JSON.stringify(await chrome.storage.local.get()));
  expect(saved).toContain('This shop sells lamps.');
  expect(saved).not.toContain('tool_result');
});

test('stops Claude when the user presses stop, and keeps what was written', async () => {
  fake.plan({ content: [{ type: 'text', text: 'Once upon a time' }], hang: true });
  await send('Tell me a story');
  await expect(panel.getByRole('log')).toContainText('Once upon a time');
  await panel.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(fake.closedEarly).toBe(1);
  await expect(panel.getByTestId('agent-status')).toHaveAttribute('data-state', 'ready');
  await expect(panel.getByRole('log')).toContainText('Once upon a time');
});

test('refuses websites, and recovers when the server comes back', async () => {
  const outcome = await site.evaluate(() =>
    fetch('http://127.0.0.1:8787/v1/reply', {
      method: 'POST',
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }] }),
    }).then(
      () => 'readable',
      () => 'blocked',
    ),
  );
  expect(outcome).toBe('blocked');
  expect(fake.requests).toHaveLength(0);

  server?.kill();
  await send('Hello?');
  await expect(panel.getByTestId('agent-status')).toHaveAttribute('data-state', 'offline');
  await expect(panel.getByRole('main')).toContainText('npm run server');

  await startServer();
  fake.plan({ content: [{ type: 'text', text: 'Back again' }] });
  await panel.getByRole('button', { name: 'Try again' }).click();
  await expect(panel.getByRole('log')).toContainText('Back again');
});
