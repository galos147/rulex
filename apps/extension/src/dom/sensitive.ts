import { labelText } from './text';

const AUTOCOMPLETE = /^(cc-.+|one-time-code|(current|new)-password)$/;

/** Matched against lower-case words, so "pin" does not match "shipping". */
const WORDS = new RegExp(
  '\\b(' +
    [
      'pass ?(word|wd|code|phrase)s?',
      'pwd',
      'pin( ?code)?',
      'cvv ?2?',
      'cvc ?2?',
      'csc',
      'ssn',
      'social security',
      'otp',
      '[2m]fa',
      '(security|verification|authentication) code',
      '(credit|debit)? ?card ?(no|num|number)',
      '(account|routing) ?(no|num|number)',
      'iban',
      '(api|private|secret|access) ?key',
      '(seed|recovery) phrase',
      'secret',
      'token',
    ].join('|') +
    ')\\b',
);

const SECRET_PARAMETER =
  /token|secret|passw|pwd|api_?key|^key$|^code$|^sig$|signature|session|^sid$|^auth|credential|^otp$|jwt/i;

const MAX_URL_LENGTH = 500;

/** True when a field's contents must never leave the page. */
export function isSensitiveField(element: Element): boolean {
  if (element.getAttribute('type')?.toLowerCase() === 'password') return true;
  const hints = (element.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/);
  if (hints.some((hint) => AUTOCOMPLETE.test(hint))) return true;
  return [
    ...['name', 'id', 'aria-label', 'placeholder', 'title'].map((a) => element.getAttribute(a)),
    labelText(element),
  ].some((text) => text && WORDS.test(toWords(text)));
}

/** 13 to 19 digits with a valid Luhn checksum. */
export function looksLikeCardNumber(value: string): boolean {
  const digits = value.replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(digits)) return false;
  const sum = Array.from(digits)
    .reverse()
    .reduce((total, digit, index) => {
      const number = Number(digit) * (index % 2 === 1 ? 2 : 1);
      return total + (number > 9 ? number - 9 : number);
    }, 0);
  return sum % 10 === 0;
}

/** Masks credentials and secret-looking parameters. Other addresses come back unchanged. */
export function redactUrl(address: string): string {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return '';
  }
  if (url.protocol === 'mailto:' || url.protocol === 'tel:') return address;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return url.protocol;

  url.username = '';
  url.password = '';
  // Edits the raw text, because URLSearchParams would re-encode the other parameters.
  url.search = url.search.replace(
    /([?&])([^=&]*)=([^&]*)/g,
    (match, start: string, name: string) =>
      SECRET_PARAMETER.test(name) ? `${start}${name}=REDACTED` : match,
  );
  const fragment = url.hash.slice(1).split(/[?&]/);
  if (
    fragment.some((part) => part.includes('=') && SECRET_PARAMETER.test(part.split('=')[0] ?? ''))
  )
    url.hash = '';
  return url.href.slice(0, MAX_URL_LENGTH);
}

function toWords(text: string): string {
  return text
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_\-.:[\]]+/g, ' ')
    .toLowerCase();
}
