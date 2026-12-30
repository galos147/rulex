import type { AgentMessage, ReplyEvent } from '@rulex/protocol';
import { describe, expect, it, vi } from 'vitest';
import type { PageTools } from '@/ai/page-tools';
import { createClaudeService } from '@/ai/service';
import type { Message } from '@/chat/types';

const user = (text: string): Message => ({ id: text, role: 'user', text, createdAt: 1 });
const call = (id: string, name = 'read_page') => ({
  type: 'tool_use',
  id,
  name,
  toolset_name: 'browser',
  input: { filter: 'all' },
});
const done = (stopReason: string, content: object[] = []) =>
  ({ type: 'done', stopReason, content }) as ReplyEvent;
const text = (value: string): ReplyEvent => ({ type: 'text', text: value });

/** Each list of events answers one request; the last one repeats. */
function setup(answers: ReplyEvent[][], run?: PageTools['run']) {
  const requests: AgentMessage[][] = [];
  const page = {
    run: vi.fn(run ?? (() => Promise.resolve([{ type: 'text', text: 'Page' }]))),
  };
  const service = createClaudeService({
    server: {
      status: () => Promise.resolve({ ok: true }),
      // eslint-disable-next-line @typescript-eslint/require-await
      async *reply(messages) {
        requests.push(structuredClone(messages));
        yield* answers[requests.length - 1] ?? answers.at(-1) ?? [];
      },
    },
    openPage: () => Promise.resolve(page),
  });
  const abort = new AbortController();
  const texts: string[] = [];
  const activities: (string | null)[] = [];
  const reply = (messages = [user('Hi')]) =>
    service.reply(messages, {
      signal: abort.signal,
      onText: (chunk) => texts.push(chunk),
      onActivity: (activity) => activities.push(activity),
      onQuestion: () => Promise.resolve(false),
    });
  return { service, reply, requests, page, abort, texts, activities };
}

describe('Claude service', () => {
  it('sends the conversation and streams the answer', async () => {
    const { service, reply, requests, texts } = setup([
      [text('Hel'), text('lo'), done('end_turn')],
    ]);
    await expect(
      reply([user('One'), { ...user('Two'), role: 'assistant' }, user('Three')]),
    ).resolves.toBe('Hello');
    expect(texts).toEqual(['Hel', 'lo']);
    expect(requests[0]).toEqual([
      { role: 'user', content: 'One' },
      { role: 'assistant', content: 'Two' },
      { role: 'user', content: 'Three' },
    ]);
    expect(service.connection.getState()).toEqual({ status: 'ready' });
  });

  it('runs a tool and returns the result with Claude’s own blocks unchanged', async () => {
    const content = [{ type: 'thinking', thinking: '', signature: 's' }, call('t1')];
    const { reply, requests, page, activities } = setup([
      [text('Let me look.'), done('tool_use', content)],
      [text('It is a shop.'), done('end_turn')],
    ]);
    await expect(reply()).resolves.toBe('Let me look.\n\nIt is a shop.');
    expect(page.run).toHaveBeenCalledWith('read_page', { filter: 'all' });
    expect(activities).toEqual(['Reading the page…', null]);
    expect(requests[1]?.slice(1)).toEqual([
      { role: 'assistant', content },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 't1',
            toolset_name: 'browser',
            content: [{ type: 'text', text: 'Page' }],
            is_error: false,
          },
        ],
      },
    ]);
  });

  it('reports a failed tool, skips the ones after it and answers them all', async () => {
    const { reply, requests, page } = setup(
      [[done('tool_use', [call('a'), call('b')])], [text('Sorry'), done('end_turn')]],
      () => Promise.reject(new Error('The page is still loading.')),
    );
    await reply();
    expect(page.run).toHaveBeenCalledOnce();
    expect(requests[1]?.at(-1)?.content).toMatchObject([
      { tool_use_id: 'a', is_error: true, content: 'Error: The page is still loading.' },
      {
        tool_use_id: 'b',
        is_error: true,
        content: 'Not executed: an earlier action in this turn failed.',
      },
    ]);
  });

  it('stops asking after a fixed number of rounds', async () => {
    const { reply, requests } = setup([[done('tool_use', [call('t')])]]);
    await expect(reply()).rejects.toThrow('many steps');
    expect(requests).toHaveLength(25);
  });

  it('does not run tools from a reply that was cut off', async () => {
    const { reply, page } = setup([[text('Long'), done('max_tokens', [call('t')])]]);
    await expect(reply()).resolves.toContain('cut off');
    expect(page.run).not.toHaveBeenCalled();
  });

  it('sends nothing more once stopped', async () => {
    const { reply, requests, abort } = setup([[done('tool_use', [call('t')])]], () => {
      abort.abort();
      return Promise.resolve([]);
    });
    await expect(reply()).rejects.toThrow();
    expect(requests).toHaveLength(1);
  });

  it('reports problems, and that the connection is gone', async () => {
    const lost = setup([[{ type: 'error', code: 'not_connected', message: 'No key' }]]);
    await expect(lost.reply()).rejects.toMatchObject({ code: 'NOT_CONNECTED', message: 'No key' });
    expect(lost.service.connection.getState()).toEqual({ status: 'offline', message: 'No key' });

    const busy = setup([[{ type: 'error', code: 'failed', message: 'Busy' }]]);
    await expect(busy.reply()).rejects.toMatchObject({ code: 'FAILED', message: 'Busy' });
    await expect(setup([[done('end_turn')]]).reply()).rejects.toThrow('empty reply');
  });
});
