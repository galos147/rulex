import { accessibleName } from './accessibility';
import { shared } from './shared';
import { shadowRootOf } from './text';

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

/** Fields that are or were password fields, even if they now show their text. */
const passwordFields = shared('password-fields', () => new WeakSet<Element>());

const SECRET_PARAMETER =
  /token|secret|passw|pwd|api_?key|^key$|^code$|_code$|^sig$|signature|session|^sid$|^auth|credential|^otp$|jwt|saml|^ticket$|verifier/i;

const MAX_URL_LENGTH = 500;

/** True when a field's contents must never leave the page. */
export function isSensitiveField(element: Element): boolean {
  if (isPassword(element)) passwordFields.add(element);
  if (passwordFields.has(element)) return true;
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
export function watchPasswordFields(document: Document): () => void {
  const observer = new MutationObserver((changes) => {
    for (const { type, target, oldValue, addedNodes } of changes) {
      if (type === 'childList') addedNodes.forEach(watchShadowRoots);
      else if (oldValue?.toLowerCase() === 'password' && target instanceof Element) {
        passwordFields.add(target);
      }
    }
  });
  const watched = new WeakSet<ShadowRoot>();
  const stop = new AbortController();
  // Nothing announces a shadow root added to an existing element. Typing needs focus first, so
  // follow the focus down to the real field.
  const followFocus = ({ target }: Event) => {
    let focused = target instanceof Element ? target : null;
    while (focused) {
      if (isPassword(focused)) passwordFields.add(focused);
      const shadow: ShadowRoot | null = shadowRootOf(focused);
      watchOwnShadowRoot(focused);
      focused = shadow?.activeElement ?? null;
    }
  };
  const watch = (root: Document | ShadowRoot) => {
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributeFilter: ['type'],
      attributeOldValue: true,
    });
    // Focus moving within a shadow root is not announced outside it.
    root.addEventListener('focusin', followFocus, { capture: true, signal: stop.signal });
    root.querySelectorAll('*').forEach(watchOwnShadowRoot);
  };
  const watchOwnShadowRoot = (element: Element) => {
    const shadow = shadowRootOf(element);
    if (!shadow || watched.has(shadow)) return;
    watched.add(shadow);
    watch(shadow);
  };
  const watchShadowRoots = (node: Node) => {
    if (!(node instanceof Element)) return;
    watchOwnShadowRoot(node);
    node.querySelectorAll('*').forEach(watchOwnShadowRoot);
  };
  watch(document);
  return () => {
    stop.abort();
    observer.disconnect();
  };
}

/**
 * True when the text holds 13 to 19 digits with a valid card checksum. Digits may come in groups, and
 * other numbers such as an expiry date may stand next to the card number.
 */
export function containsCardNumber(text: string): boolean {
  const runs = text.match(/\d(?:[\s\p{Pd}.]*\d)+/gu) ?? [];
  return runs.some((run) => {
    const groups = run.split(/\D+/);
    return groups.some((_group, start) => {
      let digits = '';
      for (const group of groups.slice(start)) {
        digits += group;
        if (digits.length > 19) return false;
        if (digits.length >= 13 && hasCardChecksum(digits)) return true;
      }
      return false;
    });
  });
}

function hasCardChecksum(number: string): boolean {
  const digits = Array.from(number, Number).reverse();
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
