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

export function notConnected(message: string): ReplyError {
  return { type: 'error', code: 'not_connected', message };
}
