import { accessibleName } from './accessibility';

const AUTOCOMPLETE = /^(cc-.+|one-time-code|(current|new)-password)$/;

/** Matched against lower-case words, so "pin" does not match "shipping". */
const WORDS = new RegExp(
  '\\b(' +
    [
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
      'secrets? ?\\d*',
      'tokens? ?\\d*',
    ].join('|') +
    ')\\b',
);

/** Distinctive enough to match anywhere, even inside another word. */
const FRAGMENTS =
  /pass ?(word|wd|code|phrase)|pass?wort|kennwort|contraseña|mot de passe|senha|пароль|密码|密碼|パスワード|비밀번호|كلمة (ال)?(سر|مرور)|סיסמ[הא]|קוד (אימות|סודי|אבטחה)|כרטיס אשראי|מספר (ה)?כרטיס|תעודת זהות|tarjeta de crédito|carte bancaire|kreditkarte/;

const revealed = new WeakSet<Element>();

const SECRET_PARAMETER =
  /token|secret|passw|pwd|api_?key|^key$|^code$|_code$|^sig$|signature|session|^sid$|^auth|credential|^otp$|jwt|saml|^ticket$|verifier/i;

const MAX_URL_LENGTH = 500;

/** True when a field's contents must never leave the page. */
export function isSensitiveField(element: Element): boolean {
  if (isPassword(element) || revealed.has(element)) return true;
  const hints = (element.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/);
  if (hints.some((hint) => AUTOCOMPLETE.test(hint))) return true;
  return [
    ...['name', 'id', 'aria-label', 'placeholder', 'title'].map((a) => element.getAttribute(a)),
    accessibleName(element),
  ].some((text) => {
    const words = text ? toWords(text) : '';
    return WORDS.test(words) || FRAGMENTS.test(words);
  });
}

/** Remembers password fields that a "show password" button turns into plain text fields. */
export function watchPasswordFields(root: Node): () => void {
  const observer = new MutationObserver((changes) => {
    for (const { target, oldValue } of changes) {
      if (oldValue?.toLowerCase() === 'password' && target instanceof Element) revealed.add(target);
    }
  });
  observer.observe(root, {
    subtree: true,
    attributeFilter: ['type'],
    attributeOldValue: true,
  });
  return () => {
    observer.disconnect();
  };
}

/** True when the text holds 13 to 19 digits with a valid card checksum. */
export function containsCardNumber(text: string): boolean {
  return (text.match(/\d(?:[ -]?\d){12,18}(?!\d)/g) ?? []).some(hasCardChecksum);
}

function hasCardChecksum(number: string): boolean {
  const digits = Array.from(number.replace(/[ -]/g, ''), Number).reverse();
  const sum = digits.reduce((total, digit, index) => {
    const value = digit * (index % 2 === 1 ? 2 : 1);
    return total + (value > 9 ? value - 9 : value);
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
    (match, start: string, name: string, value: string) =>
      SECRET_PARAMETER.test(decode(name)) || hasSecretParameter(value)
        ? `${start}${name}=REDACTED`
        : match,
  );
  if (hasSecretParameter(url.hash.slice(1))) url.hash = '';
  return url.href.slice(0, MAX_URL_LENGTH);
}

/** Looks for "name=value" pairs, also inside addresses that were encoded into a parameter. */
function hasSecretParameter(text: string): boolean {
  let current = text;
  for (let depth = 0; depth < 4; depth++) {
    for (const [, name] of current.matchAll(/([^?&#=;/\s]+)=/g)) {
      if (name && SECRET_PARAMETER.test(decode(name))) return true;
    }
    const next = decode(current);
    if (next === current) return false;
    current = next;
  }
  // Still encoded after several rounds: treat it as something to hide.
  return true;
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function isPassword(element: Element): boolean {
  return element.getAttribute('type')?.toLowerCase() === 'password';
}

function toWords(text: string): string {
  return text
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_\-.:[\]]+/g, ' ')
    .toLowerCase();
}
