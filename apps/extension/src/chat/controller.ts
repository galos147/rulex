import { errorMessage } from '@/messaging/errors';
import { createStore, type ReadableStore } from '@/store';
import type { ConversationStore } from './conversation-store';
import {
  ChatServiceError,
  type ChatFailure,
  type ChatService,
  type Connection,
  type Question,
} from './service';
import type { Conversation, Message, Step } from './types';

export interface ChatState {
  load: 'loading' | 'ready' | 'failed';
  saveFailed: boolean;
  /** Most recently updated first. */
  conversations: readonly Conversation[];
  /** Null while composing a new chat. */
  activeId: string | null;
  /** Text received so far for each conversation that is waiting for a reply. */
  replies: Readonly<Record<string, string>>;
  /** What RULEX is doing in each of those conversations, when it isn't writing. */
  activities: Readonly<Record<string, string>>;
  /** What it has done so far for the message it is answering. */
  steps: Readonly<Record<string, readonly Step[]>>;
  /** How the page looked after the latest steps, by step. In memory only, never saved. */
  pictures: Readonly<Record<string, string>>;
  /** What each of them is waiting for the user to decide. */
  questions: Readonly<Record<string, Question>>;
  failures: Readonly<Record<string, ChatFailure>>;
}

export interface ChatController extends ReadableStore<ChatState> {
  readonly connection: ReadableStore<Connection>;
  load: () => Promise<void>;
  send: (text: string) => void;
  retry: () => void;
  stop: () => void;
  /** Answers the question in the open chat. */
  answer: (allowed: boolean) => void;
  newChat: () => void;
  open: (id: string) => void;
  remove: (id: string) => void;
  removeAll: () => void;
}

const TITLE_LENGTH = 60;
const MAX_PICTURES = 20;

export function createChatController(deps: {
  service: ChatService;
  store: ConversationStore;
}): ChatController {
  const { service, store: saved } = deps;
  const store = createStore<ChatState>({
    load: 'loading',
    saveFailed: false,
    conversations: [],
    activeId: null,
    replies: {},
    activities: {},
    steps: {},
    pictures: {},
    questions: {},
    failures: {},
  });
  const running = new Map<string, AbortController>();
  const waiting = new Map<string, (allowed: boolean) => void>();
  let watching = false;

  const patch = (changes: Partial<ChatState>) => {
    store.setState({ ...store.getState(), ...changes });
  };
  const find = (id: string | null) => store.getState().conversations.find((c) => c.id === id);

  /** Reports the outcome of a storage write; the chat stays usable either way. */
  const track = (write: Promise<void>) => {
    write.then(
      () => {
        if (store.getState().saveFailed) patch({ saveFailed: false });
      },
      (error: unknown) => {
        console.error('[RULEX] Could not save chats.', error);
        patch({ saveFailed: true });
      },
    );
  };

  const put = (conversation: Conversation) => {
    const others = store.getState().conversations.filter((c) => c.id !== conversation.id);
    patch({
      conversations: [conversation, ...others].sort((a, b) => b.updatedAt - a.updatedAt),
    });
  };

  const append = (
    conversation: Conversation,
    message: Pick<Message, 'role' | 'text' | 'steps' | 'interrupted'>,
  ) => {
    // Always moves forward, so other windows can tell which copy is newer.
    const time = Math.max(Date.now(), conversation.updatedAt + 1);
    const next: Conversation = {
      ...conversation,
      updatedAt: time,
      messages: [
        ...conversation.messages,
        { ...message, id: crypto.randomUUID(), createdAt: time },
      ],
    };
    put(next);
    track(saved.save(next));
    return next;
  };

  const settleQuestion = (id: string, allowed: boolean) => {
    const settle = waiting.get(id);
    waiting.delete(id);
    patch({ questions: without(store.getState().questions, [id]) });
    settle?.(allowed);
  };

  const endReply = (id: string) => {
    settleQuestion(id, false);
    running.delete(id);
    const { replies, activities, steps } = store.getState();
    patch({
      replies: without(replies, [id]),
      activities: without(activities, [id]),
      steps: without(steps, [id]),
    });
  };

  /** What there is of an answer that hasn't ended, or null when nothing was done or written. */
  const unfinished = (id: string) => {
    const { replies, steps } = store.getState();
    const done = steps[id] ?? [];
    const text = replies[id] ?? '';
    if (done.length === 0) return text ? { role: 'assistant' as const, text } : null;
    return { role: 'assistant' as const, text, steps: done, interrupted: true as const };
  };

  /**
   * Keeps the steps on disk while the task runs. If the panel closes, RULEX then knows what it has
   * done and doesn't start over. The time stays the same, so no window takes this for news.
   */
  const saveProgress = (id: string) => {
    const conversation = find(id);
    const message = unfinished(id);
    if (!conversation || !message) return;
    const draft = { ...message, id: crypto.randomUUID(), createdAt: conversation.updatedAt };
    track(saved.save({ ...conversation, messages: [...conversation.messages, draft] }));
  };

  const fail = (id: string, failure: ChatFailure) => {
    patch({ failures: { ...store.getState().failures, [id]: failure } });
  };

  const requestReply = async (conversation: Conversation) => {
    const { id } = conversation;
    const abort = new AbortController();
    running.set(id, abort);
    // False once the reply was stopped or its chat deleted; late results are then dropped.
    const isCurrent = () => running.get(id) === abort;

    const { replies, failures } = store.getState();
    patch({ replies: { ...replies, [id]: '' }, failures: without(failures, [id]) });

    try {
      const text = await service.reply(conversation.messages, {
        signal: abort.signal,
        onText: (chunk) => {
          if (!isCurrent()) return;
          const current = store.getState().replies;
          patch({ replies: { ...current, [id]: (current[id] ?? '') + chunk } });
        },
        onActivity: (activity) => {
          if (!isCurrent()) return;
          const others = without(store.getState().activities, [id]);
          patch({ activities: activity === null ? others : { ...others, [id]: activity } });
        },
        onStep: (step) => {
          if (!isCurrent()) return;
          const { steps } = store.getState();
          patch({ steps: { ...steps, [id]: [...(steps[id] ?? []), step] } });
          saveProgress(id);
        },
        onScreenshot: (stepId, { mediaType, data }) => {
          if (!isCurrent()) return;
          const others = Object.entries(store.getState().pictures).slice(1 - MAX_PICTURES);
          const picture = `data:${mediaType};base64,${data}`;
          patch({ pictures: { ...Object.fromEntries(others), [stepId]: picture } });
        },
        onQuestion: (question) => {
          if (!isCurrent()) return Promise.resolve(false);
          return new Promise((resolve) => {
            waiting.set(id, resolve);
            patch({ questions: { ...store.getState().questions, [id]: question } });
          });
        },
      });
      if (!isCurrent()) return;
      const steps = store.getState().steps[id];
      endReply(id);
      const latest = find(id);
      if (latest) append(latest, { role: 'assistant', text, ...(steps ? { steps } : {}) });
    } catch (error) {
      if (!isCurrent()) return;
      const partial = unfinished(id);
      endReply(id);
      const latest = find(id);
      // Without steps nothing is lost by starting over.
      if (latest && partial?.interrupted) append(latest, partial);
      fail(id, {
        code: error instanceof ChatServiceError ? error.code : 'FAILED',
        message: errorMessage(error),
      });
    }
  };

  /** Drops conversations from memory, whether deleted here or in another window. */
  const forget = (ids: string[]) => {
    for (const id of ids) {
      settleQuestion(id, false);
      running.get(id)?.abort();
      running.delete(id);
    }
    const { conversations, activeId, replies, activities, steps, failures } = store.getState();
    patch({
      conversations: conversations.filter((c) => !ids.includes(c.id)),
      activeId: activeId !== null && ids.includes(activeId) ? null : activeId,
      replies: without(replies, ids),
      activities: without(activities, ids),
      steps: without(steps, ids),
      failures: without(failures, ids),
    });
  };

  const removeMany = (ids: string[]) => {
    forget(ids);
    track(saved.remove(ids));
  };

  const watch = () => {
    if (watching) return;
    watching = true;
    saved.onChange(({ id, conversation }) => {
      if (!conversation) {
        if (find(id)) forget([id]);
      } else if (conversation.updatedAt > (find(id)?.updatedAt ?? 0)) {
        put(conversation);
      }
    });
  };

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    connection: service.connection,

    load: async () => {
      patch({ load: 'loading' });
      try {
        const conversations = await saved.loadAll();
        watch();
        patch({
          load: 'ready',
          conversations: conversations.sort((a, b) => b.updatedAt - a.updatedAt),
        });
      } catch (error) {
        console.error('[RULEX] Could not load chats.', error);
        patch({ load: 'failed' });
      }
    },

    send: (input) => {
      const text = input.trim();
      const { load, activeId } = store.getState();
      if (!text || load !== 'ready' || (activeId !== null && running.has(activeId))) return;

      const conversation = find(activeId) ?? {
        id: crypto.randomUUID(),
        title: toTitle(text),
        createdAt: Date.now(),
        updatedAt: 0,
        messages: [],
      };
      const next = append(conversation, { role: 'user', text });
      patch({ activeId: next.id });
      void requestReply(next);
    },

    retry: () => {
      const conversation = find(store.getState().activeId);
      if (!conversation || running.has(conversation.id)) return;
      const last = conversation.messages.at(-1);
      if (last?.role === 'user' || last?.interrupted) void requestReply(conversation);
    },

    stop: () => {
      const conversation = find(store.getState().activeId);
      const abort = conversation && running.get(conversation.id);
      if (!abort) return;
      const partial = unfinished(conversation.id);
      endReply(conversation.id);
      abort.abort();
      if (partial) append(conversation, partial);
      if (!partial || partial.interrupted)
        fail(conversation.id, { code: 'STOPPED', message: 'You stopped RULEX.' });
    },

    answer: (allowed) => {
      const { activeId } = store.getState();
      if (activeId !== null) settleQuestion(activeId, allowed);
    },

    newChat: () => {
      patch({ activeId: null });
    },
    open: (id) => {
      if (find(id)) patch({ activeId: id });
    },
    remove: (id) => {
      removeMany([id]);
    },
    removeAll: () => {
      removeMany(store.getState().conversations.map((c) => c.id));
    },
  };
}

function toTitle(text: string): string {
  const line = text.replace(/\s+/g, ' ');
  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : line;
}

function without<T>(record: Readonly<Record<string, T>>, keys: string[]): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)));
}
