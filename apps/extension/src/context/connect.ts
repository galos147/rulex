import { sendRequest } from '@/messaging/client';
import { createRequest } from '@/messaging/protocol';
import type { BrowserTab, TabGateway } from './browser-context';

export type Connection =
  { status: 'available' | 'loading' | 'restricted' } | { status: 'error'; message: string };

/** Makes sure the content script answers in a tab, adding it when it is missing. */
export async function connectToPage(
  gateway: Pick<TabGateway, 'send' | 'inject'>,
  tab: BrowserTab,
): Promise<Connection> {
  const ping = () =>
    sendRequest(createRequest('content/ping'), (request) => gateway.send(tab.id, request));

  let answer = await ping();
  if (!answer.ok && answer.error.code === 'NO_RECEIVER') {
    // Chrome adds the script itself once the page is ready.
    if (tab.loading) return { status: 'loading' };
    try {
      await gateway.inject(tab.id);
    } catch {
      return { status: 'restricted' };
    }
    answer = await ping();
  }
  return answer.ok ? { status: 'available' } : { status: 'error', message: answer.error.message };
}
