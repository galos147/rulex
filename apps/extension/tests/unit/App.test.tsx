import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createChatController } from '@/chat/controller';
import { createConversationStore } from '@/chat/conversation-store';
import type { ChatService } from '@/chat/service';
import type { Screenshot } from '@/screenshot/types';
import { createBrowserContext, type TabGateway } from '@/context/browser-context';
import type { CaptureResult } from '@/screenshot/types';
import { createSettingsController } from '@/settings/controller';
import { createShortcutsController } from '@/shortcuts/controller';
import { App } from '@/ui/App';
import { manualService, memoryArea, offlineService } from './helpers';

// jsdom has no layout, so it does not implement scrolling.
Element.prototype.scrollIntoView = () => undefined;

afterEach(cleanup);

const tabs: TabGateway = {
  getActiveTab: () =>
    Promise.resolve({ id: 1, windowId: 1, url: 'https://a.test/', title: 'Shop', loading: false }),
  send: (_tabId, request) =>
    Promise.resolve({
      ok: true,
      data:
        request.type === 'content/ping'
          ? { service: 'content', ready: true }
          : {
              document: 'd1',
              url: 'https://a.test/',
              title: 'Shop',
              language: 'en',
              capturedAt: 1,
              viewport: {},
              truncated: false,
              nodes: [
                { kind: 'text', text: 'Fresh bread', inViewport: true },
                {
                  kind: 'control',
                  ref: 'e1',
                  role: 'textbox',
                  name: 'PIN',
                  sensitive: true,
                  filled: true,
                  inViewport: true,
                },
              ],
            },
    }),
  getTab: () =>
    Promise.resolve({ id: 1, windowId: 1, url: 'https://a.test/', title: 'Shop', loading: false }),
  inject: () => Promise.resolve(),
  onChange: () => () => undefined,
};

const captured: CaptureResult = {
  ok: true,
  screenshot: {
    id: 's1',
    tabId: 1,
    taskId: null,
    url: 'https://a.test/',
    title: 'Shop',
    capturedAt: 1,
    mediaType: 'image/webp',
    data: 'AAAA',
    width: 1456,
    height: 819,
    viewport: { width: 1920, height: 1080 },
  },
};

async function renderApp(service: ChatService = offlineService) {
  const { area } = memoryArea();
  const chat = createChatController({ service, store: createConversationStore(area) });
  const settings = createSettingsController(area);
  const shortcuts = createShortcutsController(area);
  const context = createBrowserContext(tabs);
  const capture = () => Promise.resolve({ ok: true as const, data: captured });
  const ok = () => Promise.resolve({ ok: true as const, data: {} });
  await act(async () => {
    render(
      <App
        chat={chat}
        settings={settings}
        shortcuts={shortcuts}
        context={context}
        platform={{ version: '9.9.9', checkBackground: ok, capture }}
      />,
    );
    await Promise.all([chat.load(), settings.load(), shortcuts.load(), context.refresh()]);
  });
}

const input = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message RULEX' });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
async function send(text: string) {
  fireEvent.change(input(), { target: { value: text } });
  await act(async () => {
    fireEvent.keyDown(input(), { key: 'Enter' });
    await Promise.resolve();
  });
}

describe('App', () => {
  it('sends with Enter, but not with Shift+Enter or while composing text', async () => {
    await renderApp();
    fireEvent.change(input(), { target: { value: 'Hello' } });
    fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true });
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true });
    expect(input().value).toBe('Hello');
    await send('Hello');
    expect(input().value).toBe('');
    expect(within(screen.getByRole('log')).getByText('Hello')).toBeTruthy();
    expect(await screen.findByText('Not connected', { selector: 'p' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    click('New chat');
    expect(screen.getByText('Start the server.')).toBeTruthy();
    expect(document.activeElement).toBe(input());
  });

  it('shows progress, streams the reply and can stop it', async () => {
    const { service, call } = manualService();
    await renderApp(service);
    await send('Go');
    expect(screen.getByTestId('agent-status').dataset.state).toBe('working');
    act(() => {
      call(0).options.onText('On it');
    });
    expect(screen.getByText('On it')).toBeTruthy();
    click('Stop');
    expect(screen.getByTestId('agent-status').dataset.state).toBe('ready');
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
  });

  it('keeps an unsent draft while visiting settings', async () => {
    await renderApp();
    fireEvent.change(input(), { target: { value: 'Draft' } });
    click('Settings');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(input().value).toBe('Draft');
  });

  it('shows each step, and continues a task that was interrupted', async () => {
    const { service, call } = manualService();
    await renderApp(service);
    await send('Add it');
    act(() => {
      const { onStep, onScreenshot } = call(0).options;
      onStep({ id: 'a', label: 'Clicked button "Add".', kind: 'act', ok: true });
      onStep({ id: 'b', label: 'Clicking: gone', kind: 'act', ok: false });
      onScreenshot('a', { mediaType: 'image/webp', data: 'AAAA' } as Screenshot);
    });
    const [first, second] = screen.getAllByRole('listitem');
    expect(first?.textContent).toContain('Clicked button "Add".');
    expect(first?.querySelector('img')?.src).toBe('data:image/webp;base64,AAAA');
    expect(second?.textContent).toContain('Didn’t work. Clicking: gone');
    click('Stop');
    expect(screen.getByText('You stopped RULEX.')).toBeTruthy();
    expect(screen.getByText('2 steps')).toBeTruthy();
    click('Continue');
    expect(call(1).texts).toEqual(['Add it', '']);
  });

  it('honours the send key setting', async () => {
    await renderApp();
    click('Settings');
    fireEvent.click(screen.getByRole('radio', { name: 'Ctrl + Enter' }));
    click('Back to chat');
    await send('Hello');
    expect(input().value).toBe('Hello');
    fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true });
    expect(input().value).toBe('');
  });

  it('lists, opens and deletes chats, asking before it deletes', async () => {
    await renderApp();
    await send('First chat');
    click('New chat');
    expect(screen.queryByText('First chat')).toBeNull();
    click('Chat history');
    fireEvent.click(screen.getByRole('button', { name: /^First chat/ }));
    expect(within(screen.getByRole('log')).getByText('First chat')).toBeTruthy();
    click('Chat history');
    click('Delete “First chat”');
    expect(screen.getByText('Delete this chat?')).toBeTruthy();
    click('Delete');
    expect(screen.getByText('No chats yet')).toBeTruthy();
  });

  it('shows what RULEX reads on the current page', async () => {
    await renderApp();
    click('Shop');
    expect(await screen.findByText('Fresh bread')).toBeTruthy();
    expect(screen.getByText(/private, filled in, not read/)).toBeTruthy();
    click('Take screenshot');
    const image = await screen.findByRole<HTMLImageElement>('img');
    expect(image.src).toBe('data:image/webp;base64,AAAA');
    expect(screen.getByText(/1456 × 819/)).toBeTruthy();
  });

  it('creates a shortcut and inserts it from the slash menu', async () => {
    await renderApp();
    fireEvent.change(input(), { target: { value: '/' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create a shortcut' }));
    const field = (name: string) => screen.getByRole('textbox', { name });
    fireEvent.change(field('Name'), { target: { value: 'compare' } });
    click('Save shortcut');
    expect(screen.getByRole('alert').textContent).toMatch(/prompt/i);
    for (const [name, prompt] of [
      ['compare', 'Compare the products on this page'],
      ['report', 'Write a report'],
    ] as const) {
      fireEvent.change(field('Name'), { target: { value: name } });
      fireEvent.change(field('Prompt'), { target: { value: prompt } });
      click('Save shortcut');
    }
    click('Back to chat');
    fireEvent.change(input(), { target: { value: '/' } });
    expect(screen.getAllByRole('option')).toHaveLength(2);
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(input().value).toBe('Write a report');
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.change(input(), { target: { value: '/co' } });
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(input().value).toBe('/co');
  });
});
