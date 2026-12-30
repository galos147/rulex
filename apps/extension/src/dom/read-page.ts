import { accessibleName, controlRole } from './accessibility';
import type { ElementRefs } from './element-refs';
import { isSensitiveField, looksLikeCardNumber, redactUrl } from './sensitive';
import { clean, isEditable, NON_CONTENT, renderedChildren, textOf } from './text';
import type { ControlInfo, PageNode, PageSnapshot, Rect } from './types';

const MAX_NODES = 800;
/** Size of the whole snapshot as JSON. */
const MAX_CHARACTERS = 80_000;
const MAX_NAME = 200;
const MAX_TEXT = 2000;
const MAX_OPTIONS = 50;

/** Reads what the page currently shows, in reading order. Does not change the page. */
export function readPage(refs: ElementRefs): PageSnapshot {
  const { nodes, truncated } = fitBudget(new PageWalker(refs).walk(document.body));
  const { scrollWidth, scrollHeight } = document.documentElement;
  return {
    url: redactUrl(location.href),
    title: clean(document.title).slice(0, MAX_NAME),
    language: document.documentElement.lang,
    capturedAt: Date.now(),
    viewport: {
      width: innerWidth,
      height: innerHeight,
      scrollX: Math.round(scrollX),
      scrollY: Math.round(scrollY),
      pageWidth: scrollWidth,
      pageHeight: scrollHeight,
    },
    nodes,
    truncated,
  };
}

interface Surroundings {
  /** The text here is already part of an enclosing control's name or a heading. */
  textTaken: boolean;
  /** An ancestor already shows the hand cursor, so inheriting it means nothing. */
  handCursor: boolean;
}

class PageWalker {
  private readonly nodes: PageNode[] = [];
  private text = '';
  private textInViewport = false;

  constructor(private readonly refs: ElementRefs) {}

  walk(root: Element): PageNode[] {
    this.visit(root, { textTaken: false, handCursor: false });
    this.flushText();
    return this.nodes;
  }

  private visit(element: Element, around: Surroundings): void {
    if (NON_CONTENT.has(element.tagName) && element.tagName !== 'IFRAME') return;
    const style = getComputedStyle(element);
    // Elements with display: contents have no box of their own but do show their children.
    if (style.display !== 'contents' && !element.checkVisibility()) return;
    // Text nobody can see is a way to smuggle instructions to an AI, so leave it out.
    // Styled checkboxes are the exception: the real input is often transparent.
    if (style.opacity === '0' && !isToggle(element)) return;

    const visible = style.visibility === 'visible';
    const inline = style.display.startsWith('inline') || style.display === 'contents';
    if (!inline) this.flushText();

    const handCursor = style.cursor === 'pointer';
    const role =
      element.tagName === 'IFRAME'
        ? 'frame'
        : (controlRole(element) ??
          (handCursor && !around.handCursor && !around.textTaken ? 'clickable' : null));

    let textTaken = around.textTaken;
    if (visible && role) {
      this.flushText();
      const name =
        role === 'frame' ? (element.getAttribute('title') ?? '') : accessibleName(element);
      this.nodes.push(this.describe(element, role, name));
      // A long name is cut short, so its text is still worth listing.
      textTaken ||= name.length <= MAX_NAME;
    } else if (visible && !textTaken) {
      const level = headingLevel(element);
      const text = level ? textOf(element) : '';
      if (level && text) {
        this.flushText();
        this.nodes.push({
          kind: 'heading',
          level,
          text: text.slice(0, MAX_TEXT),
          inViewport: isInViewport(element.getBoundingClientRect()),
        });
        textTaken = true;
      } else if (element.tagName === 'IMG') {
        const alt = clean(element.getAttribute('alt') ?? '');
        if (alt) this.addText(` [image: ${alt}] `, element);
      }
    }

    // What is inside a field was typed by the user; describe() decides whether to report it.
    if (element.tagName === 'TEXTAREA' || element.tagName === 'SELECT' || isEditable(element))
      return;

    const inside = { textTaken, handCursor: around.handCursor || handCursor };
    for (const child of renderedChildren(element)) {
      if (child instanceof Element) this.visit(child, inside);
      else if (child.nodeType === Node.TEXT_NODE && visible && !textTaken) {
        this.addText(child.nodeValue ?? '', element);
      }
    }
    if (!inline || element.tagName === 'BR') this.flushText();
  }

  private addText(text: string, element: Element): void {
    this.text += text;
    this.textInViewport ||= text.trim() !== '' && isInViewport(element.getBoundingClientRect());
  }

  private flushText(): void {
    const text = clean(this.text).slice(0, MAX_TEXT);
    if (text) this.nodes.push({ kind: 'text', text, inViewport: this.textInViewport });
    this.text = '';
    this.textInViewport = false;
  }

  private describe(element: Element, role: string, name: string): ControlInfo {
    const box = element.getBoundingClientRect();
    const inViewport = isInViewport(box);
    const info: ControlInfo = {
      kind: 'control',
      ref: this.refs.refFor(element),
      role,
      name: name.slice(0, MAX_NAME),
      rect: roundRect(box),
      inViewport,
    };
    if (inViewport && isCovered(element, box)) info.covered = true;
    if (isDisabled(element)) info.disabled = true;

    const expanded = ariaBoolean(element, 'aria-expanded') ?? detailsOpen(element);
    if (expanded !== undefined) info.expanded = expanded;
    const selected = ariaBoolean(element, 'aria-selected');
    if (selected !== undefined) info.selected = selected;

    if (element instanceof HTMLInputElement && isToggle(element)) {
      info.checked = element.indeterminate ? 'mixed' : element.checked;
    } else {
      const checked = element.getAttribute('aria-checked') ?? element.getAttribute('aria-pressed');
      if (checked === 'mixed') info.checked = 'mixed';
      else if (checked !== null) info.checked = checked === 'true';
      addValue(info, element);
    }

    if (element instanceof HTMLAnchorElement && element.href) info.href = redactUrl(element.href);
    return info;
  }
}

function addValue(info: ControlInfo, element: Element): void {
  const value = fieldValue(element);
  if (value === undefined) return;
  if (isSensitiveField(element) || looksLikeCardNumber(value)) {
    info.sensitive = true;
    info.filled = value !== '';
    return;
  }
  info.value = value.slice(0, MAX_TEXT);
  if (element instanceof HTMLSelectElement) {
    info.options = [...element.options].slice(0, MAX_OPTIONS).map((option) => clean(option.text));
  }
}

function fieldValue(element: Element): string | undefined {
  if (element instanceof HTMLSelectElement) {
    return [...element.selectedOptions].map((option) => clean(option.text)).join(', ');
  }
  if (element instanceof HTMLTextAreaElement) return element.value;
  if (element instanceof HTMLInputElement) {
    if (['button', 'submit', 'reset', 'image'].includes(element.type)) return undefined;
    // Only the file name; Chrome hides the real folder.
    return element.type === 'file' ? element.value.replace(/^.*\\/, '') : element.value;
  }
  return isEditable(element) ? clean(element.textContent) : undefined;
}

function headingLevel(element: Element): number | null {
  const native = /^H([1-6])$/.exec(element.tagName)?.[1];
  if (native) return Number(native);
  if (element.getAttribute('role') !== 'heading') return null;
  return Number(element.getAttribute('aria-level')) || 2;
}

function isToggle(element: Element): boolean {
  return (
    element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio')
  );
}

function isDisabled(element: Element): boolean {
  return (
    element.matches(':disabled') ||
    element.getAttribute('aria-disabled') === 'true' ||
    element.closest('[inert]') !== null
  );
}

function detailsOpen(element: Element): boolean | undefined {
  const parent = element.tagName === 'SUMMARY' ? element.parentElement : null;
  return parent instanceof HTMLDetailsElement ? parent.open : undefined;
}

function ariaBoolean(element: Element, attribute: string): boolean | undefined {
  const value = element.getAttribute(attribute);
  return value === 'true' ? true : value === 'false' ? false : undefined;
}

function isInViewport({ left, top, right, bottom }: DOMRect): boolean {
  return right > 0 && bottom > 0 && left < innerWidth && top < innerHeight;
}

/** Looks at the centre of the part that is on screen, where a click would land. */
function isCovered(element: Element, box: DOMRect): boolean {
  if (box.width === 0 || box.height === 0) return false;
  const x = (Math.max(box.left, 0) + Math.min(box.right, innerWidth)) / 2;
  const y = (Math.max(box.top, 0) + Math.min(box.bottom, innerHeight)) / 2;
  const top = (element.getRootNode() as Document | ShadowRoot).elementFromPoint(x, y);
  if (!top || top === element || element.contains(top) || top.contains(element)) return false;
  // A click on a field's label reaches the field too.
  const label = top.closest('label');
  return label?.control !== element;
}

function roundRect({ x, y, width, height }: DOMRect): Rect {
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/** Keeps everything on screen first, then as much of the rest as fits, in reading order. */
function fitBudget(nodes: PageNode[]): { nodes: PageNode[]; truncated: boolean } {
  const kept = new Set<PageNode>();
  let characters = 0;
  for (const onScreen of [true, false]) {
    for (const node of nodes) {
      if (node.inViewport !== onScreen) continue;
      characters += JSON.stringify(node).length;
      if (kept.size >= MAX_NODES || characters > MAX_CHARACTERS) {
        return { nodes: nodes.filter((candidate) => kept.has(candidate)), truncated: true };
      }
      kept.add(node);
    }
  }
  return { nodes, truncated: false };
}
