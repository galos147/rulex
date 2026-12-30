import type { ReplyEvent } from '@rulex/protocol';
import { describe, expect, it } from 'vitest';
import { createServerClient } from '@/ai/server-client';

const encoder = new TextEncoder();

/** A response whose body arrives in exactly these pieces. */
function streamed(pieces: Uint8Array[], breaks = false) {
  let next = 0;
  return new Response(
    new ReadableStream({
      pull: (controller) => {
        const piece = pieces[next++];
        if (piece) controller.enqueue(piece);
        else if (breaks) controller.error(new Error('Connection lost'));
        else controller.close();
      },
    }),
  );
}

async function collect(respond: () => Promise<Response>) {
  const events: ReplyEvent[] = [];
  for await (const event of createServerClient(respond).reply([], new AbortController().signal)) {
    events.push(event);
  }
  return events;
}

describe('server client', () => {
  it('reads events that are split anywhere, even inside a letter', async () => {
    const events = [
      { type: 'text', text: 'שלום' },
      { type: 'done', stopReason: 'end_turn', content: [] },
    ];
    const bytes = encoder.encode(events.map((event) => `${JSON.stringify(event)}\n`).join(''));
    const pieces = [...bytes].map((byte) => Uint8Array.of(byte));
    expect(await collect(() => Promise.resolve(streamed(pieces)))).toEqual(events);
  });

  it.each([
    ['ends early', '{"type":"text","text":"Hi"}\n', false],
    ['breaks off', '{"type":"text","text":"Hi"}\n', true],
    ['is not what was agreed', '{"type":"surprise"}\n', false],
    ['is not JSON', '<html>\n', false],
  ])('says so when the reply %s', async (_, body, breaks) => {
    const events = await collect(() => Promise.resolve(streamed([encoder.encode(body)], breaks)));
    expect(events.at(-1)).toMatchObject({ type: 'error', code: 'failed' });
  });

  it('explains a server that is not running or refuses', async () => {
    const down = () => Promise.reject(new TypeError('Failed to fetch'));
    const refusing = () => Promise.resolve(new Response('{}', { status: 403 }));
    expect(await collect(down)).toMatchObject([{ code: 'not_connected' }]);
    expect(await collect(refusing)).toMatchObject([{ code: 'not_connected' }]);
    expect(await createServerClient(down).status()).toMatchObject({ ok: false });
    expect(await createServerClient(refusing).status()).toMatchObject({ ok: false });
    const running = () => Promise.resolve(new Response('{"ok":true}'));
    expect(await createServerClient(running).status()).toEqual({ ok: true });
  });
});
