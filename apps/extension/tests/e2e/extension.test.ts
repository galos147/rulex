import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { browser } from 'wxt/browser';

// Available inside extension pages, where the evaluate callbacks run.
declare const chrome: typeof browser;

const EXTENSION_PATH = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));

let server: Server;
let siteUrl: string;
let context: BrowserContext;
let extensionId: string;
/** RULEX's page opened as a normal tab: gives tests access to the extension APIs. */
let extensionTab: Page;

test.beforeEach(async () => {
  server = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end('<!doctype html><title>Test site</title><h1>Test site</h1>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  siteUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`;

  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
  extensionTab = await context.newPage();
  await extensionTab.goto(`chrome-extension://${extensionId}/sidepanel.html`);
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
  expect(manifest.permissions).toEqual(['sidePanel']);
  expect(manifest.host_permissions).toBeUndefined();
});

test('starts the service worker and links the toolbar icon to the panel', async () => {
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
  await expect.poll(() => panelState('background-status')).toBe('connected');
  await expect.poll(() => panelState('page-status')).toBe('connected');

  // Same tab, restricted page.
  await site.goto('chrome://version');
  await expect.poll(() => panelState('page-status')).toBe('unavailable');

  // Back to a site, then switch tabs.
  await site.goto(siteUrl);
  await expect.poll(() => panelState('page-status')).toBe('connected');
  await extensionTab.bringToFront();
  await expect.poll(() => panelState('page-status')).toBe('unavailable');
});

test('explains when the current page cannot be reached', async () => {
  // Here the active tab is an extension page, which has no content script.
  const row = extensionTab.getByTestId('page-status');
  await expect(row).toHaveAttribute('data-state', 'unavailable');
  await expect(row).toContainText('Not available on this page');
  await extensionTab.setViewportSize({ width: 360, height: 640 });
  await extensionTab.screenshot({ path: 'test-results/sidepanel.png' });
});
