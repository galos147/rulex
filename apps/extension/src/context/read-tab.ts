import { sendRequest } from '@/messaging/client';
import { createRequest } from '@/messaging/protocol';
import type { BrowserTab, PageReading, TabGateway } from './browser-context';
import { connectToPage } from './connect';

const READ_TIMEOUT_MS = 10_000;

export const CHANGED: PageReading = {
  ok: false,
  reason: 'changed',
  message: 'The page changed while it was being read.',
};

/** Reads one tab, whether or not it is in front. */
export async function readTab(
  gateway: Pick<TabGateway, 'getTab' | 'send' | 'inject'>,
  tab: BrowserTab | null,
): Promise<PageReading> {
  const connection = tab ? await connectToPage(gateway, tab) : null;
  if (!tab || !connection || connection.status === 'restricted') {
    return {
      ok: false,
      reason: 'restricted',
      message: 'Chrome doesn’t allow this page to be read.',
    };
  }
  if (connection.status === 'loading') {
    return { ok: false, reason: 'loading', message: 'The page is still loading.' };
  }
  if (connection.status === 'error') {
    return { ok: false, reason: 'failed', message: connection.message };
  }

  const reply = await sendRequest(
    createRequest('content/read-page'),
    (request) => gateway.send(tab.id, request),
    READ_TIMEOUT_MS,
  );
  const now = await gateway.getTab(tab.id);
  if (now?.url !== tab.url) return CHANGED;
  return reply.ok
    ? { ok: true, page: reply.data, tab: now }
    : { ok: false, reason: 'failed', message: reply.error.message };
}
