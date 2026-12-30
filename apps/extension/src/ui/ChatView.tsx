import type { ChatController, ChatState } from '@/chat/controller';
import type { ChatFailure, Connection } from '@/chat/service';
import type { ContextState } from '@/context/browser-context';
import type { Settings } from '@/settings/controller';
import type { Shortcut } from '@/shortcuts/controller';
import { AgentStatus, type AgentState } from './AgentStatus';
import { TextButton } from './buttons';
import { Composer } from './Composer';
import { MessageList } from './MessageList';
import { Notice } from './Notice';

interface ChatViewProps {
  chat: ChatController;
  state: ChatState;
  connection: Connection;
  sendKey: Settings['sendKey'];
  shortcuts: readonly Shortcut[];
  onCreateShortcut: () => void;
  page: ContextState;
  onOpenPage: () => void;
  draft: string;
  onDraftChange: (draft: string) => void;
}

export function ChatView(props: ChatViewProps) {
  const { chat, state, connection, sendKey, shortcuts, onCreateShortcut } = props;
  const { page, onOpenPage, draft, onDraftChange } = props;
  const { activeId, load, saveFailed } = state;
  const conversation = state.conversations.find((c) => c.id === activeId);
  const reply = activeId === null ? undefined : state.replies[activeId];
  const activity = activeId === null ? undefined : state.activities[activeId];
  const steps = activeId === null ? undefined : state.steps[activeId];
  const question = activeId === null ? undefined : state.questions[activeId];
  const busy = reply !== undefined;

  // A chat can end on an unanswered message, for example when the panel closed mid-reply.
  const last = conversation?.messages.at(-1);
  const interrupted = last?.interrupted === true;
  const unanswered = !busy && conversation && (last?.role === 'user' || interrupted);
  const failure: ChatFailure | undefined = unanswered
    ? (state.failures[conversation.id] ?? {
        code: 'NO_REPLY',
        message: interrupted
          ? 'RULEX didn’t finish this. Check the page before you go on.'
          : 'This message hasn’t been answered.',
      })
    : undefined;

  return (
    <>
      <AgentStatus
        agent={agentState(connection, busy, question !== undefined, failure)}
        page={page}
        onOpenPage={onOpenPage}
      />
      {load === 'failed' ? (
        <div className="flex-1 p-4">
          <Notice
            tone="danger"
            title="Couldn’t load your chats"
            action={<TextButton onClick={() => void chat.load()}>Try again</TextButton>}
          >
            Chrome didn’t return the saved data.
          </Notice>
        </div>
      ) : load === 'loading' ? (
        <p className="flex-1 p-4 text-muted">Loading chats…</p>
      ) : conversation ? (
        <MessageList
          key={conversation.id}
          messages={conversation.messages}
          reply={reply}
          activity={activity}
          steps={steps}
          pictures={state.pictures}
          question={question}
          onAnswer={chat.answer}
          failure={failure}
          interrupted={interrupted}
          onRetry={chat.retry}
        />
      ) : (
        <EmptyChat connection={connection} />
      )}
      {saveFailed && (
        <div className="px-3 pb-3">
          <Notice tone="danger" title="Your latest changes aren’t saved">
            They’ll be lost when you close this panel. Deleting old chats may free up space.
          </Notice>
        </div>
      )}
      <Composer
        // Remounts per chat, which moves the cursor into the message box.
        key={`composer-${activeId ?? 'new'}`}
        draft={draft}
        onDraftChange={onDraftChange}
        sendKey={sendKey}
        shortcuts={shortcuts}
        onCreateShortcut={onCreateShortcut}
        disabled={load !== 'ready'}
        busy={busy}
        onSend={() => {
          chat.send(draft);
          onDraftChange('');
        }}
        onStop={chat.stop}
      />
    </>
  );
}

function EmptyChat({ connection }: { connection: Connection }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end overflow-y-auto px-4 pb-6">
      <h2 className="text-2xl font-semibold tracking-tight text-balance">What do you want done?</h2>
      <p className="mt-2 text-muted">
        {connection.status === 'offline'
          ? connection.message
          : 'Ask about the page you’re on, or anything else. RULEX can look, click and type for you, and asks before it acts on a website.'}
      </p>
    </div>
  );
}

function agentState(
  connection: Connection,
  busy: boolean,
  asking: boolean,
  failure: ChatFailure | undefined,
): AgentState {
  if (asking) return 'asking';
  if (busy) return 'working';
  if (connection.status !== 'ready') return connection.status;
  return failure?.code === 'FAILED' ? 'failed' : 'ready';
}
