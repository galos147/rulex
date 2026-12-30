import type { AgentMessage, ReplyError, ReplyEvent, ServerStatus } from '@rulex/protocol';

/** The language model behind RULEX. */
export interface Model {
  /** For the user, such as "Claude". */
  name: string;
  /** Checks that the model can be used. */
  status: () => Promise<ServerStatus>;
  /** Never throws; problems arrive as an `error` event. */
  reply: (messages: AgentMessage[], signal: AbortSignal) => AsyncGenerator<ReplyEvent>;
}

export function failed(message: string): ReplyError {
  return { type: 'error', code: 'failed', message };
}

/** For problems that usually pass by themselves. */
export function busy(message: string, retryAfter = 0): ReplyError {
  return { ...failed(message), retryAfter: Math.max(retryAfter, 0) };
}

export function notConnected(message: string): ReplyError {
  return { type: 'error', code: 'not_connected', message };
}
