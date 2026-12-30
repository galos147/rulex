import { describe, expect, it, vi } from 'vitest';
import { createChatController } from '@/chat/controller';
import { createConversationStore } from '@/chat/conversation-store';
import type { ChatService } from '@/chat/service';
import type { Screenshot } from '@/screenshot/types';
import type { KeyValueArea } from '@/storage/area';
import { manualService, memoryArea, offlineService } from './helpers';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function start(service: ChatService, area: KeyValueArea = memoryArea().area) {
  const chat = createChatController({ service, store: createConversationStore(area) });
  await chat.load();
  const active = () => {
    const { conversations, activeId } = chat.getState();
    return conversations.find((c) => c.id === activeId);
  };
  const activeId = () => chat.getState().activeId ?? 'none';
  return { chat, active, activeId };
}

describe('chat controller', () => {
  it('saves the message and reports honestly that the AI is not connected', async () => {
    const { area } = memoryArea();
    const { chat, active, activeId } = await start(offlineService, area);
    chat.send('  Find a flight\nto Oslo  ');
    await flush();
    expect(active()?.title).toBe('Find a flight to Oslo');
    expect(active()?.messages.map((m) => [m.role, m.text])).toEqual([
      ['user', 'Find a flight\nto Oslo'],
    ]);
    expect(chat.getState().failures[activeId()]?.code).toBe('NOT_CONNECTED');

    const reopened = await start(offlineService, area);
    expect(reopened.chat.getState().conversations).toHaveLength(1);
  });

  it('ignores blank messages', async () => {
    const { chat } = await start(offlineService);
    chat.send('  \n ');
    expect(chat.getState().conversations).toHaveLength(0);
  });

  it('streams a reply, then stores it', async () => {
    const { service, call } = manualService();
    const { chat, active, activeId } = await start(service);
    chat.send('Hi');
    expect(chat.getState().replies[activeId()]).toBe('');
    call(0).options.onText('Hel');
    call(0).options.onText('lo');
    expect(chat.getState().replies[activeId()]).toBe('Hello');
    call(0).resolve('Hello!');
    await flush();
    expect(chat.getState().replies).toEqual({});
    expect(active()?.messages.at(-1)).toMatchObject({ role: 'assistant', text: 'Hello!' });
  });

  it('shows what RULEX is doing until the reply ends', async () => {
    const { service, call } = manualService();
    const { chat, activeId } = await start(service);
    chat.send('Hi');
    call(0).options.onActivity('Reading the page…');
    expect(chat.getState().activities).toEqual({ [activeId()]: 'Reading the page…' });
    call(0).options.onActivity(null);
    expect(chat.getState().activities).toEqual({});
    call(0).options.onActivity('Reading the page…');
    chat.stop();
    call(0).options.onActivity('Too late');
    expect(chat.getState().activities).toEqual({});
  });

  it('passes the user’s answer on, and treats a stop as no', async () => {
    const { service, call } = manualService();
    const { chat, activeId } = await start(service);
    const question = { title: 'Allow?', detail: 'Buy' };
    chat.send('Hi');
    const first = call(0).options.onQuestion(question);
    expect(chat.getState().questions[activeId()]).toEqual(question);
    chat.answer(true);
    await expect(first).resolves.toBe(true);
    expect(chat.getState().questions).toEqual({});

    const second = call(0).options.onQuestion(question);
    chat.stop();
    await expect(second).resolves.toBe(false);
    expect(chat.getState().questions).toEqual({});
    // A reply that was stopped can't ask anything any more.
    await expect(call(0).options.onQuestion(question)).resolves.toBe(false);
    expect(chat.getState().questions).toEqual({});
  });

  it('does not send twice while a reply is on its way', async () => {
    const { service, calls } = manualService();
    const { chat, active } = await start(service);
    chat.send('One');
    chat.send('Two');
    expect(calls).toHaveLength(1);
    expect(active()?.messages).toHaveLength(1);
  });

  it('retries after a failure without duplicating the message', async () => {
    const { service, call } = manualService();
    const { chat, active, activeId } = await start(service);
    chat.send('Hi');
    call(0).reject(new Error('Network down'));
    await flush();
    expect(chat.getState().failures[activeId()]).toEqual({
      code: 'FAILED',
      message: 'Network down',
    });
    chat.retry();
    expect(chat.getState().failures).toEqual({});
    expect(call(1).texts).toEqual(['Hi']);
    call(1).resolve('Back');
    await flush();
    expect(active()?.messages.map((m) => m.text)).toEqual(['Hi', 'Back']);
  });

  it('stops at once, keeps partial text, and ignores anything that arrives later', async () => {
    const { service, call } = manualService();
    const { chat, active, activeId } = await start(service);
    chat.send('Hi');
    call(0).options.onText('Partial');
    chat.stop();
    expect(call(0).options.signal.aborted).toBe(true);
    call(0).options.onText(' late');
    call(0).resolve('Late');
    await flush();
    expect(active()?.messages.map((m) => m.text)).toEqual(['Hi', 'Partial']);
    chat.send('Again');
    chat.stop();
    expect(chat.getState().failures[activeId()]?.code).toBe('STOPPED');
  });

  it('delivers a reply to its own conversation after switching chats', async () => {
    const { service, call } = manualService();
    const { chat, active } = await start(service);
    chat.send('First');
    chat.newChat();
    expect(active()).toBeUndefined();
    chat.send('Second');
    call(0).resolve('For first');
    await flush();
    expect(active()?.messages.map((m) => m.text)).toEqual(['Second']);
    const first = chat.getState().conversations.find((c) => c.title === 'First');
    expect(first?.messages.at(-1)?.text).toBe('For first');
  });

  it('deletes one chat or all of them, aborting replies in progress', async () => {
    const { area, items } = memoryArea({ settings: { keep: true } });
    const { service, call } = manualService();
    const { chat, activeId } = await start(service, area);
    chat.send('First');
    chat.remove(activeId());
    expect(call(0).options.signal.aborted).toBe(true);
    expect(chat.getState()).toMatchObject({ conversations: [], activeId: null, replies: {} });
    chat.send('Second');
    chat.newChat();
    chat.send('Third');
    chat.removeAll();
    await flush();
    expect(chat.getState().conversations).toEqual([]);
    expect([...items.keys()]).toEqual(['settings']);
  });

  it('follows changes made in another window', async () => {
    const { area } = memoryArea();
    const one = await start(offlineService, area);
    const two = await start(offlineService, area);
    one.chat.send('Shared');
    await flush();
    expect(two.chat.getState().conversations.map((c) => c.title)).toEqual(['Shared']);
    two.chat.remove(one.activeId());
    await flush();
    expect(one.chat.getState()).toMatchObject({ conversations: [], activeId: null });
  });

  it('skips damaged records and reports load and save failures', async () => {
    const damaged = await start(offlineService, memoryArea({ 'conversation:x': { id: 'x' } }).area);
    expect(damaged.chat.getState()).toMatchObject({ load: 'ready', conversations: [] });

    const { area } = memoryArea();
    const getAll = vi.fn(area.getAll).mockRejectedValueOnce(new Error('disk'));
    const broken = await start(offlineService, {
      ...area,
      getAll,
      set: () => Promise.reject(new Error('quota')),
    });
    expect(broken.chat.getState().load).toBe('failed');
    await broken.chat.load();
    expect(broken.chat.getState().load).toBe('ready');
    broken.chat.send('Hi');
    await flush();
    expect(broken.chat.getState().saveFailed).toBe(true);
  });

  const STEP = { id: 's1', label: 'Clicked button "Add".', kind: 'act', ok: true } as const;
  const SHOT = { mediaType: 'image/webp', data: 'AAAA' } as Screenshot;

  it('keeps the steps with the reply, and pictures only in memory', async () => {
    const { area, items } = memoryArea();
    const { service, call } = manualService();
    const { chat, active, activeId } = await start(service, area);
    chat.send('Add it');
    call(0).options.onStep(STEP);
    call(0).options.onScreenshot('s1', SHOT);
    expect(chat.getState().steps).toEqual({ [activeId()]: [STEP] });
    expect(chat.getState().pictures).toEqual({ s1: 'data:image/webp;base64,AAAA' });
    for (let i = 0; i < 30; i++) call(0).options.onScreenshot(`x${String(i)}`, SHOT);
    expect(Object.keys(chat.getState().pictures)).toHaveLength(20);
    call(0).resolve('Added.');
    await flush();
    expect(chat.getState().steps).toEqual({});
    expect(active()?.messages).toHaveLength(2);
    expect(active()?.messages[1]).toMatchObject({ text: 'Added.', steps: [STEP] });
    expect(active()?.messages[1]).not.toHaveProperty('interrupted');
    expect(JSON.stringify([...items])).not.toContain('AAAA');
    const reopened = await start(service, area);
    expect(reopened.chat.getState().conversations[0]?.messages).toHaveLength(2);
  });

  it('knows what was done when the panel closed in the middle', async () => {
    const { area } = memoryArea();
    const { service, call } = manualService();
    const { chat, active } = await start(service, area);
    chat.send('Add it');
    call(0).options.onStep(STEP);
    await flush();
    // The running chat itself doesn't show the saved draft.
    expect(active()?.messages).toHaveLength(1);

    const second = manualService();
    const reopened = await start(second.service, area);
    const id = reopened.chat.getState().conversations[0]?.id ?? '';
    reopened.chat.open(id);
    expect(reopened.active()?.messages[1]).toMatchObject({ steps: [STEP], interrupted: true });
    reopened.chat.retry();
    expect(second.call(0).texts).toEqual(['Add it', '']);
  });

  it.each(['failure', 'stop'])('goes on instead of starting over after a %s', async (how) => {
    const { service, call } = manualService();
    const { chat, active, activeId } = await start(service);
    chat.send('Add it');
    call(0).options.onText('Adding. ');
    call(0).options.onStep(STEP);
    if (how === 'stop') chat.stop();
    else call(0).reject(new Error('Busy'));
    await flush();
    const code = how === 'stop' ? 'STOPPED' : 'FAILED';
    expect(chat.getState().failures[activeId()]?.code).toBe(code);
    expect(active()?.messages[1]).toMatchObject({ text: 'Adding. ', interrupted: true });
    chat.retry();
    call(1).resolve('Added.');
    await flush();
    expect(active()?.messages.map(({ text }) => text)).toEqual(['Add it', 'Adding. ', 'Added.']);
    chat.retry();
    expect(() => call(2)).toThrow();
  });
});
