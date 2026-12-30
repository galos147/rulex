import type { ReactNode } from 'react';
import { IconButton } from './buttons';
import { BackIcon, HistoryIcon, PlusIcon, SettingsIcon } from './icons';

interface ChatHeaderProps {
  onNewChat: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
}

export function ChatHeader({ onNewChat, onOpenHistory, onOpenSettings }: ChatHeaderProps) {
  return (
    <Bar>
      <h1 className="mr-auto pl-2 text-base font-semibold tracking-wide">RULEX</h1>
      <IconButton label="New chat" onClick={onNewChat}>
        <PlusIcon />
      </IconButton>
      <IconButton label="Chat history" onClick={onOpenHistory}>
        <HistoryIcon />
      </IconButton>
      <IconButton label="Settings" onClick={onOpenSettings}>
        <SettingsIcon />
      </IconButton>
    </Bar>
  );
}

export function PageHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <Bar>
      <IconButton label="Back to chat" onClick={onBack} autoFocus>
        <BackIcon />
      </IconButton>
      <h1 className="pl-1 text-base font-semibold">{title}</h1>
    </Bar>
  );
}

function Bar({ children }: { children: ReactNode }) {
  return <header className="flex h-12 shrink-0 items-center gap-1 px-2">{children}</header>;
}
