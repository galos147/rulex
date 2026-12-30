import { useEffect, useRef } from 'react';
import type { ChatErrorCode, ChatFailure } from '@/chat/service';
import type { Message } from '@/chat/types';
import { TextButton } from './buttons';
import { Notice } from './Notice';

interface MessageListProps {
  messages: readonly Message[];
  /** Text so far when a reply is on its way, otherwise undefined. */
  reply: string | undefined;
  failure: ChatFailure | undefined;
  onRetry: () => void;
}

const FAILURE_TITLES: Record<ChatErrorCode, string> = {
  NOT_CONNECTED: 'No AI connected',
  STOPPED: 'Stopped',
  NO_REPLY: 'No reply yet',
  FAILED: 'RULEX couldn’t reply',
};

/** How close to the end, in pixels, still counts as reading the latest message. */
const FOLLOW_DISTANCE = 48;

export function MessageList({ messages, reply, failure, onRetry }: MessageListProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  // Follow new content only while the reader is at the end.
  useEffect(() => {
    const element = scroller.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [messages, reply, failure]);

  return (
    <div
      ref={scroller}
      onScroll={({ currentTarget: el }) => {
        following.current = el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_DISTANCE;
      }}
      className="min-h-0 flex-1 overflow-y-auto px-4 py-5"
    >
      <div role="log" aria-label="Conversation" className="space-y-5">
        {messages.map((message) => (
          <MessageBubble key={message.id} role={message.role} text={message.text} />
        ))}
        {reply !== undefined &&
          (reply ? <MessageBubble role="assistant" text={reply} /> : <Thinking />)}
      </div>
      {failure && (
        <div className="mt-5">
          <Notice
            tone={failure.code === 'FAILED' ? 'danger' : 'neutral'}
            title={FAILURE_TITLES[failure.code]}
            action={
              // Retrying can't help until a version with an AI connection is installed.
              failure.code !== 'NOT_CONNECTED' && (
                <TextButton onClick={onRetry}>Try again</TextButton>
              )
            }
          >
            {failure.message}
          </Notice>
        </div>
      )}
    </div>
  );
}

function MessageBubble({ role, text }: Pick<Message, 'role' | 'text'>) {
  const isUser = role === 'user';
  return (
    <div className={isUser ? 'flex justify-end' : ''}>
      <span className="sr-only">{isUser ? 'You:' : 'RULEX:'}</span>
      <p
        dir="auto"
        className={`leading-relaxed break-words whitespace-pre-wrap ${
          isUser ? 'max-w-[85%] rounded-2xl rounded-br-md bg-user px-3.5 py-2' : ''
        }`}
      >
        {text}
      </p>
    </div>
  );
}

function Thinking() {
  return (
    <div className="flex h-6 items-center gap-1.5">
      <span className="sr-only">RULEX is thinking</span>
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          aria-hidden="true"
          className="size-1.5 animate-pulse rounded-full bg-accent motion-reduce:animate-none"
          style={{ animationDelay: `${String(index * 160)}ms` }}
        />
      ))}
    </div>
  );
}
