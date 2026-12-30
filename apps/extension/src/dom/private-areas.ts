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
    frames: findAll(document, FRAMES)
      .map(describeFrame)
      .filter(({ width, height }) => width > 0 && height > 0),
  };
}

function isOnScreen(element: Element): boolean {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && isInViewport(box);
}

function describeFrame(element: Element): EmbeddedFrame {
  const style = getComputedStyle(element);
  const padding = (...sides: string[]) =>
    sides.reduce((sum, side) => sum + parseFloat(style.getPropertyValue(`padding-${side}`)), 0);
  return {
    rect: roundRect(element.getBoundingClientRect()),
    width: element.clientWidth - padding('left', 'right'),
    height: element.clientHeight - padding('top', 'bottom'),
    onScreen: isOnScreen(element),
  };
}

/** Includes elements inside shadow roots. */
function findAll(root: Document | ShadowRoot, selector: string): Element[] {
  const nested = [...root.querySelectorAll('*')].flatMap((element) => {
    const shadow = shadowRootOf(element);
    return shadow ? findAll(shadow, selector) : [];
  });
  return [...root.querySelectorAll(selector), ...nested];
}
