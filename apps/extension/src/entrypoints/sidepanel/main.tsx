import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/global.css';
import { createChatController } from '@/chat/controller';
import { createConversationStore } from '@/chat/conversation-store';
import { unconnectedService } from '@/chat/service';
import { createSettingsController } from '@/settings/controller';
import { createShortcutsController } from '@/shortcuts/controller';
import { localArea } from '@/storage/local-area';
import { App } from '@/ui/App';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { chromePlatform } from './platform';

const root = document.getElementById('root');
if (!root) throw new Error('The side panel page has no #root element.');

const chat = createChatController({
  service: unconnectedService,
  store: createConversationStore(localArea),
});
const settings = createSettingsController(localArea);
const shortcuts = createShortcutsController(localArea);
void chat.load();
void settings.load();
void shortcuts.load();

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App chat={chat} settings={settings} shortcuts={shortcuts} platform={chromePlatform} />
    </ErrorBoundary>
  </StrictMode>,
);
