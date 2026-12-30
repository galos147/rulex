import { Fragment, useEffect, useRef } from 'react';
import type { ChatErrorCode, ChatFailure, Question } from '@/chat/service';
import type { Message, Step } from '@/chat/types';
import { TextButton } from './buttons';
import { Notice } from './Notice';
import { StepList } from './StepList';

interface MessageListProps {
  messages: readonly Message[];
  /** Text so far when a reply is on its way, otherwise undefined. */
  reply: string | undefined;
  activity: string | undefined;
  /** What was done so far for that reply. */
  steps: readonly Step[] | undefined;
  pictures: Readonly<Record<string, string>>;
  question: Question | undefined;
  onAnswer: (allowed: boolean) => void;
  failure: ChatFailure | undefined;
  /** The task was started, so trying again means going on. */
  interrupted: boolean;
  onRetry: () => void;
}

const FAILURE_TITLES: Record<ChatErrorCode, string> = {
  NOT_CONNECTED: 'Not connected',
  STOPPED: 'Stopped',
  NO_REPLY: 'No reply yet',
  FAILED: 'RULEX couldn’t reply',
};

/** How close to the end, in pixels, still counts as reading the latest message. */
const FOLLOW_DISTANCE = 48;

export function MessageList(props: MessageListProps) {
  const { messages, reply, activity, steps, pictures, question, onAnswer } = props;
  const { failure, interrupted, onRetry } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  // Follow new content only while the reader is at the end.
  useEffect(() => {
    const element = scroller.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [messages, reply, activity, steps, question, failure]);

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
          <Fragment key={message.id}>
            {message.steps && <StepList steps={message.steps} pictures={pictures} />}
            {message.text && <MessageBubble role={message.role} text={message.text} />}
          </Fragment>
        ))}
        {steps && <StepList steps={steps} pictures={pictures} running />}
        {reply && <MessageBubble role="assistant" text={reply} />}
        {reply !== undefined && !question && (!reply || activity) && (
          <Thinking activity={activity} />
        )}
      </div>
      {question && (
        <div className="mt-5" role="group" aria-label={question.title}>
          <Notice
            tone="warn"
            title={question.title}
            action={
              <div className="flex gap-2">
                <TextButton
                  onClick={() => {
                    onAnswer(true);
                  }}
                >
                  Allow
                </TextButton>
                <TextButton
                  onClick={() => {
                    onAnswer(false);
                  }}
                >
                  Don’t allow
                </TextButton>
              </div>
            }
          >
            {question.detail}
          </Notice>
        </div>
      )}
      {failure && (
        <div className="mt-5">
          <Notice
            tone={failure.code === 'FAILED' ? 'danger' : 'neutral'}
            title={FAILURE_TITLES[failure.code]}
            action={
              <TextButton onClick={onRetry}>{interrupted ? 'Continue' : 'Try again'}</TextButton>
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

function Thinking({ activity }: { activity: string | undefined }) {
  return (
    <div className="flex h-6 items-center gap-1.5">
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          aria-hidden="true"
          className="size-1.5 animate-pulse rounded-full bg-accent motion-reduce:animate-none"
          style={{ animationDelay: `${String(index * 160)}ms` }}
        />
      ))}
      <span className={activity ? 'ml-1 text-muted' : 'sr-only'}>
        {activity ?? 'RULEX is thinking'}
      </span>
    </div>
  );
}
