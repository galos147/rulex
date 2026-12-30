import type { ReadableStore } from '@/store';
import type { Screenshot } from '@/screenshot/types';
import type { Message, Step } from './types';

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

/** Something the user must agree to before RULEX goes on. */
export interface Question {
  title: string;
  detail: string;
}

export interface ReplyOptions {
  signal: AbortSignal;
  /** Called with each new piece of text while the reply streams in. */
  onText: (chunk: string) => void;
  /** Called with what RULEX is doing, such as reading the page, and null when that is over. */
  onActivity: (activity: string | null) => void;
  /** Called after each step, whether it worked or not. */
  onStep: (step: Step) => void;
  /** Called with how the page looked after a step. */
  onScreenshot: (stepId: string, shot: Screenshot) => void;
  /** Resolves to false when the user says no or stops the reply. */
  onQuestion: (question: Question) => Promise<boolean>;
}

/** Whether RULEX can currently get replies. */
export type Connection = { status: 'checking' | 'ready' } | { status: 'offline'; message: string };

export interface ChatService {
  readonly connection: ReadableStore<Connection>;
  /** Resolves to the complete reply; rejects with a ChatServiceError where possible. */
  reply: (messages: readonly Message[], options: ReplyOptions) => Promise<string>;
}
