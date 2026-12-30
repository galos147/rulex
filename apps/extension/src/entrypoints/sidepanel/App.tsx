import { browser, type Browser } from 'wxt/browser';
import { sendRequest } from '@/messaging/client';
import { toActiveTab, toBackground } from '@/messaging/transports';
import { StatusRow } from '@/ui/StatusRow';
import { useConnectionStatus } from '@/ui/useConnectionStatus';

const checkBackground = () => sendRequest('background/ping', toBackground);
const checkPage = () => sendRequest('content/ping', toActiveTab);

const never = () => () => undefined;

function onActiveTabChange(onChange: () => void): () => void {
  const onUpdated = (_tabId: number, change: Browser.tabs.OnUpdatedInfo) => {
    if (change.status === 'complete') onChange();
  };
  browser.tabs.onActivated.addListener(onChange);
  browser.tabs.onUpdated.addListener(onUpdated);
  return () => {
    browser.tabs.onActivated.removeListener(onChange);
    browser.tabs.onUpdated.removeListener(onUpdated);
  };
}

export function App() {
  const background = useConnectionStatus(checkBackground, never);
  const page = useConnectionStatus(checkPage, onActiveTabChange);

  return (
    <main className="p-4">
      <header className="flex items-baseline justify-between">
        <h1 className="text-lg font-semibold">RULEX</h1>
        <span className="text-muted">v{browser.runtime.getManifest().version}</span>
      </header>
      <ul aria-live="polite" className="mt-4 divide-y divide-line border-y border-line">
        <StatusRow
          id="background-status"
          label="Service worker"
          status={background}
          unavailable={{
            text: 'Not running',
            hint: 'Reload RULEX from chrome://extensions.',
          }}
        />
        <StatusRow
          id="page-status"
          label="Current page"
          status={page}
          unavailable={{
            text: 'Not available on this page',
            hint: 'Reload the page, or switch to a regular website. Chrome blocks extensions on its own pages.',
          }}
        />
      </ul>
    </main>
  );
}
