import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeAnswer {
  /** The "delta" of each chunk. */
  deltas?: object[];
  finish?: string | null;
  error?: { status: number; body: string; headers?: Record<string, string> };
  /** Sent as it is, for services that break the format. */
  raw?: { type: string; body: string };
  /** Sends the start and then nothing more. */
  hang?: boolean;
}

interface ChatBody {
  model: string;
  stream: boolean;
  messages: { role: string; content: unknown; tool_calls?: unknown; tool_call_id?: string }[];
  tools?: { function: { name: string } }[];
}

/** Speaks enough of the OpenAI chat format to stand in for a service such as Red Hat AI. */
export async function startFakeChat() {
  /** Without the two requests of the start-up check. */
  const requests: ChatBody[] = [];
  const headers: Record<string, unknown>[] = [];
  const answers: FakeAnswer[] = [];
  const checks = {
    count: 0,
    tools: { deltas: [call(0, 'c1', 'read_page', '{}')], finish: 'tool_calls' } as FakeAnswer,
    picture: { deltas: [{ content: 'Red.' }] } as FakeAnswer,
  };
  let closedEarly = 0;

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      headers.push({ ...request.headers, url: request.url });
      const body = JSON.parse(Buffer.concat(chunks).toString()) as ChatBody;
      response.on('close', () => {
        if (!response.writableEnded) closedEarly++;
      });
      if (body.messages[0]?.role === 'system') {
        requests.push(body);
        send(response, answers.shift() ?? { deltas: [{ content: 'Nothing planned.' }] });
      } else {
        checks.count++;
        send(response, body.tools ? checks.tools : checks.picture);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`,
    requests,
    headers,
    checks,
    plan: (...next: FakeAnswer[]) => {
      answers.push(...next);
    },
    closedEarly: () => closedEarly,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export function call(index: number, id: string, name: string, input: string) {
  return { tool_calls: [{ index, id, type: 'function', function: { name, arguments: input } }] };
}

function send(response: ServerResponse, answer: FakeAnswer) {
  const { deltas = [], finish = 'stop', error, raw, hang } = answer;
  if (error) {
    response.writeHead(error.status, { 'content-type': 'application/json', ...error.headers });
    response.end(error.body);
    return;
  }
  response.setHeader('content-type', raw?.type ?? 'text/event-stream; charset=utf-8');
  if (raw) {
    response.end(raw.body);
    return;
  }
  const event = (choice: object) =>
    response.write(`data: ${JSON.stringify({ choices: [{ index: 0, ...choice }] })}\n\n`);
  for (const delta of deltas) event({ delta, finish_reason: null });
  if (hang) return;
  if (finish !== null) {
    event({ delta: {}, finish_reason: finish });
    response.write('data: {"choices":[],"usage":{"total_tokens":1}}\n\n');
    response.write('data: [DONE]\n\n');
  }
  response.end();
}
