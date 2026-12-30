import type { ReadableStore } from '@/store';
import type { Message } from './types';

export type ChatErrorCode = 'NOT_CONNECTED' | 'STOPPED' | 'NO_REPLY' | 'FAILED';

export interface ChatFailure {
  code: ChatErrorCode;
  message: string;
}

export class ChatServiceError extends Error {
  constructor(
    readonly code: ChatErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ChatServiceError';
  }
}

export interface ReplyOptions {
  signal: AbortSignal;
  /** Called with each new piece of text while the reply streams in. */
  onText: (chunk: string) => void;
  /** Called with what RULEX is doing, such as reading the page, and null when that is over. */
  onActivity: (activity: string | null) => void;
}

/** Whether RULEX can currently get replies. */
export type Connection = { status: 'checking' | 'ready' } | { status: 'offline'; message: string };

export interface ChatService {
  readonly connection: ReadableStore<Connection>;
  /** Resolves to the complete reply; rejects with a ChatServiceError where possible. */
  reply: (messages: readonly Message[], options: ReplyOptions) => Promise<string>;
}
