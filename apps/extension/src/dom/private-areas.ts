import { fieldValue, isPrivate } from './fields';
import { isInViewport, roundRect } from './geometry';
import { redactUrl } from './sensitive';
import { clean, shadowRootOf } from './text';
import type { EmbeddedFrame, PrivateAreas } from './types';

const FIELDS = 'input:not([type=hidden]), textarea, select, [contenteditable]';
const FRAMES = 'iframe, frame, object, embed';

/** Locates filled-in private fields on screen, so a screenshot can cover them. */
export function findPrivateAreas(): PrivateAreas {
  return {
    url: redactUrl(location.href),
    title: clean(document.title).slice(0, 200),
    viewport: {
      width: innerWidth,
      height: innerHeight,
      scrollX,
      scrollY,
      pixelRatio: devicePixelRatio,
      pinchZoom: visualViewport?.scale ?? 1,
    },
    areas: findAll(document, FIELDS)
      .filter((field) => {
        const value = fieldValue(field);
        return value !== undefined && value !== '' && isPrivate(field, value);
      })
      .filter(isOnScreen)
      .map((field) => roundRect(field.getBoundingClientRect())),
    frames: findAll(document, FRAMES).filter(isFrame).filter(isOnScreen).map(describeFrame),
    path: framePath(),
  };
}

function isOnScreen(element: Element): boolean {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && isInViewport(box);
}

/** An <object> can also be a plain image or fallback content. */
function isFrame(element: Element): boolean {
  return !(element instanceof HTMLObjectElement) || element.contentWindow !== null;
}

function describeFrame(element: Element): EmbeddedFrame {
  const view = 'contentWindow' in element ? (element.contentWindow as Window | null) : null;
  return {
    rect: roundRect(element.getBoundingClientRect()),
    index: view && indexIn(window, view),
  };
}

/** Browsers allow comparing windows and listing frames even across sites. */
function indexIn(parent: Window, child: Window): number | null {
  for (let index = 0; index < parent.length; index++) {
    if (parent[index] === child) return index;
  }
  return null;
}

function framePath(): number[] | null {
  const path: number[] = [];
  let current: Window = window;
  while (current !== current.parent) {
    const index = indexIn(current.parent, current);
    if (index === null) return null;
    path.unshift(index);
    current = current.parent;
  }
  return path;
}

/** Includes elements inside shadow roots. */
function findAll(root: Document | ShadowRoot, selector: string): Element[] {
  const nested = [...root.querySelectorAll('*')].flatMap((element) => {
    const shadow = shadowRootOf(element);
    return shadow ? findAll(shadow, selector) : [];
  });
  return [...root.querySelectorAll(selector), ...nested];
}
