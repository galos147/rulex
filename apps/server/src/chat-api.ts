import type { OtherModelSettings } from './settings.ts';

/** The parts of the OpenAI chat format RULEX uses. Many services speak it, Red Hat AI among them. */
export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | ChatPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ChatToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export type ChatPart =
  { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

export interface ChatToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ChatTool {
  type: 'function';
  function: { name: string; description: string; parameters: object };
}

export interface ChatAnswer {
  text: string;
  toolCalls: ChatToolCall[];
  /** "stop", "tool_calls", "length" or "content_filter"; some services have others. */
  finishReason: string;
}

/** The service answered, but not with a reply. The message is for the log, not for the user. */
export class ChatApiError extends Error {
  readonly status: number;
  readonly retryAfter: number;

  constructor(status: number, detail: string, retryAfter = 0) {
    super(`The model service answered ${String(status)}: ${detail.slice(0, 1000)}`);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/** Asks for one answer. Yields its text while it arrives and returns the whole. */
export async function* streamChat(
  { url, name, token }: OtherModelSettings,
  messages: ChatMessage[],
  tools: ChatTool[],
  signal: AbortSignal,
): AsyncGenerator<string, ChatAnswer> {
  const response = await fetch(`${url}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({
      model: name,
      messages,
      stream: true,
      ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
    }),
    signal,
    // A redirect usually leads to a sign-in page, which has no use for a chat.
    redirect: 'manual',
  });
  if (!response.ok) {
    const retryAfter = Number(response.headers.get('retry-after')) || 0;
    throw new ChatApiError(response.status, await response.text(), retryAfter);
  }
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    await response.body?.cancel();
    throw new ChatApiError(response.status, 'This is not a stream of chat events.');
  }

  const answer: ChatAnswer = { text: '', toolCalls: [], finishReason: '' };
  const withoutThoughts = createThoughtFilter();
  const add = (text: string) => {
    answer.text += text;
    return text;
  };
  let ended = false;
  for await (const data of readEvents(response.body)) {
    if (data === '[DONE]') {
      ended = true;
      break;
    }
    const chunk = JSON.parse(data) as Chunk;
    if (chunk.error) {
      const { code, message } = chunk.error;
      throw new ChatApiError(Number(code) || 500, message ?? JSON.stringify(chunk.error));
    }
    const choice = chunk.choices?.[0];
    if (!choice) continue;
    if (choice.delta?.content) {
      const text = add(withoutThoughts.next(choice.delta.content));
      if (text) yield text;
    }
    for (const part of choice.delta?.tool_calls ?? []) collectToolCall(answer.toolCalls, part);
    if (choice.finish_reason) answer.finishReason = choice.finish_reason;
  }
  if (!ended && !answer.finishReason) throw new Error('The model service ended the reply halfway.');
  const rest = add(withoutThoughts.end());
  if (rest) yield rest;
  answer.toolCalls = answer.toolCalls.filter((call) => call.function.name !== '');
  return answer;
}

interface Chunk {
  error?: { code?: unknown; message?: string };
  choices?: {
    delta?: { content?: string | null; tool_calls?: ToolCallPart[] | null };
    finish_reason?: string | null;
  }[];
}

interface ToolCallPart {
  index?: number;
  id?: string | null;
  function?: { name?: string | null; arguments?: string | null };
}

/** A tool call arrives in pieces: first its name, then its input bit by bit. */
function collectToolCall(calls: ChatToolCall[], part: ToolCallPart) {
  // Services that leave out the number send each call whole.
  const index = part.index ?? calls.length;
  while (calls.length <= index) {
    calls.push({
      id: `call_${crypto.randomUUID()}`,
      type: 'function',
      function: { name: '', arguments: '' },
    });
  }
  const call = calls[index];
  if (!call) return;
  if (part.id) call.id = part.id;
  if (part.function?.name) call.function.name = part.function.name;
  call.function.arguments += part.function?.arguments ?? '';
}

const OPEN = '<think>';
const CLOSE = '</think>';

/** Some services put the model's private reasoning in front of the answer, between these marks. */
function createThoughtFilter() {
  let state: 'start' | 'thinking' | 'answer' = 'start';
  let held = '';
  const next = (chunk: string): string => {
    if (state === 'answer') return chunk;
    held += chunk;
    if (state === 'start') {
      const beginning = held.trimStart();
      if (beginning.startsWith(OPEN)) state = 'thinking';
      else if (OPEN.startsWith(beginning)) return '';
      else {
        state = 'answer';
        return held;
      }
    }
    const end = held.indexOf(CLOSE);
    if (end === -1) return '';
    state = 'answer';
    return held.slice(end + CLOSE.length).trimStart();
  };
  return { next, end: () => (state === 'start' ? held : '') };
}

/** The data of each server-sent event. */
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  let rest = '';
  const decoder = new TextDecoder();
  for await (const bytes of body) {
    const lines = (rest + decoder.decode(bytes, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) if (line.startsWith('data:')) yield line.slice(5).trim();
  }
  if (rest.startsWith('data:')) yield rest.slice(5).trim();
}
