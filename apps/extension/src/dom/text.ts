/** Elements whose contents are not text for the reader. */
export const NON_CONTENT = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'HEAD',
  'IFRAME',
  'OBJECT',
  'CANVAS',
  'VIDEO',
  'AUDIO',
]);

const FIELDS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'DATALIST']);

export function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Child nodes as rendered: shadow content instead of light children, slots filled in. */
export function renderedChildren(element: Element): Iterable<Node> {
  if (element.shadowRoot) return element.shadowRoot.childNodes;
  if (element.tagName === 'SLOT') {
    const assigned = (element as HTMLSlotElement).assignedNodes();
    if (assigned.length > 0) return assigned;
  }
  return element.childNodes;
}

export function isEditable(element: Element): boolean {
  const value = element.getAttribute('contenteditable');
  return value !== null && value.toLowerCase() !== 'false';
}

/** Rendered text including image descriptions. Never includes what a user typed into a field. */
export function textOf(element: Element): string {
  return clean(collect(element, true));
}

function collect(element: Element, isRoot: boolean): string {
  if (!isRoot) {
    if (NON_CONTENT.has(element.tagName) || FIELDS.has(element.tagName) || isEditable(element)) {
      return '';
    }
    if (getComputedStyle(element).display === 'none') return '';
    const label = element.getAttribute('aria-label') ?? element.getAttribute('alt');
    if (label) return ` ${label} `;
  }
  let text = '';
  for (const child of renderedChildren(element)) {
    if (child.nodeType === Node.TEXT_NODE) text += child.nodeValue ?? '';
    else if (child instanceof Element) text += collect(child, false);
  }
  return isRoot || getComputedStyle(element).display.startsWith('inline') ? text : ` ${text} `;
}

/** Text of the `<label>` elements attached to a field. */
export function labelText(element: Element): string {
  const labels = 'labels' in element ? (element as HTMLInputElement).labels : null;
  return labels ? clean([...labels].map(textOf).join(' ')) : '';
}
