import { isPageSnapshot, type PageSnapshot } from '@/dom/types';
import { isRecord } from '@/guards';

/** Every message RULEX sends inside the extension, and the shape of its reply. */
export interface MessageContract {
  'background/ping': { service: 'background'; version: string };
  'content/ping': { service: 'content'; ready: true };
  'content/read-page': PageSnapshot;
}

export type MessageType = keyof MessageContract;

export interface RulexRequest<T extends MessageType = MessageType> {
  channel: typeof CHANNEL;
  type: T;
}

const ERROR_CODES = [
  'NO_RECEIVER',
  'TIMEOUT',
  'TRANSPORT_FAILED',
  'INVALID_RESPONSE',
  'UNKNOWN_MESSAGE',
  'HANDLER_FAILED',
] as const;

export type MessageErrorCode = (typeof ERROR_CODES)[number];

export interface MessageError {
  code: MessageErrorCode;
  message: string;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: MessageError };

const CHANNEL = 'rulex';

/** One guard per message type; the compiler requires an entry for each contract key. */
const replyGuards: {
  [T in MessageType]: (data: unknown) => data is MessageContract[T];
} = {
  'background/ping': (data): data is MessageContract['background/ping'] =>
    isRecord(data) && data.service === 'background' && typeof data.version === 'string',
  'content/ping': (data): data is MessageContract['content/ping'] =>
    isRecord(data) && data.service === 'content' && data.ready === true,
  'content/read-page': isPageSnapshot,
};

export function createRequest<T extends MessageType>(type: T): RulexRequest<T> {
  return { channel: CHANNEL, type };
}

export function failure(code: MessageErrorCode, message: string): Result<never> {
  return { ok: false, error: { code, message } };
}

/** True for anything on the RULEX channel, including types this build does not know. */
export function isRulexMessage(value: unknown): value is { channel: typeof CHANNEL } {
  return isRecord(value) && value.channel === CHANNEL;
}

export function isRulexRequest(value: unknown): value is RulexRequest {
  return (
    isRecord(value) &&
    value.channel === CHANNEL &&
    typeof value.type === 'string' &&
    Object.hasOwn(replyGuards, value.type)
  );
}

export function parseReply<T extends MessageType>(
  type: T,
  reply: unknown,
): Result<MessageContract[T]> {
  if (isRecord(reply)) {
    if (reply.ok === true && replyGuards[type](reply.data)) return { ok: true, data: reply.data };
    if (reply.ok === false && isMessageError(reply.error)) {
      return { ok: false, error: reply.error };
    }
  }
  return failure('INVALID_RESPONSE', `Received an invalid reply to "${type}".`);
}

function isMessageError(value: unknown): value is MessageError {
  return (
    isRecord(value) &&
    typeof value.message === 'string' &&
    ERROR_CODES.some((code) => code === value.code)
  );
}
