import { describe, expect, it } from 'vitest';
import { isSensitiveField, looksLikeCardNumber, redactUrl } from '@/dom/sensitive';

function field(html: string): Element {
  document.body.innerHTML = html;
  const element = document.querySelector('input, textarea, select');
  if (!element) throw new Error('No field');
  return element;
}

describe('isSensitiveField', () => {
  it.each([
    '<input type="password">',
    '<input autocomplete="section-a billing cc-number">',
    '<input autocomplete="one-time-code">',
    '<input autocomplete="current-password" type="text">',
    '<input name="cardNumber">',
    '<input id="card_no">',
    '<input name="cvv2">',
    '<input name="user-pin">',
    '<input aria-label="Social Security number">',
    '<input placeholder="Verification code">',
    '<label>API key <input></label>',
    '<input name="newPassword" type="text">',
  ])('flags %s', (html) => {
    expect(isSensitiveField(field(html))).toBe(true);
  });

  it.each([
    '<input name="shipping">',
    '<input name="q" placeholder="Search">',
    '<label>Discard changes <input></label>',
    '<input name="postcode">',
    '<textarea name="message"></textarea>',
  ])('leaves %s alone', (html) => {
    expect(isSensitiveField(field(html))).toBe(false);
  });
});

describe('looksLikeCardNumber', () => {
  it('uses the card checksum', () => {
    expect(looksLikeCardNumber('4242 4242 4242 4242')).toBe(true);
    expect(looksLikeCardNumber('4242 4242 4242 4241')).toBe(false);
    expect(looksLikeCardNumber('2026-12-30')).toBe(false);
  });
});

describe('redactUrl', () => {
  it('masks credentials and secret parameters, and keeps the rest', () => {
    expect(redactUrl('https://me:pw@shop.test/a?q=shoes&access_token=abc#top')).toBe(
      'https://shop.test/a?q=shoes&access_token=REDACTED#top',
    );
    expect(redactUrl('https://a.test/cb#access_token=abc&state=1')).toBe('https://a.test/cb');
    expect(redactUrl('https://a.test/?page=2')).toBe('https://a.test/?page=2');
    expect(redactUrl('https://a.test/a%20b?q=a%20b')).toBe('https://a.test/a%20b?q=a%20b');
  });

  it('drops the contents of non-web addresses', () => {
    expect(redactUrl('data:text/html,secret')).toBe('data:');
    expect(redactUrl('javascript:doThing("x")')).toBe('javascript:');
    expect(redactUrl('mailto:a@b.test')).toBe('mailto:a@b.test');
  });
});
