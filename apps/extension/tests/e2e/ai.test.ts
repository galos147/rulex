import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { browser } from 'wxt/browser';
import { call, startFakeChat } from '../../../server/tests/fake-chat';
import { startFakeClaude } from '../../../server/tests/fake-claude';
import { ACTION_PAGE, BASKET_PAGE, SHOP_PAGE, TASK_PAGE } from './pages';

// The real extension and the real server; only Claude itself is replaced.
declare const chrome: typeof browser;

const EXTENSION_PATH = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const SERVER_FOLDER = fileURLToPath(new URL('../../../server', import.meta.url));

// The server has one fixed address, so these tests can't run side by side.
test.describe.configure({ mode: 'serial' });

const PAGES: Record<string, string> = {
  '/order': ACTION_PAGE,
  '/task': TASK_PAGE,
  '/basket': BASKET_PAGE,
};

let fake: Awaited<ReturnType<typeof startFakeClaude>>;
let server: ChildProcess | undefined;
let context: BrowserContext;
let panel: Page;
let site: Page;

async function startServer(settings = {}, connected = 'Connected to Claude') {
  const child = spawn(process.execPath, ['src/main.ts'], {
    cwd: SERVER_FOLDER,
    env: {
      ...process.env,
      ANTHROPIC_API_KEY: 'test-key',
      ANTHROPIC_BASE_URL: fake.url,
      ...settings,
    },
  });
  server = child;
  await new Promise<void>((resolve, reject) => {
    let output = '';
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes(connected)) resolve();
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
    route.fulfill({
      contentType: 'text/html',
      body: PAGES[new URL(route.request().url()).pathname] ?? SHOP_PAGE,
    }),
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

const tool = (id: string, name: string, input: object): Record<string, unknown> => ({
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

const press = (name: string) =>
  panel.getByRole('button', { name, exact: true }).evaluate((button) => {
    (button as HTMLButtonElement).click();
  });
const log = () => site.evaluate(() => (window as unknown as { log: string[] }).log);
const lastResults = () => {
  const messages = fake.requests.at(-1)?.body.messages as { content: unknown }[];
  return messages.at(-1)?.content as { is_error: boolean; content: unknown }[];
};

test('acts on the page after the user agrees, and buys nothing without a yes', async () => {
  const use = (...content: Record<string, unknown>[]) => ({ stopReason: 'tool_use', content });
  const say = (text: string) => ({ content: [{ type: 'text', text }] });
  const ref = (name: string) => {
    const [reading] = lastResults();
    const { text } = (reading?.content as { text: string }[])[0] ?? { text: '' };
    return { type: 'ref', ref: new RegExp(`"${name}" \\[(e\\d+)\\]`).exec(text)?.[1] };
  };
  await expect(panel.getByTestId('agent-status')).toHaveAttribute('data-state', 'ready');
  fake.plan(
    use(tool('t1', 'navigate', { url: 'shop.example/order' })),
    use(tool('t2', 'read_page', {})),
    say('Read.'),
  );
  await send('Open the order page');
  const card = panel.getByRole('group', { name: /^Let RULEX (open and )?act on shop.example/ });
  await expect(card).toBeVisible();
  await expect(panel.getByTestId('agent-status')).toHaveAttribute('data-state', 'asking');
  expect(site.url()).toBe('https://shop.example/shop');
  await press('Allow');
  await expect(panel.getByRole('log')).toContainText('Read.', { timeout: 15_000 });
  expect(site.url()).toBe('https://shop.example/order');

  const buy = ref('Buy now');
  const name = ref('Name');
  fake.plan(
    use(
      tool('t2b', 'read_page', {}),
      tool('t3', 'left_click', { target: name }),
      tool('t4', 'key', { text: 'ctrl+a' }),
      tool('t5', 'type', { text: 'שלום Dana' }),
    ),
    use(tool('t6', 'left_click', { target: buy }), tool('t7', 'left_click', { target: name })),
    say('You said no.'),
  );
  await send('Fill in the name and buy it');
  await expect(card).toBeVisible();
  await press('Allow');
  const step = panel.getByRole('group', { name: 'Allow this step?' });
  await expect(step).toContainText('click button "Buy now" on shop.example', { timeout: 15_000 });
  await expect(site.getByLabel('Name')).toHaveValue('שלום Dana');
  await press('Don’t allow');
  await expect(panel.getByRole('log')).toContainText('You said no.');
  expect(await log()).not.toContain('click buy true');
  expect(lastResults().map(({ content }) => content)).toEqual([
    expect.stringContaining('The user said no'),
    'Not executed: an earlier action in this turn failed.',
  ]);

  fake.plan(
    use(tool('t7b', 'read_page', {}), tool('t8', 'left_click', { target: buy })),
    say('Bought.'),
    // The page shows nothing after this click, so RULEX sends the model back to look.
    use(tool('t9', 'read_page', {})),
    say('The page doesn’t show whether it worked.'),
  );
  await send('Buy it');
  await expect(card).toBeVisible();
  await press('Allow');
  await expect(step).toBeVisible();
  await press('Allow');
  await expect(panel.getByRole('log')).toContainText('doesn’t show whether', { timeout: 15_000 });
  expect((await log()).filter((entry) => entry === 'click buy true')).toHaveLength(1);
});

test('works with a model from another service, without contacting Claude', async () => {
  const chat = await startFakeChat();
  try {
    const stopped = new Promise((resolve) => server?.once('exit', resolve));
    server?.kill();
    await stopped;
    await startServer(
      { RULEX_MODEL_URL: chat.url, RULEX_MODEL_NAME: 'granite', RULEX_MODEL_TOKEN: 'token' },
      'Connected to granite',
    );
    await site.goto('https://shop.example/order');
    const lastRequest = () => chat.requests.at(-1)?.messages ?? [];
    const use = (...calls: [string, object][]) => ({
      deltas: calls.map(([name, input], index) =>
        call(index, `${name}-${String(index)}`, name, JSON.stringify(input)),
      ),
      finish: 'tool_calls',
    });
    chat.plan(use(['read_page', {}], ['screenshot', {}]), { deltas: [{ content: 'Read.' }] });
    await send('What is this page?');
    await expect(panel.getByRole('log')).toContainText('Read.', { timeout: 15_000 });
    const [, , , reading, , picture] = lastRequest();
    expect(JSON.stringify(picture)).toContain('data:image/webp;base64,');

    const ref = (pattern: RegExp) => pattern.exec(String(reading?.content))?.[1];
    chat.plan(
      use(
        ['read_page', {}],
        ['form_input', { ref: ref(/"Name" \[(e\d+)\]/), value: 'Dana' }],
        ['form_input', { ref: ref(/"Gift wrap" \[(e\d+)\]/), value: 'true' }],
        ['left_click', { ref: ref(/"Next" \[(e\d+)\]/) }],
        ['scroll', { scroll_direction: 'down' }],
      ),
      { deltas: [{ content: 'Filled in.' }] },
    );
    await send('Fill it in');
    await expect(
      panel.getByRole('group', { name: 'Let RULEX act on shop.example?' }),
    ).toBeVisible();
    await press('Allow');
    await expect(panel.getByRole('log')).toContainText('Filled in.', { timeout: 15_000 });
    await expect(site.getByLabel('Name')).toHaveValue('Dana');
    await expect(site.getByLabel('Gift wrap')).toBeChecked();
    expect(await log()).toContain('click next true');
    expect(await site.evaluate(() => scrollY)).toBeGreaterThan(0);
    expect(fake.requests).toHaveLength(0);
  } finally {
    await chat.close();
  }
});

test('works through a task on several pages, sees each result, and goes on after an error', async () => {
  const use = (...content: Record<string, unknown>[]) => ({ stopReason: 'tool_use', content });
  const say = (text: string) => ({ content: [{ type: 'text', text }] });
  const resultText = (index: number) => {
    const { content } = lastResults()[index] ?? {};
    return Array.isArray(content) ? (content as { type: string; text?: string }[]) : [];
  };
  await site.goto('https://shop.example/task');
  fake.plan(use(tool('a', 'read_page', {})), say('Ready.'));
  await send('What is here?');
  await expect(panel.getByRole('log')).toContainText('Ready.', { timeout: 15_000 });
  const refs: Record<string, object> = Object.fromEntries(
    [...(resultText(0)[0]?.text ?? '').matchAll(/"([^"]+)" \[(e\d+)\]/g)].map(
      ([, name = '', ref]): [string, object] => [name, { target: { type: 'ref', ref } }],
    ),
  );

  // First a step that changes the page late, then a server that fails twice, then a new page.
  const overloaded = { error: { status: 529, type: 'overloaded_error', message: 'busy' } };
  fake.plan(
    use(tool('a2', 'read_page', {}), tool('b', 'left_click', refs['Add lamp'] ?? {})),
    overloaded,
    use(
      tool('c', 'left_click', refs['Go to basket'] ?? {}),
      tool('d', 'left_click', refs['Add lamp'] ?? {}),
    ),
    { error: { status: 500, type: 'api_error', message: 'oops' } },
  );
  await send('Put a lamp in the basket and open the basket');
  await expect(panel.getByRole('group', { name: /^Let RULEX act on/ })).toBeVisible();
  await press('Allow');
  await expect(panel.getByRole('button', { name: 'Continue' })).toBeVisible({ timeout: 25_000 });
  expect(site.url()).toBe('https://shop.example/basket');

  // What the model was told: requests 0 and 1 belong to the first message.
  const told = (request: number) => {
    const messages = fake.requests[request]?.body.messages as { content: unknown }[];
    return messages.at(-1)?.content as { content: { type: string; text?: string }[] | string }[];
  };
  const afterAdding = told(3)[1]?.content as { type: string; text?: string }[];
  expect(afterAdding[0]?.text).toContain('+ text "1 lamp in the basket"');
  expect(afterAdding.map(({ type }) => type)).toEqual(['text', 'image', 'browser_state']);
  const [opened, skipped] = told(5);
  expect((opened?.content as { text?: string }[])[0]?.text).toContain('Your basket: 1 lamp');
  expect(skipped?.content).toContain('another page may be open');

  // The steps are there for the user, and the model hears about them when it goes on.
  const steps = panel.getByRole('listitem').filter({ hasText: 'Clicked' });
  await panel.getByText('3 steps').click();
  await expect(steps).toHaveCount(2);
  await steps.first().getByText('See the page').click();
  await expect(steps.first().getByRole('img')).toBeVisible();
  if (process.env.RULEX_PICTURE) await panel.screenshot({ path: process.env.RULEX_PICTURE });
  fake.plan(say('There is one lamp in your basket.'));
  await panel.getByRole('button', { name: 'Continue' }).click();
  await expect(panel.getByRole('log')).toContainText('one lamp in your basket');
  const continued = JSON.stringify(fake.requests.at(-1)?.body.messages);
  expect(continued).toContain('Add lamp');
  expect(continued).toContain('interrupted');
});

test('does nothing after a stop during a question', async () => {
  fake.plan({
    stopReason: 'tool_use',
    content: [tool('t1', 'navigate', { url: 'shop.example/order' })],
  });
  await send('Open the order page');
  await expect(
    panel.getByRole('group', { name: 'Let RULEX open and act on shop.example?' }),
  ).toBeVisible();
  await press('Stop');
  await expect(panel.getByRole('group')).toHaveCount(0);
  await expect(panel.getByTestId('agent-status')).toHaveAttribute('data-state', 'ready');
  expect(site.url()).toBe('https://shop.example/shop');
  expect(fake.requests).toHaveLength(1);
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
