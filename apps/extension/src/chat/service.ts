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
}

export interface ChatService {
  readonly connected: boolean;
  /** Resolves to the complete reply; rejects with a ChatServiceError where possible. */
  reply: (messages: readonly Message[], options: ReplyOptions) => Promise<string>;
}

/** Used until the AI integration (Phase 5) exists. It never invents a reply. */
export const unconnectedService: ChatService = {
  connected: false,
  reply: () =>
    Promise.reject(
      new ChatServiceError(
        'NOT_CONNECTED',
        'Your message is saved on this device, but this version of RULEX can’t reply yet.',
      ),
    ),
};
