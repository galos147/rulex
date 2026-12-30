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

/** Chrome lets content scripts see closed shadow roots too; other environments have only open ones. */
export function shadowRootOf(element: Element): ShadowRoot | null {
  const { chrome } = globalThis as {
    chrome?: { dom?: { openOrClosedShadowRoot?: (element: Element) => ShadowRoot | null } };
  };
  const find = chrome?.dom?.openOrClosedShadowRoot;
  return find && element instanceof HTMLElement ? find(element) : element.shadowRoot;
}

/** Child nodes as rendered: shadow content instead of light children, slots filled in. */
export function renderedChildren(element: Element): Iterable<Node> {
  const shadow = shadowRootOf(element);
  if (shadow) return shadow.childNodes;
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

/** False when neither the element nor anything inside it can be seen. */
export function isRendered(element: Element, style: CSSStyleDeclaration): boolean {
  // Elements with display: contents have no box of their own but do show their children.
  if (style.display !== 'contents' && !element.checkVisibility()) return false;
  if (style.display === 'none') return false;
  // Text nobody can see is a way to smuggle instructions to an AI, so leave it out.
  // Styled checkboxes are the exception: the real input is often transparent.
  return style.opacity !== '0' || isToggle(element);
}

export function isToggle(element: Element): element is HTMLInputElement {
  return (
    element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio')
  );
}

/** Rendered text including image descriptions. Never includes what a user typed into a field. */
export function textOf(element: Element): string {
  return clean(collect(element, true));
}

function collect(element: Element, isRoot: boolean): string {
  const style = getComputedStyle(element);
  if (!isRoot) {
    if (NON_CONTENT.has(element.tagName) || FIELDS.has(element.tagName) || isEditable(element)) {
      return '';
    }
    if (!isRendered(element, style)) return '';
    const label = element.getAttribute('aria-label') ?? element.getAttribute('alt');
    if (label && style.visibility === 'visible') return ` ${label} `;
  }
  let text = '';
  for (const child of renderedChildren(element)) {
    if (child.nodeType === Node.TEXT_NODE) {
      if (style.visibility === 'visible') text += child.nodeValue ?? '';
    } else if (child instanceof Element) text += collect(child, false);
  }
  return isRoot || style.display.startsWith('inline') ? text : ` ${text} `;
}

/** Text of the `<label>` elements attached to a field. */
export function labelText(element: Element): string {
  const labels = 'labels' in element ? (element as HTMLInputElement).labels : null;
  return labels ? clean([...labels].map(textOf).join(' ')) : '';
}
