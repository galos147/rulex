import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ChatController } from '@/chat/controller';
import type { BrowserContext, ContextState } from '@/context/browser-context';
import type { Result } from '@/messaging/protocol';
import type { CaptureResult } from '@/screenshot/types';
import type { SettingsController } from '@/settings/controller';
import type { ShortcutsController } from '@/shortcuts/controller';
import { ChatView } from './ChatView';
import { ChatHeader, PageHeader } from './Header';
import { HistoryView } from './HistoryView';
import { PageView } from './PageView';
import { SettingsView } from './SettingsView';
import { ShortcutsView } from './ShortcutsView';
import { useConnectionStatus, type ConnectionStatus } from './useConnectionStatus';

/** What else the interface needs from Chrome. Functions must be stable. */
export interface Platform {
  version: string;
  checkBackground: () => Promise<Result<unknown>>;
  capture: (tabId: number) => Promise<Result<CaptureResult>>;
}

interface AppProps {
  chat: ChatController;
  settings: SettingsController;
  shortcuts: ShortcutsController;
  context: BrowserContext;
  platform: Platform;
}

const never = () => () => undefined;

export function App({ chat, settings, shortcuts, context, platform }: AppProps) {
  const [view, setView] = useState<'chat' | 'history' | 'settings' | 'shortcuts' | 'page'>('chat');
  const [draft, setDraft] = useState('');
  const chatState = useSyncExternalStore(chat.subscribe, chat.getState);
  const preferences = useSyncExternalStore(settings.subscribe, settings.getState);
  const shortcutsState = useSyncExternalStore(shortcuts.subscribe, shortcuts.getState);
  const background = useConnectionStatus(platform.checkBackground, never);
  const connection = useSyncExternalStore(chat.connection.subscribe, chat.connection.getState);
  const page = useSyncExternalStore(context.subscribe, context.getState);

  const showChat = () => {
    setView('chat');
  };
  const showShortcuts = () => {
    setView('shortcuts');
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setView('chat');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.textSize = preferences.textSize;
  }, [preferences.textSize]);

  return (
    <main className="flex h-dvh flex-col">
      {view === 'chat' && (
        <>
          <ChatHeader
            onNewChat={chat.newChat}
            onOpenHistory={() => {
              setView('history');
            }}
            onOpenSettings={() => {
              setView('settings');
            }}
          />
          <ChatView
            chat={chat}
            state={chatState}
            connection={connection}
            sendKey={preferences.sendKey}
            shortcuts={shortcutsState.items}
            onCreateShortcut={() => {
              // The draft is only the slash search; don't bring it back afterwards.
              setDraft('');
              showShortcuts();
            }}
            page={page}
            onOpenPage={() => {
              setView('page');
            }}
            draft={draft}
            onDraftChange={setDraft}
          />
        </>
      )}
      {view === 'history' && (
        <>
          <PageHeader title="Chat history" onBack={showChat} />
          <HistoryView
            conversations={chatState.conversations}
            activeId={chatState.activeId}
            onOpen={(id) => {
              chat.open(id);
              showChat();
            }}
            onDelete={chat.remove}
          />
        </>
      )}
      {view === 'settings' && (
        <>
          <PageHeader title="Settings" onBack={showChat} />
          <SettingsView
            settings={preferences}
            onChange={settings.update}
            onManageShortcuts={showShortcuts}
            connection={connection}
            background={background}
            page={toConnection(page)}
            version={platform.version}
            chatCount={chatState.conversations.length}
            onDeleteAll={chat.removeAll}
          />
        </>
      )}
      {view === 'shortcuts' && (
        <>
          <PageHeader title="Shortcuts" onBack={showChat} />
          <ShortcutsView
            state={shortcutsState}
            onSave={shortcuts.save}
            onDelete={shortcuts.remove}
          />
        </>
      )}
      {view === 'page' && (
        <>
          <PageHeader title="Current page" onBack={showChat} />
          <PageView context={context} state={page} capture={platform.capture} />
        </>
      )}
    </main>
  );
}

function toConnection(page: ContextState): ConnectionStatus {
  switch (page.status) {
    case 'loading':
      return { state: 'loading' };
    case 'available':
      return { state: 'connected' };
    case 'restricted':
      return { state: 'unavailable' };
    case 'error':
      return { state: 'error', message: page.message };
  }
}
