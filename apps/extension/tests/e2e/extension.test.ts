import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { browser } from 'wxt/browser';
import type { ControlInfo, PageSnapshot } from '@/dom/types';
import type { CaptureResult, Screenshot } from '@/screenshot/types';
import { toViewportPoint } from '@/screenshot/image-size';
import { framePage, MARKS_PAGE, SHOP_PAGE, SIMPLE_PAGE } from './pages';

// Available inside extension pages, where the evaluate callbacks run.
declare const chrome: typeof browser;

const EXTENSION_PATH = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));

let server: Server;
let siteUrl: string;
let context: BrowserContext;
let extensionId: string;
/** RULEX's page opened as a normal tab: gives tests access to the extension APIs. */
let extensionTab: Page;

async function launch(...args: string[]) {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    // The real window size; a simulated one hides how Chrome's debugging bar resizes the page.
    viewport: null,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--window-size=1300,900',
      ...args,
    ],
  });
  // These tests don't depend on whether a RULEX server happens to be running.
  await context.route('http://127.0.0.1:8787/**', (route) => route.abort());
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
  extensionTab = await context.newPage();
  await extensionTab.goto(`chrome-extension://${extensionId}/sidepanel.html`);
}

test.beforeEach(async () => {
  server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    const path = request.url ?? '';
    if (path === '/checkout') {
      // "localhost" is a different site from 127.0.0.1, so its frame runs in another process.
      response.end(framePage(`${siteUrl.replace('127.0.0.1', 'localhost')}marks`));
      return;
    }
    response.end(
      path.startsWith('/shop') ? SHOP_PAGE : path === '/marks' ? MARKS_PAGE : SIMPLE_PAGE,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  siteUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`;

  await launch();
});

test.afterEach(async () => {
  await context.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

async function openSidePanel() {
  const windowId = await extensionTab.evaluate(async () => (await chrome.windows.getCurrent()).id);
  // Playwright evaluates with a user gesture, which sidePanel.open() requires.
  await extensionTab.evaluate((id) => chrome.sidePanel.open({ windowId: id ?? -1 }), windowId);
}

function sidePanelCount() {
  return extensionTab.evaluate(
    async () => (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length,
  );
}

/** Reads a status row from the real side panel, not from the copy open in a tab. */
function panelState(testId: string) {
  return extensionTab.evaluate((id) => {
    // The extension typings describe these views without their DOM members.
    const views = chrome.extension.getViews() as unknown as (typeof window)[];
    const panel = views.find((view) => view !== window);
    return panel?.document.querySelector(`[data-testid="${id}"]`)?.getAttribute('data-state');
  }, testId);
}

test('installs as Manifest V3 with only the expected permissions', async () => {
  const manifest = await extensionTab.evaluate(() => chrome.runtime.getManifest());
  expect(manifest.manifest_version).toBe(3);
  expect(manifest.name).toBe('RULEX');
  expect(manifest.permissions).toEqual(['sidePanel', 'storage', 'scripting', 'debugger']);
  expect(manifest.host_permissions).toEqual(['http://*/*', 'https://*/*']);
});

test('starts the service worker and links the toolbar icon to the panel', async () => {
  await extensionTab.getByRole('button', { name: 'Settings' }).click();
  await expect(extensionTab.getByTestId('background-status')).toHaveAttribute(
    'data-state',
    'connected',
  );
  await expect
    .poll(() => extensionTab.evaluate(() => chrome.sidePanel.getPanelBehavior()))
    .toMatchObject({ openPanelOnActionClick: true });
});

test('opens the side panel and follows the active tab', async () => {
  const site = await context.newPage();
  await site.goto(siteUrl);
  expect(await sidePanelCount()).toBe(0);

  await openSidePanel();
  await expect.poll(sidePanelCount).toBe(1);
  await expect.poll(() => panelState('agent-status')).toBeTruthy();
  await expect.poll(() => panelState('page-status')).toBe('available');

  // Same tab, restricted page.
  await site.goto('chrome://version');
  await expect.poll(() => panelState('page-status')).toBe('restricted');

  // Back to a site, then switch tabs.
  await site.goto(siteUrl);
  await expect.poll(() => panelState('page-status')).toBe('available');
  await extensionTab.bringToFront();
  await expect.poll(() => panelState('page-status')).toBe('restricted');
});

test('explains when the current page cannot be reached', async () => {
  // Here the active tab is an extension page, which has no content script.
  await expect(extensionTab.getByTestId('page-status')).toHaveText('Page not available');
  await extensionTab.getByRole('button', { name: 'Settings' }).click();
  await expect(extensionTab.getByTestId('page-connection')).toContainText(
    'Switch to a regular website',
  );
});

test('keeps chats and settings after the panel is reopened', async () => {
  const input = extensionTab.getByRole('textbox', { name: 'Message RULEX' });
  await expect(input).toBeFocused();
  await input.fill('Compare these two laptops');
  await input.press('Enter');
  await expect(extensionTab.getByRole('button', { name: 'Try again' })).toBeVisible();
  await extensionTab.getByRole('button', { name: 'Settings' }).click();
  await extensionTab.getByText('Large', { exact: true }).click();
  await expect(extensionTab.locator('html')).toHaveAttribute('data-text-size', 'large');

  await extensionTab.reload();
  await expect(extensionTab.locator('html')).toHaveAttribute('data-text-size', 'large');
  await extensionTab.getByRole('button', { name: 'Chat history' }).click();
  await extensionTab.getByRole('button', { name: /^Compare these two laptops/ }).click();
  await expect(extensionTab.getByRole('log')).toContainText('Compare these two laptops');
  await expect(extensionTab.getByText('No reply yet')).toBeVisible();

  await extensionTab.getByRole('button', { name: 'Chat history' }).click();
  await extensionTab.getByRole('button', { name: 'Delete “Compare these two laptops”' }).click();
  await extensionTab.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(extensionTab.getByText('No chats yet')).toBeVisible();
  await extensionTab.reload();
  await extensionTab.getByRole('button', { name: 'Chat history' }).click();
  await expect(extensionTab.getByText('No chats yet')).toBeVisible();
});

test('saves a shortcut and inserts it by typing a slash', async () => {
  const input = extensionTab.getByRole('textbox', { name: 'Message RULEX' });
  await input.fill('/');
  await extensionTab.getByRole('button', { name: 'Create a shortcut' }).click();
  await extensionTab.getByRole('textbox', { name: 'Name' }).fill('Compare');
  await extensionTab.getByRole('textbox', { name: 'Prompt' }).fill('Compare the products here');
  await extensionTab.getByRole('button', { name: 'Save shortcut' }).click();
  await expect(extensionTab.getByRole('button', { name: 'Edit /compare' })).toBeVisible();
  await extensionTab.setViewportSize({ width: 360, height: 600 });
  await extensionTab.screenshot({ path: 'test-results/shortcuts.png' });

  await extensionTab.reload();
  await input.pressSequentially('/co');
  await expect(extensionTab.getByRole('option')).toHaveCount(1);
  await extensionTab.screenshot({ path: 'test-results/slash-menu.png' });
  await input.press('Enter');
  await expect(input).toHaveValue('Compare the products here');
});

/** Asks the content script directly, the way the browser context does. */
async function readSite(site: Page): Promise<PageSnapshot> {
  await site.bringToFront();
  const reply = await extensionTab.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const request = { channel: 'rulex', type: 'content/read-page', payload: null };
    return (await chrome.tabs.sendMessage(tab?.id ?? -1, request)) as unknown;
  });
  expect(reply).toMatchObject({ ok: true });
  return (reply as { data: PageSnapshot }).data;
}

function control(page: PageSnapshot, name: string): ControlInfo | undefined {
  return page.nodes.find(
    (node): node is ControlInfo => node.kind === 'control' && node.name === name,
  );
}

test('reads the content and controls of a page', async () => {
  const site = await context.newPage();
  await site.goto(`${siteUrl}shop?q=lamp&session_id=abc123`);
  await site.getByLabel('Email').fill('ann@example.test');
  const page = await readSite(site);

  expect(page).toMatchObject({ title: 'Lamp shop', language: 'en', truncated: false });
  expect(page.url).toBe(`${siteUrl}shop?q=lamp&session_id=REDACTED`);
  expect(page.nodes.slice(0, 3)).toMatchObject([
    { kind: 'heading', level: 1, text: 'Desk lamps' },
    { kind: 'text', text: 'Read our' },
    { kind: 'control', role: 'link', name: 'returns policy', href: `${siteUrl}returns` },
  ]);
  expect(control(page, 'Email')).toMatchObject({ role: 'textbox', value: 'ann@example.test' });
  expect(control(page, 'Gift wrap')).toMatchObject({ role: 'checkbox', checked: true });
  expect(control(page, 'Colour')).toMatchObject({ value: 'Red', options: ['Blue', 'Red'] });
  expect(control(page, 'Sold out')).toMatchObject({ role: 'button', disabled: true });
  expect(control(page, 'Details')).toMatchObject({ role: 'button', expanded: false });
  expect(control(page, 'Open card')).toMatchObject({ role: 'clickable' });
  expect(control(page, 'Shadow button')).toMatchObject({ role: 'button' });
  expect(control(page, 'Under the banner')).toMatchObject({ inViewport: true, covered: true });
  expect(control(page, 'Far below')).toMatchObject({ inViewport: false });

  const email = control(page, 'Email');
  const box = await site.getByLabel('Email').boundingBox();
  expect(email?.rect.x).toBeCloseTo(box?.x ?? -1, -0.5);
  expect(email?.rect.y).toBeCloseTo(box?.y ?? -1, -0.5);

  const again = await readSite(site);
  expect(control(again, 'Email')?.ref).toBe(email?.ref);
});

test('leaves out private values and invisible text', async () => {
  const site = await context.newPage();
  await site.goto(`${siteUrl}shop`);
  await site.getByLabel('Password').fill('hunter2-secret');
  await site.getByLabel('Card number').fill('4000 0000 0000 0002');
  await site.getByLabel('Notes').fill('4242424242424242');
  const page = await readSite(site);
  expect(control(page, 'Password')).toMatchObject({ sensitive: true, filled: true });
  expect(control(page, 'Card number')).toMatchObject({ sensitive: true, filled: true });
  expect(control(page, 'Notes')).toMatchObject({ sensitive: true, filled: true });

  const everything = JSON.stringify(page);
  for (const secret of ['hunter2', '4000 0000', '42424242', 'csrf-value', 'HIDDEN']) {
    expect(everything).not.toContain(secret);
  }
});

test('shortens a huge page, keeps what is on screen, and stays quick', async () => {
  const site = await context.newPage();
  await site.goto(`${siteUrl}shop`);
  await site.evaluate(() => {
    const rows = Array.from(
      { length: 5000 },
      (_, i) => `<p>Row ${String(i)} <a href="/r">Open</a></p>`,
    );
    document.body.insertAdjacentHTML('beforeend', rows.join(''));
    scrollTo(0, document.body.scrollHeight);
  });
  const started = Date.now();
  const page = await readSite(site);
  expect(Date.now() - started).toBeLessThan(3000);
  expect(page.truncated).toBe(true);
  expect(JSON.stringify(page.nodes).length).toBeLessThan(90_000);
  expect(page.nodes.some((node) => node.kind === 'text' && node.text === 'Row 4999')).toBe(true);
});

test('follows navigation, including pages that change without loading', async () => {
  const site = await context.newPage();
  await site.goto(siteUrl);
  await extensionTab.getByTestId('page-status').dispatchEvent('click');
  const panel = extensionTab.getByRole('main');
  await expect(panel).toContainText('Test site');
  await site.goto(`${siteUrl}shop`);
  await expect(panel).toContainText('Desk lamps');
  await site.evaluate(() => {
    history.pushState({}, '', '/shop/basket');
    document.title = 'Basket';
    document.body.innerHTML = '<h1>Your basket</h1>';
  });
  await expect(panel).toContainText('/shop/basket');
  await expect(panel).toContainText('Your basket');
});

test('works in a tab that was open before RULEX started', async () => {
  const site = await context.newPage();
  await site.goto(siteUrl);
  // Turning the extension off and on disconnects the script already in the page.
  const manager = await context.newPage();
  await manager.goto('chrome://extensions');
  for (const isEnabled of [false, true]) {
    await manager.evaluate(([id, enabled]) => chrome.management.setEnabled(id, enabled), [
      extensionId,
      isEnabled,
    ] as const);
  }
  await expect(async () => {
    extensionTab = await context.newPage();
    await extensionTab.goto(`chrome-extension://${extensionId}/sidepanel.html`, { timeout: 2000 });
  }).toPass();
  await site.bringToFront();
  await expect(extensionTab.getByTestId('page-status')).toHaveText('Test site');
  expect((await readSite(site)).title).toBe('Test site');
});

test('keeps saved chats out of reach of content scripts', async () => {
  const site = await context.newPage();
  await site.goto(siteUrl);
  const outcome = await extensionTab.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [injected] = await chrome.scripting.executeScript({
      target: { tabId: tab?.id ?? -1 },
      func: () =>
        chrome.storage.local.get(null).then(
          () => 'readable',
          () => 'blocked',
        ),
    });
    return injected?.result;
  });
  expect(outcome).toBe('blocked');
});

/** The id of the tab showing the given path of the test site. */
async function tabIdOf(path: string): Promise<number> {
  const id = await extensionTab.evaluate(
    async (url) => (await chrome.tabs.query({})).find((tab) => tab.url === url)?.id,
    siteUrl + path,
  );
  if (id === undefined) throw new Error(`No tab shows ${path}`);
  return id;
}

function capture(tabId: number): Promise<CaptureResult> {
  return extensionTab.evaluate(async (id) => {
    const payload = { tabId: id, taskId: null };
    const request = { channel: 'rulex', type: 'background/capture', payload };
    const reply: { data: CaptureResult } = await chrome.runtime.sendMessage(request);
    return reply.data;
  }, tabId);
}

async function captureImage(tabId: number): Promise<Screenshot> {
  const result = await capture(tabId);
  if (!result.ok) throw new Error(`${result.reason}: ${result.message}`);
  return result.screenshot;
}

type Color = 'red' | 'black' | 'white' | 'other';

/** Finds the colour in the image at each position given in CSS pixels of the page. */
function colorsAt(image: Screenshot, points: { x: number; y: number }[]): Promise<Color[]> {
  const pixels = points.map(({ x, y }) => ({
    x: Math.floor((x / image.viewport.width) * image.width),
    y: Math.floor((y / image.viewport.height) * image.height),
  }));
  return extensionTab.evaluate(
    async ({ data, positions }) => {
      const element = new Image();
      element.src = `data:image/webp;base64,${data}`;
      await element.decode();
      const canvas = new OffscreenCanvas(element.width, element.height);
      const drawing = canvas.getContext('2d');
      if (!drawing) throw new Error('No canvas');
      drawing.drawImage(element, 0, 0);
      return positions.map(({ x, y }) => {
        const [r = 0, g = 0, b = 0] = drawing.getImageData(x, y, 1, 1).data;
        if (r > 200 && g < 60 && b < 60) return 'red';
        if (r < 40 && g < 40 && b < 40) return 'black';
        return r > 230 && g > 230 && b > 230 ? 'white' : 'other';
      });
    },
    { data: image.data, positions: pixels },
  );
}

const CENTRES = [
  { x: 50, y: 40 },
  { x: 610, y: 410 },
];

for (const scale of [1, 2]) {
  test(`screenshots line up with the page on a ${String(scale)}x display`, async () => {
    if (scale !== 1) {
      await context.close();
      await launch(`--force-device-scale-factor=${String(scale)}`);
    }
    const site = await context.newPage();
    await site.goto(`${siteUrl}marks`);
    const tabId = await tabIdOf('marks');
    let image = await captureImage(tabId);
    expect(image).toMatchObject({ url: `${siteUrl}marks`, title: 'Marks' });
    // Pinch zoom would put everything in a different place.
    const devtools = await context.newCDPSession(site);
    await devtools.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
    expect(await site.evaluate(() => visualViewport?.scale)).toBe(2);
    image = await captureImage(tabId);
    expect(image.viewport).toEqual(
      await site.evaluate(() => ({ width: innerWidth, height: innerHeight })),
    );
    expect(image.width / image.height).toBeCloseTo(image.viewport.width / image.viewport.height, 2);
    // Just inside the marks' edges is red, just outside is white.
    const inside = CENTRES.flatMap(({ x, y }) => [
      { x: x - 7, y: y - 7 },
      { x: x + 7, y: y + 7 },
    ]);
    const outside = CENTRES.flatMap(({ x, y }) => [
      { x: x - 14, y },
      { x: x + 14, y },
    ]);
    expect(await colorsAt(image, inside)).toEqual(inside.map(() => 'red'));
    expect(await colorsAt(image, outside)).toEqual(outside.map(() => 'white'));

    // Going from the image back to the page hits the same element, as a click will.
    const [mark] = CENTRES.slice(1);
    const inImage = {
      x: ((mark?.x ?? 0) / image.viewport.width) * image.width,
      y: ((mark?.y ?? 0) / image.viewport.height) * image.height,
    };
    const point = toViewportPoint(image, inImage) ?? { x: 0, y: 0 };
    const tag = await site.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, point);
    expect(tag).toBe('DIV');
  });
}

test('covers private fields in screenshots', async () => {
  const site = await context.newPage();
  await site.goto(`${siteUrl}marks`);
  const tabId = await tabIdOf('marks');
  const field = [
    { x: 105, y: 215 },
    { x: 200, y: 215 },
    { x: 295, y: 215 },
  ];
  expect(await colorsAt(await captureImage(tabId), field.slice(1))).toEqual(['white', 'white']);
  await site.getByLabel('Card number').fill('4242 4242 4242 4242');
  expect(await colorsAt(await captureImage(tabId), field)).toEqual(['black', 'black', 'black']);

  // Still covered after scrolling, and nothing else is hidden.
  await site.evaluate(() => {
    scrollTo(0, 100);
  });
  const scrolled = await captureImage(tabId);
  expect(
    await colorsAt(
      scrolled,
      field.map(({ x, y }) => ({ x, y: y - 100 })),
    ),
  ).toEqual(['black', 'black', 'black']);
  expect(await colorsAt(scrolled, [{ x: 610, y: 310 }])).toEqual(['red']);
});

test('covers frames from other sites only when they hold private data', async () => {
  const site = await context.newPage();
  await site.goto(`${siteUrl}checkout`);
  const card = site.frameLocator('iframe').getByLabel('Card number');
  await card.waitFor();
  const tabId = await tabIdOf('checkout');
  // The first mark and the card field, moved by the position of the frame.
  const points = [
    { x: 100, y: 100 },
    { x: 250, y: 275 },
  ];
  expect(await colorsAt(await captureImage(tabId), points)).toEqual(['red', 'white']);
  await card.fill('4242 4242 4242 4242');
  expect(await colorsAt(await captureImage(tabId), points)).toEqual(['black', 'black']);
});

test('covers private fields in closed shadow roots', async () => {
  const site = await context.newPage();
  await site.goto(siteUrl);
  await site.evaluate(() => {
    const host = document.createElement('div');
    host.style.cssText = 'position: absolute; left: 100px; top: 200px';
    document.body.append(host);
    host.attachShadow({ mode: 'closed' }).innerHTML =
      '<input name="cvv" value="123" style="width: 200px; height: 30px">';
  });
  const image = await captureImage(await tabIdOf(''));
  expect(await colorsAt(image, [{ x: 200, y: 215 }])).toEqual(['black']);
});

test('tells apart equal frames, also nested and from other sites', async () => {
  const site = await context.newPage();
  await site.goto(siteUrl);
  await site.evaluate(
    (otherSite) => {
      const frames = ['/marks', `${otherSite}checkout`, `${otherSite}marks`].map(
        (src, i) =>
          `<iframe src="${src}" style="position:absolute;left:${String(i * 310)}px;top:100px;width:300px;height:400px;border:0"></iframe>`,
      );
      document.body.innerHTML = frames.join('');
    },
    siteUrl.replace('127.0.0.1', 'localhost'),
  );
  // The checkout frame holds another frame, which holds the card field.
  const card = site
    .frameLocator('iframe >> nth=1')
    .frameLocator('iframe')
    .getByLabel('Card number');
  await card.waitFor();
  await site.frameLocator('iframe >> nth=2').getByLabel('Card number').waitFor();
  const tabId = await tabIdOf('');
  const points = [
    { x: 50, y: 140 },
    { x: 410, y: 200 },
    { x: 670, y: 140 },
  ];
  expect(await colorsAt(await captureImage(tabId), points)).toEqual(['red', 'red', 'red']);
  await card.fill('4242 4242 4242 4242');
  expect(await colorsAt(await captureImage(tabId), points)).toEqual(['red', 'black', 'red']);
});

test('covers a frame that cannot be checked, and only that one', async () => {
  const site = await context.newPage();
  await site.goto(siteUrl);
  await site.evaluate(() => {
    // Chrome keeps RULEX out of its own error pages.
    document.body.innerHTML = `
      <iframe src="/marks" style="position:absolute;left:0;top:100px;width:300px;height:200px;border:0"></iframe>
      <iframe src="http://127.0.0.1:1/" style="position:absolute;left:400px;top:100px;width:310px;height:210px"></iframe>
      <iframe src="http://127.0.0.1:1/" style="width:0;height:0;border:0"></iframe>`;
  });
  await site.waitForTimeout(500);
  const image = await captureImage(await tabIdOf(''));
  const points = [
    { x: 50, y: 140 },
    { x: 410, y: 110 },
    { x: 700, y: 305 },
  ];
  expect(await colorsAt(image, points)).toEqual(['red', 'black', 'black']);
});

test('captures the requested tab, repeatedly, even in the background', async () => {
  const marks = await context.newPage();
  await marks.goto(`${siteUrl}marks`);
  const other = await context.newPage();
  await other.goto(siteUrl);
  await other.bringToFront();

  const tabId = await tabIdOf('marks');
  const first = await captureImage(tabId);
  expect(first.title).toBe('Marks');
  expect(await colorsAt(first, CENTRES)).toEqual(['red', 'red']);

  await marks.evaluate(() => {
    document.querySelector('div')?.remove();
  });
  const second = await captureImage(tabId);
  expect(await colorsAt(second, CENTRES)).toEqual(['white', 'red']);
  expect(second.capturedAt).toBeGreaterThan(first.capturedAt);
});

test('explains why a page cannot be captured', async () => {
  const [ownTab] = await extensionTab.evaluate(async () =>
    (await chrome.tabs.query({ active: true })).map((tab) => tab.id ?? -1),
  );
  expect(await capture(ownTab ?? -1)).toMatchObject({ ok: false, reason: 'restricted' });
  expect(await capture(99_999_999)).toMatchObject({ ok: false, reason: 'closed' });
});

test('refuses screenshot requests that come from a web page', async () => {
  const site = await context.newPage();
  await site.goto(siteUrl);
  const outcome = await extensionTab.evaluate(
    async (tabId) => {
      const [injected] = await chrome.scripting.executeScript({
        target: { tabId },
        args: [tabId],
        func: async (id: number) => {
          const payload = { tabId: id, taskId: null };
          const request = { channel: 'rulex', type: 'background/capture', payload };
          try {
            return ((await chrome.runtime.sendMessage(request)) as unknown) ?? 'no answer';
          } catch {
            return 'no answer';
          }
        },
      });
      return injected?.result;
    },
    await tabIdOf(''),
  );
  expect(outcome).toBe('no answer');
});

test('shows a screenshot in the panel', async () => {
  const site = await context.newPage();
  await site.goto(`${siteUrl}marks`);
  await expect(extensionTab.getByTestId('page-status')).toHaveText('Marks');
  await extensionTab.getByTestId('page-status').dispatchEvent('click');
  await extensionTab.getByRole('button', { name: 'Take screenshot' }).dispatchEvent('click');
  await expect(extensionTab.getByRole('img', { name: 'Screenshot of Marks' })).toBeVisible();
});
