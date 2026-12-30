import { describe, expect, it, vi } from 'vitest';
import { parseAddress } from '@/actions/address';
import { createActionEngine, type ActionDeps } from '@/actions/engine';
import { parseKey } from '@/actions/keys';
import { isActionRequest, type ActionRequest, type BrowserAction } from '@/actions/types';
import { parseAction } from '@/ai/parse-action';
import { addressSoundsConsequential, soundsConsequential } from '@/dom/consequences';

describe('addresses', () => {
  it('opens websites, adding https when needed', () => {
    expect(parseAddress('example.com/a?b=1').href).toBe('https://example.com/a?b=1');
    expect(parseAddress(' http://example.com:8080/ ').href).toBe('http://example.com:8080/');
    expect(parseAddress('172.32.0.1').hostname).toBe('172.32.0.1');
  });

  it.each([
    'javascript:alert(1)',
    'javascript:1+alert(1)',
    'file:///C:/secret.txt',
    'chrome://settings',
    'data:text/html,hi',
    'https://user:pass@example.com',
    'localhost:3000',
    'http://router/',
    'http://nas.local./',
    '127.0.0.1',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://10.1.2.3',
    'http://169.254.169.254/latest',
    'http://172.16.0.1',
    'http://192.168.1.1',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    '',
  ])('refuses %s', (address) => {
    expect(() => parseAddress(address)).toThrow();
  });
});

describe('keys', () => {
  it('understands names, characters and safe shortcuts', () => {
    expect(parseKey('Enter')).toMatchObject({ key: 'Enter', keyCode: 13, text: '\r' });
    expect(parseKey('Page_Down')).toMatchObject({ key: 'PageDown' });
    expect(parseKey('a')).toMatchObject({ key: 'a', code: 'KeyA', keyCode: 65, text: 'a' });
    expect(parseKey('+')).toMatchObject({ key: '+', text: '+' });
    const selectAll = parseKey('ctrl+a');
    expect(selectAll).toMatchObject({ key: 'a', modifiers: 2 });
    expect(selectAll.text).toBeUndefined();
  });

  it.each(['ctrl+v', 'ctrl+w', 'alt+F4', 'meta+a', 'F12', 'constructor', ''])(
    'refuses %s',
    (key) => {
      expect(() => parseKey(key)).toThrow();
    },
  );
});

describe('steps with consequences', () => {
  it.each([
    ['button', 'Buy now'],
    ['button', 'Add to order'],
    ['button', 'Place your order'],
    ['link', 'Log out'],
    ['link', 'Delete my account and all data'],
    ['link', 'Click here to unsubscribe from all mail'],
    ['checkbox', 'I agree to the terms'],
    ['button', 'קנה עכשיו'],
    ['button', 'שלח'],
    ['button', 'לתשלום'],
    ['button', 'מחיקה'],
    ['button', 'Jetzt kaufen'],
    ['button', '购买'],
  ])('asks before the %s "%s"', (role, name) => {
    expect(soundsConsequential(role, name)).toBe(true);
  });

  it.each([
    ['button', 'Next'],
    ['button', 'Show more'],
    ['button', 'Search'],
    ['link', 'Orderly rooms'],
    ['link', 'Why people buy fewer lamps in summer'],
    ['button', 'חיפוש'],
    ['tab', 'Reviews'],
  ])('does not ask before the %s "%s"', (role, name) => {
    expect(soundsConsequential(role, name)).toBe(false);
  });
});

describe('addresses with consequences', () => {
  it.each([
    '/cart/delete?id=5',
    '/?action=removeItem',
    '/buy_now',
    '/a?do=%6Cogout',
    '/%64elete?x=%FF',
    '/a?do=%2564elete',
  ])('recognises %s', (path) => {
    expect(addressSoundsConsequential(new URL(path, 'https://a.example'))).toBe(true);
  });
  it.each(['/', '/lamps/desk?page=2', '/orderly', '/%E0%A4%A'])('leaves %s alone', (path) => {
    expect(addressSoundsConsequential(new URL(path, 'https://a.example'))).toBe(false);
  });
});

describe('reading Claude’s calls', () => {
  const parse = (tool: string, input: Record<string, unknown>) =>
    parseAction(tool, input, ({ x, y }) => ({ x: x * 2, y: y * 2 }));

  it('converts positions and keeps references', () => {
    const target = { type: 'coordinate', x: 1, y: 2 };
    expect(parse('double_click', { target })).toEqual({
      kind: 'click',
      count: 2,
      target: { x: 2, y: 4 },
    });
    expect(parse('scroll', { target, scroll_direction: 'down' })).toMatchObject({ notches: 3 });
    expect(parse('scroll', { scroll_direction: 'up' })).toMatchObject({ at: null });
    expect(parse('form_input', { target: { type: 'ref', ref: 'e1' }, value: false })).toEqual({
      kind: 'set_value',
      ref: 'e1',
      value: false,
    });
    expect(parse('key', { text: 'Tab Enter', repeat: 2 })).toEqual({
      kind: 'key',
      keys: ['Tab', 'Enter', 'Tab', 'Enter'],
    });
    expect(parse('zoom', {})).toBeNull();
  });

  it.each([
    ['left_click', {}],
    ['left_click', { target: { type: 'ref', ref: 'e1' }, modifiers: 'ctrl' }],
    ['scroll', { target: { x: 1, y: 1 }, scroll_direction: 'sideways' }],
    ['form_input', { target: { x: 1, y: 1 }, value: 'a' }],
    ['form_input', { target: { ref: 'e1' }, value: {} }],
    ['key', { text: 'a', repeat: 1000 }],
    ['type', { text: 5 }],
  ])('refuses a wrong %s', (tool, input) => {
    expect(() => parse(tool, input)).toThrow();
  });
});

describe('action engine', () => {
  const HOST = 'shop.example';
  function setup() {
    const state = {
      url: 'https://shop.example/' as string | null,
      closed: false,
      loadingFor: 0,
      newTabs: 0,
    };
    const report = {
      document: 'd1',
      host: HOST,
      point: { x: 5, y: 6 },
      description: 'button "Next"',
      refusal: null as string | null,
      consequential: false,
    };
    const send = vi.fn<ActionDeps['send']>(() => Promise.resolve({}));
    const open = vi.fn(() => Promise.resolve());
    const deps: ActionDeps = {
      getTab: (id) =>
        Promise.resolve(
          state.closed
            ? null
            : { id, windowId: 1, url: state.url, title: 'Shop', loading: state.loadingFor-- > 0 },
        ),
      connect: () => Promise.resolve(),
      inspect: vi.fn(() => Promise.resolve({ ...report })),
      setValue: () => Promise.resolve('Set.'),
      send,
      open,
      watchNewTabs: () => () => state.newTabs,
      // Only the time limit of a command is long.
      wait: (ms) => (ms === 5000 ? new Promise((r) => setTimeout(r, 50)) : Promise.resolve()),
    };
    const engine = createActionEngine(deps);
    const act = (action: BrowserAction, extra: Partial<ActionRequest> = {}) =>
      engine.act({ tabId: 1, host: HOST, document: 'd1', action, approved: null, ...extra });
    const events = () =>
      send.mock.calls.map(([, , params]) => params?.type).filter((type) => type !== undefined);
    return { state, report, send, open, act, events };
  }
  const CLICK: BrowserAction = { kind: 'click', target: { ref: 'e1' }, count: 1 };

  it('does nothing on another page load than the one that was seen', async () => {
    const { report, act, events } = setup();
    report.document = 'd2';
    const actions: BrowserAction[] = [
      CLICK,
      { kind: 'click', target: { x: 5, y: 6 }, count: 1 },
      { kind: 'type', text: 'a' },
      { kind: 'key', keys: ['Enter'] },
      { kind: 'set_value', ref: 'e1', value: 'a' },
    ];
    for (const action of actions) {
      expect(await act(action)).toMatchObject({
        status: 'failed',
        message: expect.stringContaining('page changed') as string,
      });
      expect(await act(action, { approved: report.description })).toMatchObject({
        status: 'failed',
      });
    }
    expect(events()).toEqual([]);
  });

  it('clicks with real mouse events and waits for the page', async () => {
    const { state, act, events } = setup();
    state.newTabs = 1;
    expect(await act(CLICK)).toEqual({
      status: 'done',
      message: 'Clicked button "Next". This opened a new tab, which RULEX can’t use yet.',
      url: 'https://shop.example/',
      title: 'Shop',
    });
    expect(events()).toEqual(['mouseMoved', 'mousePressed', 'mouseReleased']);
  });

  it('scrolls in the middle of the page when no place is given', async () => {
    const { send, act } = setup();
    send.mockResolvedValue({ cssVisualViewport: { clientWidth: 800, clientHeight: 600 } });
    const scroll: BrowserAction = { kind: 'scroll', at: null, direction: 'down', notches: 3 };
    expect(await act(scroll)).toMatchObject({ status: 'done' });
    const wheel = send.mock.calls.find(([, , params]) => params?.type === 'mouseWheel');
    expect(wheel?.[2]).toMatchObject({ x: 400, y: 300 });
    send.mockResolvedValue({});
    expect(await act(scroll)).toMatchObject({ status: 'failed' });
  });

  it('needs an agreement to exactly this target', async () => {
    const { report, act, events } = setup();
    report.consequential = true;
    const question = { status: 'needs_approval', target: 'button "Next"' };
    expect(await act(CLICK)).toEqual(question);
    expect(await act(CLICK, { approved: 'button "Other"' })).toEqual(question);
    expect(events()).toEqual([]);
    expect(await act(CLICK, { approved: 'button "Next"' })).toMatchObject({ status: 'done' });
  });

  it('does nothing on another site, in a closed tab or on a refused element', async () => {
    const { state, report, act, events, open } = setup();
    report.refusal = 'It is disabled.';
    expect(await act(CLICK)).toMatchObject({
      message: expect.stringContaining('disabled') as string,
    });
    report.refusal = null;
    report.host = 'evil.example';
    expect(await act(CLICK)).toMatchObject({ status: 'failed' });
    state.url = 'https://evil.example/';
    expect(await act(CLICK)).toMatchObject({ status: 'failed' });
    expect(await act({ kind: 'navigate', to: 'back' })).toMatchObject({ status: 'failed' });
    state.closed = true;
    expect(await act(CLICK)).toMatchObject({ status: 'failed' });
    expect(events()).toEqual([]);
    expect(open).not.toHaveBeenCalled();
  });

  it('checks the address again itself', async () => {
    const { act, open } = setup();
    expect(await act({ kind: 'navigate', to: 'file:///etc' })).toMatchObject({ status: 'failed' });
    expect(open).not.toHaveBeenCalled();
    expect(await act({ kind: 'navigate', to: 'a.example' })).toMatchObject({ status: 'done' });
  });

  it('leaves a local page it was redirected to', async () => {
    const { state, open, act } = setup();
    open.mockImplementationOnce(() => {
      state.url = 'http://192.168.1.1/';
      return Promise.resolve();
    });
    expect(await act({ kind: 'navigate', to: 'a.example' })).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('local network') as string,
    });
    // Going back didn't help here, so it opened an empty page.
    expect(open).toHaveBeenNthCalledWith(2, 1, 'back');
    expect(open).toHaveBeenLastCalledWith(1, new URL('about:blank'));
  });

  it('leaves a local page that a click led to, but works in one the user opened', async () => {
    const { state, report, send, open, act } = setup();
    send.mockImplementation((_tab, _method, params) => {
      if (params?.type === 'mouseReleased') state.url = 'http://192.168.1.1/';
      return Promise.resolve({});
    });
    open.mockImplementationOnce(() => {
      state.url = 'https://shop.example/';
      return Promise.resolve();
    });
    expect(await act(CLICK)).toMatchObject({ status: 'failed' });
    expect(open).toHaveBeenCalledTimes(1);

    state.url = 'http://192.168.1.1/';
    report.host = '192.168.1.1';
    expect(await act(CLICK, { host: '192.168.1.1' })).toMatchObject({ status: 'done' });
  });

  it('reports a page that does not respond', async () => {
    const { send, act } = setup();
    send.mockImplementation((_tab, _method, params) =>
      params?.type === 'mouseReleased' ? new Promise(() => undefined) : Promise.resolve({}),
    );
    expect(await act(CLICK)).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('doesn’t respond') as string,
    });
  });

  it('presses nothing when one of the keys is not allowed', async () => {
    const { act, events } = setup();
    expect(await act({ kind: 'key', keys: ['Tab', 'ctrl+v'] })).toMatchObject({ status: 'failed' });
    expect(events()).toEqual([]);
    await act({ kind: 'key', keys: ['Tab', 'a'] });
    expect(events()).toEqual(['rawKeyDown', 'keyUp', 'keyDown', 'keyUp']);
  });

  it('accepts only complete requests', () => {
    const request = { tabId: 1, host: HOST, document: 'd1', action: CLICK, approved: null };
    expect(isActionRequest(request)).toBe(true);
    expect(isActionRequest({ ...request, action: { ...CLICK, count: 9 } })).toBe(false);
    expect(isActionRequest({ ...request, action: { kind: 'run_script' } })).toBe(false);
    expect(isActionRequest({ ...request, approved: true })).toBe(false);
    expect(isActionRequest({ ...request, document: undefined })).toBe(false);
  });
});
