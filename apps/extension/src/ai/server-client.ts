import {
  isReplyEvent,
  isServerStatus,
  SERVER_PORT,
  type AgentMessage,
  type ReplyEvent,
  type ServerStatus,
} from '@rulex/protocol';

/** The RULEX server, which holds the API key and talks to Claude. */
export interface ServerClient {
  status: () => Promise<ServerStatus>;
  /** Problems arrive as an `error` event; rejects only when aborted. */
  reply: (messages: AgentMessage[], signal: AbortSignal) => AsyncGenerator<ReplyEvent>;
}

const STATUS_TIMEOUT_MS = 15_000;

const NOT_RUNNING =
  'The RULEX server isn’t running. Open a terminal in the RULEX folder and run “npm run server”.';
const REFUSED =
  'The RULEX server doesn’t recognise this copy of the extension. Load it from the same RULEX folder the server runs in.';

export function createServerClient(
  request: typeof fetch = (input, init) => fetch(input, init),
): ServerClient {
  const post = (path: string, body: object, signal: AbortSignal) =>
    request(`http://127.0.0.1:${String(SERVER_PORT)}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });

  return {
    status: async () => {
      try {
        const response = await post('/v1/status', {}, AbortSignal.timeout(STATUS_TIMEOUT_MS));
        if (response.status === 403) return { ok: false, message: REFUSED };
        const status: unknown = await response.json();
        return isServerStatus(status) ? status : { ok: false, message: NOT_RUNNING };
      } catch {
        return { ok: false, message: NOT_RUNNING };
      }
    },

    async *reply(messages, signal) {
      let response: Response;
      try {
        response = await post('/v1/reply', { messages }, signal);
      } catch (error) {
        if (signal.aborted) throw error;
        yield { type: 'error', code: 'not_connected', message: NOT_RUNNING };
        return;
      }
      if (response.status === 403) {
        yield { type: 'error', code: 'not_connected', message: REFUSED };
        return;
      }
      if (response.status === 413) {
        yield {
          type: 'error',
          code: 'failed',
          message: 'This chat has become too long. Start a new chat to continue.',
        };
        return;
      }

      try {
        if (response.ok && response.body) {
          for await (const line of readLines(response.body)) {
            const event: unknown = JSON.parse(line);
            if (!isReplyEvent(event)) break;
            yield event;
            if (event.type !== 'text') return;
          }
        }
      } catch (error) {
        if (signal.aborted) throw error;
      }
      yield { type: 'error', code: 'failed', message: 'The reply was cut off. Try again.' };
    },
  };
}

async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const lines = (rest + decoder.decode(value, { stream: true })).split('\n');
      rest = lines.pop() ?? '';
      yield* lines;
    }
  } finally {
    // Also ends the request when the reader stops halfway.
    await reader.cancel().catch(() => undefined);
  }
}
