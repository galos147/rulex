import { fieldValue, isPrivate } from './fields';
import { isInViewport, roundRect } from './geometry';
import { redactUrl } from './sensitive';
import { clean } from './text';
import type { PrivateAreas, Rect } from './types';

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
    areas: visibleRects(
      findAll(document, FIELDS).filter((field) => {
        const value = fieldValue(field);
        return value !== undefined && value !== '' && isPrivate(field, value);
      }),
    ),
    frames: visibleRects(findAll(document, FRAMES)),
  };
}

function visibleRects(elements: Element[]): Rect[] {
  return elements
    .map((element) => element.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.height > 0 && isInViewport(box))
    .map(roundRect);
}

/** Includes elements inside open shadow roots. */
function findAll(root: Document | ShadowRoot, selector: string): Element[] {
  const nested = [...root.querySelectorAll('*')].flatMap((element) =>
    element.shadowRoot ? findAll(element.shadowRoot, selector) : [],
  );
  return [...root.querySelectorAll(selector), ...nested];
}
