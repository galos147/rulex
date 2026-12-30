import { clean, isEditable, labelText, textOf } from './text';

const CONTROL_ROLES = new Set([
  'button',
  'checkbox',
  'combobox',
  'gridcell',
  'link',
  'listbox',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
  'treeitem',
]);

const INPUT_ROLES: Record<string, string | null> = {
  hidden: null,
  button: 'button',
  submit: 'button',
  reset: 'button',
  image: 'button',
  checkbox: 'checkbox',
  radio: 'radio',
  range: 'slider',
  number: 'spinbutton',
  search: 'searchbox',
  text: 'textbox',
  email: 'textbox',
  password: 'textbox',
  tel: 'textbox',
  url: 'textbox',
};

/**
 * The role of an operable element, or null. Follows ARIA, plus two roles of our own: input types
 * without an ARIA role keep their type ("date", "file"), and "clickable" covers elements that are
 * only operable through scripting.
 */
export function controlRole(element: Element): string | null {
  const explicit = element.getAttribute('role')?.trim().toLowerCase().split(/\s+/)[0];
  if (explicit && CONTROL_ROLES.has(explicit)) return explicit;
  switch (element.tagName) {
    case 'A':
    case 'AREA':
      return element.hasAttribute('href') ? 'link' : fallbackRole(element);
    case 'BUTTON':
    case 'SUMMARY':
      return 'button';
    case 'TEXTAREA':
      return 'textbox';
    case 'SELECT': {
      const { multiple, size } = element as HTMLSelectElement;
      return multiple || size > 1 ? 'listbox' : 'combobox';
    }
    case 'INPUT': {
      const { type } = element as HTMLInputElement;
      return type in INPUT_ROLES ? (INPUT_ROLES[type] ?? null) : type;
    }
    default:
      return fallbackRole(element);
  }
}

function fallbackRole(element: Element): string | null {
  if (isEditable(element)) return 'textbox';
  const tabIndex = element.getAttribute('tabindex');
  const focusable = tabIndex !== null && Number(tabIndex) >= 0;
  return focusable || element.hasAttribute('onclick') ? 'clickable' : null;
}

/** The name a screen reader would announce, following the main steps of the accname standard. */
export function accessibleName(element: Element): string {
  const root = element.getRootNode() as Document | ShadowRoot;
  const labelledBy = (element.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .map((id) => (id ? root.getElementById(id) : null))
    .filter((label) => label !== null);

  return (
    clean(labelledBy.map(textOf).join(' ')) ||
    clean(element.getAttribute('aria-label') ?? '') ||
    labelText(element) ||
    ownName(element) ||
    clean(element.getAttribute('title') ?? '') ||
    // Icon buttons often carry their only label on an inner element.
    clean(element.querySelector('[title]')?.getAttribute('title') ?? '') ||
    clean(element.getAttribute('placeholder') ?? '')
  );
}

function ownName(element: Element): string {
  if (element.tagName === 'INPUT') {
    const { type, value, alt } = element as HTMLInputElement;
    if (type === 'image') return clean(alt);
    return ['button', 'submit', 'reset'].includes(type) ? clean(value) : '';
  }
  // The text inside these is what the user entered or can choose, not their name.
  if (element.tagName === 'SELECT' || element.tagName === 'TEXTAREA' || isEditable(element)) {
    return '';
  }
  return textOf(element);
}
