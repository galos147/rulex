import { useState } from 'react';
import type { Conversation } from '@/chat/types';
import { IconButton, TextButton } from './buttons';
import { TrashIcon } from './icons';

interface HistoryViewProps {
  conversations: readonly Conversation[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}

export function HistoryView({ conversations, activeId, onOpen, onDelete }: HistoryViewProps) {
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  if (conversations.length === 0) {
    return (
      <div className="p-4">
        <p className="font-medium">No chats yet</p>
        <p className="mt-0.5 text-muted">Chats you start are listed here.</p>
      </div>
    );
  }

  return (
    <ul className="min-h-0 flex-1 overflow-y-auto p-2">
      {conversations.map(({ id, title, updatedAt }) =>
        id === confirmingId ? (
          <li key={id} className="flex items-center gap-2 rounded-xl bg-raised p-2 pl-3">
            <span className="mr-auto">Delete this chat?</span>
            <TextButton
              autoFocus
              onClick={() => {
                setConfirmingId(null);
              }}
            >
              Keep
            </TextButton>
            <TextButton
              tone="danger"
              onClick={() => {
                setConfirmingId(null);
                onDelete(id);
              }}
            >
              Delete
            </TextButton>
          </li>
        ) : (
          <li
            key={id}
            className="flex items-center gap-1 rounded-xl pr-1.5 transition-colors hover:bg-raised"
          >
            <button
              type="button"
              aria-current={id === activeId ? 'true' : undefined}
              onClick={() => {
                onOpen(id);
              }}
              className="min-w-0 flex-1 rounded-xl px-3 py-2.5 text-left"
            >
              <span className={`block truncate ${id === activeId ? 'text-accent' : ''}`}>
                {title}
              </span>
              <span className="block text-xs text-muted">{formatTime(updatedAt)}</span>
            </button>
            <IconButton
              label={`Delete “${title}”`}
              onClick={() => {
                setConfirmingId(id);
              }}
            >
              <TrashIcon />
            </IconButton>
          </li>
        ),
      )}
    </ul>
  );
}

function formatTime(time: number): string {
  const date = new Date(time);
  const isToday = date.toDateString() === new Date().toDateString();
  return isToday
    ? date.toLocaleTimeString(undefined, { timeStyle: 'short' })
    : date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}
