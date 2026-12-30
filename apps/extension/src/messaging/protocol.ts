import {
  isActionRequest,
  isActionResult,
  isSetValueRequest,
  isTargetQuestion,
  isTargetReport,
  type ActionRequest,
  type ActionResult,
  type SetValueRequest,
  type TargetQuestion,
  type TargetReport,
} from '@/actions/types';
import { isPageSnapshot, isPrivateAreas, type PageSnapshot, type PrivateAreas } from '@/dom/types';
import { isRecord } from '@/guards';
import {
  isCaptureRequest,
  isCaptureResult,
  type CaptureRequest,
  type CaptureResult,
} from '@/screenshot/types';

/** Every message RULEX sends inside the extension: what it carries and what comes back. */
export interface MessageContract {
  'background/ping': { payload: null; reply: { service: 'background'; version: string } };
  'background/capture': { payload: CaptureRequest; reply: CaptureResult };
  'background/act': { payload: ActionRequest; reply: ActionResult };
  'content/ping': { payload: null; reply: { service: 'content'; ready: true } };
  'content/read-page': { payload: null; reply: PageSnapshot };
  'content/private-areas': { payload: null; reply: PrivateAreas };
  'content/inspect-target': { payload: TargetQuestion; reply: TargetReport };
  /** Replies with what the field holds now. */
  'content/set-value': { payload: SetValueRequest; reply: string };
}

export type MessageType = keyof MessageContract;
export type Payload<T extends MessageType> = MessageContract[T]['payload'];
export type Reply<T extends MessageType> = MessageContract[T]['reply'];

export interface RulexRequest<T extends MessageType = MessageType> {
  channel: typeof CHANNEL;
  type: T;
  payload: Payload<T>;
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

const isNull = (value: unknown): value is null => value === null;

/** The compiler requires guards for every message in the contract. */
const guards: {
  [T in MessageType]: {
    payload: (value: unknown) => value is Payload<T>;
    reply: (value: unknown) => value is Reply<T>;
  };
} = {
  'background/ping': {
    payload: isNull,
    reply: (value): value is Reply<'background/ping'> =>
      isRecord(value) && value.service === 'background' && typeof value.version === 'string',
  },
  'background/capture': { payload: isCaptureRequest, reply: isCaptureResult },
  'background/act': { payload: isActionRequest, reply: isActionResult },
  'content/ping': {
    payload: isNull,
    reply: (value): value is Reply<'content/ping'> =>
      isRecord(value) && value.service === 'content' && value.ready === true,
  },
  'content/read-page': { payload: isNull, reply: isPageSnapshot },
  'content/private-areas': { payload: isNull, reply: isPrivateAreas },
  'content/inspect-target': { payload: isTargetQuestion, reply: isTargetReport },
  'content/set-value': {
    payload: isSetValueRequest,
    reply: (value): value is string => typeof value === 'string',
  },
};

export function createRequest<T extends MessageType>(
  type: T,
  ...[payload]: Payload<T> extends null ? [] : [Payload<T>]
): RulexRequest<T> {
  return { channel: CHANNEL, type, payload: payload ?? null };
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
    Object.hasOwn(guards, value.type) &&
    guards[value.type as MessageType].payload(value.payload)
  );
}

export function parseReply<T extends MessageType>(type: T, reply: unknown): Result<Reply<T>> {
  if (isRecord(reply)) {
    if (reply.ok === true && guards[type].reply(reply.data)) return { ok: true, data: reply.data };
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
