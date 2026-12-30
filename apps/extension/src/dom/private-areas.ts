import { fieldValue, isPrivate } from './fields';
import { isInViewport, roundRect } from './geometry';
import { redactUrl } from './sensitive';
import { clean } from './text';
import type { PrivateAreas } from './types';

const FIELDS = 'input:not([type=hidden]), textarea, select, [contenteditable]';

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
    },
    areas: findFields(document)
      .filter((field) => {
        const value = fieldValue(field);
        return value !== undefined && value !== '' && isPrivate(field, value);
      })
      .map((field) => field.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0 && isInViewport(box))
      .map(roundRect),
  };
}

/** Includes fields inside open shadow roots. */
function findFields(root: Document | ShadowRoot): Element[] {
  const nested = [...root.querySelectorAll('*')].flatMap((element) =>
    element.shadowRoot ? findFields(element.shadowRoot) : [],
  );
  return [...root.querySelectorAll(FIELDS), ...nested];
}
