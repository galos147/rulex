import { describe, expect, it } from 'vitest';
import { createRequest, isRulexMessage, isRulexRequest, parseReply } from '@/messaging/protocol';

describe('isRulexRequest', () => {
  it('accepts requests built by createRequest', () => {
    expect(isRulexRequest(createRequest('background/ping'))).toBe(true);
    expect(isRulexRequest(createRequest('content/ping'))).toBe(true);
    const capture = createRequest('background/capture', { tabId: 1, taskId: null });
    expect(isRulexRequest(capture)).toBe(true);
  });

  it.each([
    null,
    undefined,
    'background/ping',
    {},
    { channel: 'other', type: 'background/ping' },
    { channel: 'rulex', type: 'background/unknown' },
    { channel: 'rulex', type: 'toString' },
    { channel: 'rulex' },
    { channel: 'rulex', type: 'background/capture' },
    { channel: 'rulex', type: 'background/capture', payload: { tabId: '1', taskId: null } },
  ])('rejects %j', (value) => {
    expect(isRulexRequest(value)).toBe(false);
  });
});

describe('isRulexMessage', () => {
  it('recognises the channel even when the type is unknown', () => {
    expect(isRulexMessage({ channel: 'rulex', type: 'nope' })).toBe(true);
    expect(isRulexMessage({ type: 'background/ping' })).toBe(false);
  });
});

describe('parseReply', () => {
  it('returns the data of a well-formed success', () => {
    const data = { service: 'background', version: '1.2.3' };
    expect(parseReply('background/ping', { ok: true, data })).toEqual({ ok: true, data });
  });

  it('keeps a remote error', () => {
    const reply = { ok: false, error: { code: 'HANDLER_FAILED', message: 'boom' } };
    expect(parseReply('background/ping', reply)).toEqual(reply);
  });

  it.each([
    undefined,
    { ok: true },
    { ok: true, data: { service: 'content' } },
    { ok: false },
    { ok: false, error: { code: 'MADE_UP', message: 'x' } },
  ])('reports %j as an invalid response', (value) => {
    expect(parseReply('background/ping', value)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_RESPONSE' },
    });
  });
});
