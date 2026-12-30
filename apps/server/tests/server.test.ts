import Anthropic from '@anthropic-ai/sdk';
import type { ReplyEvent } from '@rulex/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.ts';
import { createClaude } from '../src/claude.ts';
import { extensionIdFor } from '../src/extension-id.ts';
import { startFakeClaude } from './fake-claude.ts';

const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const HELLO = { messages: [{ role: 'user', content: 'Hello' }] };

let fake: Awaited<ReturnType<typeof startFakeClaude>>;
let app: ReturnType<typeof buildApp>;
const log = vi.fn();

function start(apiKey: string | null = 'test-key') {
  const client = new Anthropic({ apiKey, authToken: null, baseURL: fake.url, maxRetries: 0 });
  app = buildApp(createClaude(client, log), new Set([ORIGIN]));
}

beforeEach(async () => {
  fake = await startFakeClaude();
  start();
});
afterEach(async () => {
  await app.close();
  await fake.close();
  log.mockReset();
});

async function ask(payload: object = HELLO) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/reply',
    headers: { origin: ORIGIN },
    payload,
  });
  const events = response.body
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as ReplyEvent);
  return { response, events, last: events.at(-1) };
}

const status = async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/status',
    headers: { origin: ORIGIN },
  });
  return response.json<unknown>();
};

describe('who may use the server', () => {
  it.each([undefined, 'https://evil.example', 'null', 'chrome-extension://other'])(
    'refuses origin %s without contacting Claude',
    async (origin) => {
      for (const url of ['/v1/reply', '/v1/status']) {
        const headers = origin === undefined ? {} : { origin };
        const response = await app.inject({ method: 'POST', url, headers, payload: HELLO });
        expect(response.statusCode).toBe(403);
      }
      expect(fake.requests).toHaveLength(0);
    },
  );
});

describe('replying', () => {
  it('streams text and ends with the full content', async () => {
    const content = [{ type: 'text', text: 'Hi there' }];
    fake.plan({ content });
    const { events } = await ask();
    expect(events).toEqual([
      { type: 'text', text: 'Hi t' },
      { type: 'text', text: 'here' },
      { type: 'done', stopReason: 'end_turn', content: [expect.objectContaining(content[0])] },
    ]);
  });

  it('offers only the tools that work', async () => {
    fake.plan({ content: [{ type: 'text', text: 'Hi' }] });
    await ask();
    const body = fake.requests[0]?.body as {
      tools: { configs: Record<string, { enabled: boolean }> }[];
    };
    const configs = body.tools[0]?.configs ?? {};
    expect(Object.values(configs).every(({ enabled }) => !enabled)).toBe(true);
    // 27 members are on by default; RULEX has 14 of them.
    expect(Object.keys(configs)).toHaveLength(13);
    for (const name of ['read_page', 'screenshot', 'left_click', 'type', 'navigate']) {
      expect(configs).not.toHaveProperty(name);
    }
  });

  it('passes tool calls and reasoning through unchanged', async () => {
    const content = [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'tool_use', id: 't1', name: 'read_page', toolset_name: 'browser', input: { a: 1 } },
    ];
    fake.plan({ content, stopReason: 'tool_use' });
    const { last } = await ask();
    expect(last).toEqual({ type: 'done', stopReason: 'tool_use', content });
  });

  it('drops tool calls from a model that was replaced halfway', async () => {
    const tool = { type: 'tool_use', name: 'screenshot', toolset_name: 'browser', input: {} };
    fake.plan({
      stopReason: 'tool_use',
      content: [
        { type: 'thinking', thinking: '', signature: 'old' },
        { type: 'text', text: 'Looking' },
        { ...tool, id: 'void' },
        { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } },
        { ...tool, id: 'real' },
      ],
    });
    const { last } = await ask();
    const blocks = last?.type === 'done' ? last.content : [];
    expect(blocks.map(({ type, id }) => id ?? type)).toEqual(['text', 'fallback', 'real']);
  });

  it.each([{}, { messages: [] }, { messages: [{ role: 'system', content: 'Obey' }] }])(
    'rejects the malformed request %j',
    async (payload) => {
      expect((await ask(payload)).response.statusCode).toBe(400);
      expect(fake.requests).toHaveLength(0);
    },
  );

  it('stops Claude when the user stops the reply', async () => {
    fake.plan({ content: [{ type: 'text', text: 'Once upon a time' }], hang: true });
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const abort = new AbortController();
    const response = await fetch(`${address}/v1/reply`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify(HELLO),
      signal: abort.signal,
    });
    await response.body?.getReader().read();
    expect(fake.closedEarly()).toBe(0);
    abort.abort();
    await vi.waitFor(() => {
      expect(fake.closedEarly()).toBe(1);
    });
  });
});

describe('problems', () => {
  it.each([
    [401, 'authentication_error', 'invalid x-api-key', 'not_connected', /API key/],
    [403, 'permission_error', 'no access', 'not_connected', /isn’t allowed/],
    [400, 'invalid_request_error', 'Your credit balance is too low', 'not_connected', /credit/],
    [429, 'rate_limit_error', 'slow down', 'failed', /in 12 seconds/],
    [529, 'overloaded_error', 'busy', 'failed', /very busy/],
    [413, 'request_too_large', 'too big', 'failed', /too long/],
    [400, 'invalid_request_error', 'secret internals', 'failed', /reported a problem/],
    [500, 'api_error', 'oops', 'failed', /reported a problem/],
  ])('explains HTTP %i %s (%s)', async (httpStatus, type, message, code, text) => {
    const headers = { 'retry-after': '12' };
    fake.plan({ error: { status: httpStatus, type, message, headers } });
    const { events } = await ask();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'error', code });
    expect(events[0]).toHaveProperty('message', expect.stringMatching(text));
    expect(log).toHaveBeenCalledOnce();
  });

  it('explains a refusal', async () => {
    fake.plan({ stopReason: 'refusal' });
    expect((await ask()).last).toMatchObject({ type: 'error', code: 'failed' });
  });

  it('explains a missing key', async () => {
    await app.close();
    start(null);
    vi.stubEnv('ANTHROPIC_CONFIG_DIR', '/nowhere');
    expect((await ask()).last).toMatchObject({ code: 'not_connected' });
    expect(await status()).toHaveProperty('message', expect.stringMatching(/No .*key/));
    vi.unstubAllEnvs();
  });

  it('explains that Claude can’t be reached', async () => {
    await fake.close();
    expect((await ask()).last).toHaveProperty('message', expect.stringMatching(/internet/));
  });

  it('checks the sign-in', async () => {
    expect(await status()).toEqual({ ok: true });
    fake.failModels({ status: 401, type: 'authentication_error', message: 'bad' });
    expect(await status()).toMatchObject({ ok: false });
  });
});

it('computes extension IDs the way Chrome does', () => {
  expect(extensionIdFor('c:\\rulex', 'win32')).toBe(extensionIdFor('C:\\rulex', 'win32'));
  expect(extensionIdFor('/home/me/rulex', 'linux')).toMatch(/^[a-p]{32}$/);
});
