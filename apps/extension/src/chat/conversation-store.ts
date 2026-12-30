import { isRecord } from '@/guards';
import type { KeyValueArea } from '@/storage/area';
import type { Conversation, Message, Step } from './types';

export interface ConversationChange {
  id: string;
  /** Null when the conversation was deleted. */
  conversation: Conversation | null;
}

export interface ConversationStore {
  loadAll: () => Promise<Conversation[]>;
  save: (conversation: Conversation) => Promise<void>;
  remove: (ids: string[]) => Promise<void>;
  onChange: (listener: (change: ConversationChange) => void) => () => void;
}

const PREFIX = 'conversation:';

/** One storage key per conversation, so two windows never overwrite each other's chats. */
export function createConversationStore(area: KeyValueArea): ConversationStore {
  return {
    loadAll: async () =>
      Object.entries(await area.getAll())
        .filter(([key]) => key.startsWith(PREFIX))
        .map(([, value]) => value)
        .filter(isConversation),
    save: (conversation) => area.set({ [PREFIX + conversation.id]: conversation }),
    remove: (ids) => area.remove(ids.map((id) => PREFIX + id)),
    onChange: (listener) =>
      area.onChange((changes) => {
        for (const [key, { newValue }] of Object.entries(changes)) {
          if (!key.startsWith(PREFIX)) continue;
          const id = key.slice(PREFIX.length);
          if (newValue === undefined) listener({ id, conversation: null });
          else if (isConversation(newValue)) listener({ id, conversation: newValue });
        }
      }),
  };
}

function isConversation(value: unknown): value is Conversation {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.createdAt === 'number' &&
    typeof value.updatedAt === 'number' &&
    Array.isArray(value.messages) &&
    value.messages.every(isMessage)
  );
}

function isMessage(value: unknown): value is Message {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    (value.role === 'user' || value.role === 'assistant') &&
    typeof value.text === 'string' &&
    typeof value.createdAt === 'number' &&
    (value.steps === undefined || (Array.isArray(value.steps) && value.steps.every(isStep)))
  );
}

function isStep(value: unknown): value is Step {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.label === 'string' &&
    (value.kind === 'look' || value.kind === 'act') &&
    typeof value.ok === 'boolean'
  );
}
