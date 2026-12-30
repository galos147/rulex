import type { AgentMessage, ReplyEvent } from '@rulex/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOtherModel } from '../src/other-model.ts';
import { readSettings } from '../src/settings.ts';
import { call, startFakeChat } from './fake-chat.ts';

const HELLO: AgentMessage[] = [{ role: 'user', content: 'Hello' }];
const TOKEN = 'secret-token';

let fake: Awaited<ReturnType<typeof startFakeChat>>;
let model: ReturnType<typeof createOtherModel>;
const log = vi.fn<(message: string) => void>();

beforeEach(async () => {
  fake = await startFakeChat();
  model = createOtherModel({ url: fake.url, name: 'granite', token: TOKEN }, log);
});
afterEach(async () => {
  await fake.close();
  log.mockReset();
});

async function ask(messages = HELLO, signal = new AbortController().signal) {
  const events: ReplyEvent[] = [];
  for await (const event of model.reply(messages, signal)) events.push(event);
  return { events, last: events.at(-1) };
}
const logged = () => log.mock.calls.flat().join('\n');

describe('settings', () => {
  const read = (url?: string, name?: string, token?: string) =>
    readSettings({ RULEX_MODEL_URL: url, RULEX_MODEL_NAME: name, RULEX_MODEL_TOKEN: token });

  it('uses Claude when nothing else is filled in', () => {
    expect(read()).toEqual({ use: 'claude' });
    expect(read(' ', '', '')).toEqual({ use: 'claude' });
  });

  it.each([
    ['https://ai.example', 'https://ai.example/v1'],
    ['https://ai.example/v1/', 'https://ai.example/v1'],
    ['https://ai.example/team/m/v1/chat/completions', 'https://ai.example/team/m/v1'],
    ['http://localhost:8000/v1', 'http://localhost:8000/v1'],
  ])('understands the address %s', (address, url) => {
    expect(read(address, 'm', ' t ')).toEqual({
      use: 'other',
      other: { url, name: 'm', token: 't' },
    });
  });

  it.each([
    ['https://ai.example', '', 't', /MODEL_NAME is empty/],
    ['', 'm', 't', /MODEL_URL is empty/],
    ['', '', 't', /MODEL_URL is empty/],
    ['ai.example', 'm', 't', /starting with https/],
    ['http://ai.example/v1', 'm', 't', /could read your token/],
  ])('does not fall back to Claude for %j %j %j', (url, name, token, message) => {
    const settings = read(url, name, token);
    expect(settings.use === 'nothing' && settings.message).toMatch(message);
  });
});

describe('the start-up check', () => {
  it('runs once and finds out what the model can do', async () => {
    expect(await Promise.all([model.status(), model.status()])).toEqual([
      { ok: true },
      { ok: true },
    ]);
    await ask();
    expect(fake.checks.count).toBe(2);
    expect(fake.headers[0]).toMatchObject({
      authorization: `Bearer ${TOKEN}`,
      url: '/v1/chat/completions',
    });
    expect(fake.requests[0]).toMatchObject({ model: 'granite', stream: true });
    expect(fake.requests[0]?.tools).toHaveLength(14);
    expect(fake.requests[0]?.messages[0]?.content).toContain('- screenshot');
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    { error: { status: 400, body: '{"error":{"message":"not a multimodal model"}}' } },
    { error: { status: 500, body: 'oops' } },
    { deltas: [{ content: 'I see no picture.' }] },
  ])('leaves out screenshots when the model can’t see (%j)', async (answer) => {
    fake.checks.picture = answer;
    expect(await model.status()).toEqual({ ok: true });
    await ask();
    const names = fake.requests[0]?.tools?.map((tool) => tool.function.name);
    expect(names).toHaveLength(13);
    expect(names).not.toContain('screenshot');
    expect(fake.requests[0]?.messages[0]?.content).not.toContain('- screenshot');
    expect(logged()).toContain('can’t see pictures');
  });

  it('explains that tools are turned off', async () => {
    const message =
      '"auto" tool choice requires --enable-auto-tool-choice and --tool-call-parser to be set';
    fake.checks.tools = { error: { status: 400, body: JSON.stringify({ message }) } };
    expect(await model.status()).toMatchObject({
      message: expect.stringMatching(/use tools/) as string,
    });
  });

  it('warns when the model ignores tools', async () => {
    fake.checks.tools = { deltas: [{ content: '<tool_call>' }] };
    expect(await model.status()).toEqual({ ok: true });
    expect(logged()).toContain('didn’t use a tool');
  });

  it('says that it is waiting for a slow model', async () => {
    fake.checks.tools = { hang: true };
    model = createOtherModel({ url: fake.url, name: 'granite', token: null }, log, 20);
    expect(await model.status()).toMatchObject({
      message: expect.stringMatching(/Waiting for/) as string,
    });
  });

  it('checks again after the token stopped working', async () => {
    await model.status();
    fake.plan({ error: { status: 401, body: `Bad token ${TOKEN}` } });
    expect((await ask()).last).toMatchObject({ code: 'not_connected' });
    expect(logged()).toContain('Bad token [token]');
    fake.checks.tools = { error: { status: 401, body: 'expired' } };
    expect(await model.status()).toMatchObject({ ok: false });
    fake.checks.tools = { deltas: [call(0, 'a', 'read_page', '{}')] };
    expect(await model.status()).toEqual({ ok: true });
  });
});

describe('replying', () => {
  it('streams text without the model’s private reasoning', async () => {
    fake.plan({
      deltas: [
        { role: 'assistant', content: '' },
        { reasoning_content: 'Hm' },
        { content: '<thi' },
        { content: 'nk>secret</th' },
        { content: 'ink>\n\nHi ' },
        { content: 'there' },
      ],
    });
    const { events } = await ask();
    expect(events).toEqual([
      { type: 'text', text: 'Hi ' },
      { type: 'text', text: 'there' },
      { type: 'done', stopReason: 'end_turn', content: [{ type: 'text', text: 'Hi there' }] },
    ]);
  });

  it('keeps an answer that only looks like reasoning at first', async () => {
    fake.plan({ deltas: [{ content: '<' }] });
    expect((await ask()).last).toHaveProperty('content', [{ type: 'text', text: '<' }]);
  });

  it('puts tool calls together from pieces', async () => {
    fake.plan({
      deltas: [
        { content: 'Clicking.' },
        call(0, 'a', 'left_click', ''),
        { tool_calls: [{ index: 0, function: { arguments: '{"ref":' } }] },
        { tool_calls: [{ index: 0, function: { arguments: '"[e12]"}' } }] },
        call(1, 'b', 'scroll', '{"scroll_direction":"down"}'),
        call(2, 'c', 'navigate', '{"url":'),
      ],
      // Some services say this even when there are tool calls.
      finish: 'stop',
    });
    const target = { type: 'ref', ref: 'e12' };
    expect((await ask()).last).toEqual({
      type: 'done',
      stopReason: 'tool_use',
      content: [
        { type: 'text', text: 'Clicking.' },
        { type: 'tool_use', id: 'a', name: 'left_click', input: { target } },
        { type: 'tool_use', id: 'b', name: 'scroll', input: { scroll_direction: 'down' } },
        { type: 'tool_use', id: 'c', name: 'navigate', input: {} },
      ],
    });
  });

  it('runs no tools from an answer that was cut off', async () => {
    fake.plan({ deltas: [call(0, 'a', 'type', '{"text":"ab')], finish: 'length' });
    expect((await ask()).last).toEqual({ type: 'done', stopReason: 'max_tokens', content: [] });
  });

  it('sends results back, with only the latest screenshot', async () => {
    const image = (data: string) => ({
      type: 'image',
      source: { type: 'base64', media_type: 'image/webp', data },
    });
    const state = {
      type: 'browser_state',
      tabs: [{ tab_id: '1', title: 'Shop', url: 'https://a/' }],
    };
    const result = (id: string, content: unknown) => ({
      type: 'tool_result',
      tool_use_id: id,
      content,
      is_error: false,
    });
    const shot = (id: string) => ({ type: 'tool_use', id, name: 'screenshot', input: {} });
    const target = { type: 'ref', ref: 'e1' };
    const messages: AgentMessage[] = [
      ...HELLO,
      { role: 'assistant', content: [{ type: 'text', text: 'Looking.' }, shot('a')] },
      { role: 'user', content: [result('a', [image('OLD'), state])] },
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'b', name: 'hover', input: { target } }, shot('c')],
      },
      { role: 'user', content: [result('b', 'Error: gone'), result('c', [image('NEW')])] },
    ];
    await ask(messages);
    const [, ...sent] = fake.requests[0]?.messages ?? [];
    const toolCall = (id: string, name: string, input: string) => ({
      id,
      type: 'function',
      function: { name, arguments: input },
    });
    expect(sent).toEqual([
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Looking.', tool_calls: [toolCall('a', 'screenshot', '{}')] },
      {
        role: 'tool',
        tool_call_id: 'a',
        content:
          'This older screenshot is no longer shown.\nCurrent page: {"title":"Shop","url":"https://a/"}',
      },
      {
        role: 'assistant',
        content: null,
        tool_calls: [toolCall('b', 'hover', '{"ref":"e1"}'), toolCall('c', 'screenshot', '{}')],
      },
      { role: 'tool', tool_call_id: 'b', content: 'Error: gone' },
      { role: 'tool', tool_call_id: 'c', content: 'The screenshot follows below.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: expect.stringContaining('not from the user') as string },
          { type: 'image_url', image_url: { url: 'data:image/webp;base64,NEW' } },
        ],
      },
    ]);

    fake.checks.picture = { error: { status: 400, body: 'no' } };
    model = createOtherModel({ url: fake.url, name: 'granite', token: null }, log);
    await ask(messages);
    expect(JSON.stringify(fake.requests[1])).not.toContain('NEW');
    expect(fake.headers.at(-1)).not.toHaveProperty('authorization');
  });

  it('leaves out old readings when there is too much text', async () => {
    const readings = (size: number): AgentMessage[] => [
      ...HELLO,
      ...['a', 'b', 'c', 'd'].flatMap((id): AgentMessage[] => [
        { role: 'assistant', content: [{ type: 'tool_use', id, name: 'read_page', input: {} }] },
        {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: id,
              content: [{ type: 'text', text: id.repeat(size) }],
            },
          ],
        },
      ]),
    ];
    const kept = (index: number) =>
      fake.requests[index]?.messages
        .filter(({ role }) => role === 'tool')
        .map(({ content }) => String(content)[0])
        .join('');
    await ask(readings(1000));
    expect(kept(0)).toBe('abcd');
    await ask(readings(30_000));
    expect(kept(1)).toBe('[bcd');

    // A model that can take in less gets a second, shorter request.
    fake.plan({ error: { status: 400, body: 'maximum context length is 4096 tokens' } });
    expect((await ask(readings(1000))).last).toMatchObject({ type: 'done' });
    expect([kept(2), kept(3)]).toEqual(['abcd', '[[cd']);
  });

  it('stops the model when the user stops the reply', async () => {
    fake.plan({ deltas: [{ content: 'Once' }], hang: true });
    const abort = new AbortController();
    const events = model.reply(HELLO, abort.signal);
    expect((await events.next()).value).toEqual({ type: 'text', text: 'Once' });
    abort.abort();
    expect(await events.next()).toEqual({ done: true, value: undefined });
    await vi.waitFor(() => {
      expect(fake.closedEarly()).toBe(1);
    });
  });
});

describe('problems', () => {
  it.each([
    [401, 'no', 'not_connected', /token/],
    [403, 'no', 'not_connected', /isn’t allowed/],
    [404, 'no', 'not_connected', /wasn’t found/],
    [302, '', 'not_connected', /wasn’t found/],
    [429, 'slow', 'failed', /in 12 seconds/],
    [503, 'busy', 'failed', /still starting/],
    [400, 'This model’s maximum context length is 8192 tokens', 'failed', /more text/],
    [413, 'big', 'failed', /more text/],
    [500, 'secret internals', 'failed', /reported a problem/],
  ])('explains HTTP %i %s', async (status, body, code, text) => {
    const error = { status, body, headers: { 'retry-after': '12', location: '/login' } };
    fake.plan({ error }, { error });
    const { events } = await ask();
    expect(events).toEqual([
      {
        type: 'error',
        code,
        message: expect.stringMatching(text) as string,
        // Only these pass by themselves.
        ...([429, 503].includes(status) ? { retryAfter: status === 429 ? 12 : 0 } : {}),
      },
    ]);
    expect(log).toHaveBeenCalledOnce();
  });

  it.each([
    [{ raw: { type: 'text/html', body: '<html>' } }, /wasn’t found/],
    [{ raw: { type: 'text/event-stream', body: 'data: {"broken' } }, /unreadable/],
    [
      { raw: { type: 'text/event-stream', body: 'data: {"error":{"code":429,"message":"x"}}\n' } },
      /Too many/,
    ],
    [{ deltas: [{ content: 'Half' }], finish: null }, /cut off/],
    [{ finish: 'content_filter' }, /safety check/],
  ])('never takes a broken answer for a finished one (%j)', async (answer, text) => {
    fake.plan(answer);
    expect((await ask()).last).toMatchObject({
      type: 'error',
      message: expect.stringMatching(text) as string,
    });
  });

  it('explains that the service can’t be reached', async () => {
    await fake.close();
    expect(await model.status()).toMatchObject({
      message: expect.stringMatching(/can’t reach/) as string,
    });
  });
});
