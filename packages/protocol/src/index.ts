/** What the extension and its server say to each other. */

export const SERVER_PORT = 8787;

/** A piece of a message in the format of the Claude API. The extension reads only what it needs. */
export interface ContentBlock {
  type: string;
  [field: string]: unknown;
}

export interface AgentMessage {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
}

export interface ReplyRequest {
  messages: AgentMessage[];
}

/** `not_connected` means nothing will work until the user fixes the setup. */
export type ReplyErrorCode = 'not_connected' | 'failed';

export interface ReplyError {
  type: 'error';
  code: ReplyErrorCode;
  /** Written for the user. */
  message: string;
  /** The same request may work after this many seconds. Absent when trying again is no use. */
  retryAfter?: number;
}

/** Sent one per line while Claude answers. The last one is always `done` or `error`. */
export type ReplyEvent =
  | { type: 'text'; text: string }
  /** `content` goes back unchanged in the next request when Claude asked for tools. */
  | { type: 'done'; stopReason: string; content: ContentBlock[] }
  | ReplyError;

export type ServerStatus = { ok: true } | { ok: false; message: string };

export function isReplyRequest(value: unknown): value is ReplyRequest {
  return (
    isRecord(value) &&
    Array.isArray(value.messages) &&
    value.messages.length > 0 &&
    value.messages.every(isAgentMessage)
  );
}

export function isReplyEvent(value: unknown): value is ReplyEvent {
  if (!isRecord(value)) return false;
  switch (value.type) {
    case 'text':
      return typeof value.text === 'string';
    case 'done':
      return typeof value.stopReason === 'string' && isContent(value.content);
    case 'error':
      return (
        (value.code === 'not_connected' || value.code === 'failed') &&
        typeof value.message === 'string' &&
        (value.retryAfter === undefined || typeof value.retryAfter === 'number')
      );
    default:
      return false;
  }
}

export function isServerStatus(value: unknown): value is ServerStatus {
  return (
    isRecord(value) &&
    (value.ok === true || (value.ok === false && typeof value.message === 'string'))
  );
}

function isAgentMessage(value: unknown): value is AgentMessage {
  return (
    isRecord(value) &&
    (value.role === 'user' || value.role === 'assistant') &&
    (typeof value.content === 'string' || isContent(value.content))
  );
}

function isContent(value: unknown): value is ContentBlock[] {
  return (
    Array.isArray(value) &&
    value.every((block) => isRecord(block) && typeof block.type === 'string')
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
