import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeReply {
  /** Content blocks in API format. Text is streamed in two pieces. */
  content?: Record<string, unknown>[];
  stopReason?: string;
  /** Answers with an HTTP error instead. */
  error?: { status: number; type: string; message: string; headers?: Record<string, string> };
  /** Sends the start and then nothing more. */
  hang?: boolean;
}

/** Speaks enough of the Claude API for the real SDK to talk to it. */
export async function startFakeClaude() {
  const requests: { headers: Record<string, unknown>; body: Record<string, unknown> }[] = [];
  const replies: FakeReply[] = [];
  let closedEarly = 0;
  let modelError: FakeReply['error'];

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const isMessage = request.url?.startsWith('/v1/messages') ?? false;
      const reply: FakeReply = isMessage
        ? (replies.shift() ?? { content: [{ type: 'text', text: 'Nothing planned.' }] })
        : modelError
          ? { error: modelError }
          : {};
      if (isMessage) {
        const body = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
        requests.push({ headers: request.headers, body });
      }
      if (reply.error) {
        const { status, type, message, headers } = reply.error;
        response.writeHead(status, {
          'content-type': 'application/json',
          'x-should-retry': 'false',
          ...headers,
        });
        response.end(JSON.stringify({ type: 'error', error: { type, message } }));
        return;
      }
      if (!isMessage) {
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ type: 'model', id: 'claude-opus-5-6' }));
        return;
      }
      response.on('close', () => {
        if (!response.writableEnded) closedEarly++;
      });
      response.setHeader('content-type', 'text/event-stream');
      const send = (event: { type: string; [field: string]: unknown }) =>
        response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      const usage = { input_tokens: 1, output_tokens: 1 };
      send({
        type: 'message_start',
        message: {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'claude-opus-5-6',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage,
        },
      });
      for (const [index, block] of (reply.content ?? []).entries()) {
        const text = typeof block.text === 'string' ? block.text : null;
        const start =
          text !== null
            ? { ...block, text: '' }
            : 'input' in block
              ? { ...block, input: {} }
              : block;
        send({ type: 'content_block_start', index, content_block: start });
        if (text !== null) {
          const middle = Math.ceil(text.length / 2);
          for (const part of [text.slice(0, middle), text.slice(middle)]) {
            send({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: part } });
          }
        } else if ('input' in block) {
          const delta = { type: 'input_json_delta', partial_json: JSON.stringify(block.input) };
          send({ type: 'content_block_delta', index, delta });
        }
        send({ type: 'content_block_stop', index });
      }
      if (reply.hang) return;
      const stop_reason = reply.stopReason ?? 'end_turn';
      send({ type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage });
      send({ type: 'message_stop' });
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
    requests,
    /** Answers to the next requests, in order. */
    plan: (...next: FakeReply[]) => {
      replies.push(...next);
    },
    failModels: (error: FakeReply['error']) => {
      modelError = error;
    },
    closedEarly: () => closedEarly,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
