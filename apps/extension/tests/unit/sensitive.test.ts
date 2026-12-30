import { beforeAll, describe, expect, it } from 'vitest';
import {
  containsCardNumber,
  isSensitiveField,
  redactUrl,
  watchPasswordFields,
} from '@/dom/sensitive';

beforeAll(() => {
  // jsdom has no layout.
  Element.prototype.checkVisibility = () => true;
});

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
    '<input name="userpassword1">',
    '<input name="token2">',
    '<b id="l">Your PIN</b><input aria-labelledby="l">',
    '<label>סיסמה <input></label>',
    '<label>מספר כרטיס אשראי <input></label>',
    '<input placeholder="Contraseña">',
  ])('flags %s', (html) => {
    expect(isSensitiveField(field(html))).toBe(true);
  });

  it.each([
    '<input name="shipping">',
    '<input name="q" placeholder="Search">',
    '<label>Discard changes <input></label>',
    '<input name="postcode">',
    '<input name="secretary">',
    '<textarea name="message"></textarea>',
  ])('leaves %s alone', (html) => {
    expect(isSensitiveField(field(html))).toBe(false);
  });
});

describe('watchPasswordFields', () => {
  it('remembers a password field after the page reveals it', async () => {
    const input = field('<input type="password">');
    const stop = watchPasswordFields(document);
    input.setAttribute('type', 'text');
    await Promise.resolve();
    expect(isSensitiveField(input)).toBe(true);
    stop();
  });

  it('covers shadow roots, including ones added later', async () => {
    const addField = (host: Element) => {
      const root = host.attachShadow({ mode: 'open' });
      root.innerHTML = '<input type="password">';
      return root.firstElementChild ?? host;
    };
    const existing = document.createElement('div');
    document.body.append(existing);
    const early = addField(existing);
    const stop = watchPasswordFields(document);
    const host = document.createElement('div');
    const late = addField(host);
    document.body.append(host);
    await Promise.resolve();
    early.setAttribute('type', 'text');
    late.setAttribute('type', 'text');
    await Promise.resolve();
    expect([early, late].map(isSensitiveField)).toEqual([true, true]);
    stop();
  });

  it('finds a shadow root added to an existing element once its field gets focus', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const stop = watchPasswordFields(document);
    const input = document.createElement('input');
    input.type = 'password';
    host.attachShadow({ mode: 'open' }).append(input);
    input.focus();
    input.type = 'text';
    await Promise.resolve();
    expect(isSensitiveField(input)).toBe(true);
    stop();
  });

  it('follows focus that moves inside a shadow root', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<button></button><div></div>';
    const stop = watchPasswordFields(document);
    root.querySelector('button')?.focus();
    const input = document.createElement('input');
    input.type = 'password';
    root.querySelector('div')?.attachShadow({ mode: 'open' }).append(input);
    // Browsers keep this event inside the shadow root when focus never leaves it.
    root.querySelector('div')?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    input.type = 'text';
    await Promise.resolve();
    expect(isSensitiveField(input)).toBe(true);
    stop();
  });

  it('remembers any field it once saw as a password', () => {
    const input = field('<input type="password">');
    isSensitiveField(input);
    input.setAttribute('type', 'text');
    expect(isSensitiveField(input)).toBe(true);
  });
});

describe('containsCardNumber', () => {
  it('uses the card checksum', () => {
    expect(containsCardNumber('4242 4242 4242 4242')).toBe(true);
    expect(containsCardNumber('Card: 4242-4242-4242-4242, exp 12/30')).toBe(true);
    expect(containsCardNumber('4242 4242 4242 4242 12/30 123')).toBe(true);
    expect(containsCardNumber('30 4242 4242 4242 4242')).toBe(true);
    expect(containsCardNumber('4242\u20134242\u00a04242\n4242')).toBe(true);
    expect(containsCardNumber('4242 4242 4242 4241')).toBe(false);
    expect(containsCardNumber('2026-12-30')).toBe(false);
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

  it.each([
    ['https://a.test/?access%5Ftoken=abc', 'https://a.test/?access%5Ftoken=REDACTED'],
    ['https://a.test/?SAMLResponse=abc', 'https://a.test/?SAMLResponse=REDACTED'],
    [
      'https://a.test/?ticket=ST-1&auth_code=9',
      'https://a.test/?ticket=REDACTED&auth_code=REDACTED',
    ],
    ['https://a.test/?next=https%3A%2F%2Fb.test%2F%3Ftoken%3Dabc', 'https://a.test/?next=REDACTED'],
    [
      'https://a.test/?next=https%253A%252F%252Fb.test%252F%253Ftoken%253Dabc',
      'https://a.test/?next=REDACTED',
    ],
    ['https://a.test/?next=%2Fhome%3Ftab%3D2', 'https://a.test/?next=%2Fhome%3Ftab%3D2'],
    ['https://a.test/?q=100%', 'https://a.test/?q=100%'],
  ])('handles %s', (input, output) => {
    expect(redactUrl(input)).toBe(output);
  });

  it('drops the contents of non-web addresses', () => {
    expect(redactUrl('data:text/html,secret')).toBe('data:');
    expect(redactUrl('javascript:doThing("x")')).toBe('javascript:');
    expect(redactUrl('mailto:a@b.test')).toBe('mailto:a@b.test');
  });
});
