import type { BrowserAction, Point, ScrollDirection, Target } from '@/actions/types';
import { isRecord } from '@/guards';

const CLICKS: Record<string, 1 | 2 | 3> = { left_click: 1, double_click: 2, triple_click: 3 };
const DIRECTIONS: readonly string[] = ['up', 'down', 'left', 'right'] satisfies ScrollDirection[];

/**
 * Turns a call of Claude's browser tool into an action, or null when the tool doesn't act on the
 * page. Throws with an explanation when the input is wrong. `toPage` converts a position in the
 * last screenshot.
 */
export function parseAction(
  tool: string,
  input: Record<string, unknown>,
  toPage: (point: Point) => Point,
): BrowserAction | null {
  const place = (value: unknown): Target => {
    if (isRecord(value) && typeof value.ref === 'string') return { ref: value.ref };
    return position(value);
  };
  const position = (value: unknown): Point => {
    if (isRecord(value) && Number.isFinite(value.x) && Number.isFinite(value.y)) {
      return toPage({ x: Number(value.x), y: Number(value.y) });
    }
    throw new Error('The target is missing or incomplete.');
  };
  const text = (field: string): string => {
    const value = input[field];
    if (typeof value !== 'string' || value === '') throw new Error(`"${field}" is missing.`);
    return value;
  };

  switch (tool) {
    case 'left_click':
    case 'double_click':
    case 'triple_click':
      if (input.modifiers) throw new Error('Clicking with keys held down is not supported.');
      return { kind: 'click', target: place(input.target), count: CLICKS[tool] ?? 1 };
    case 'hover':
      return { kind: 'hover', target: place(input.target) };
    case 'scroll': {
      const direction = String(input.scroll_direction);
      if (!DIRECTIONS.includes(direction)) throw new Error('"scroll_direction" is missing.');
      const notches = typeof input.scroll_amount === 'number' ? input.scroll_amount : 3;
      return {
        kind: 'scroll',
        at: input.target === undefined ? null : position(input.target),
        direction: direction as ScrollDirection,
        notches,
      };
    }
    case 'scroll_to':
    case 'form_input': {
      const target = place(input.target);
      if (!('ref' in target)) throw new Error('This needs a reference from read_page.');
      if (tool === 'scroll_to') return { kind: 'scroll_to', ref: target.ref };
      const { value } = input;
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        throw new Error('"value" is missing.');
      }
      return { kind: 'set_value', ref: target.ref, value };
    }
    case 'type':
      return { kind: 'type', text: text('text') };
    case 'key': {
      const keys = text('text').split(/\s+/).filter(Boolean);
      const repeat = typeof input.repeat === 'number' ? Math.round(input.repeat) : 1;
      if (repeat < 1 || repeat * keys.length > 100) throw new Error('Too many keys at once.');
      return { kind: 'key', keys: Array.from({ length: repeat }, () => keys).flat() };
    }
    case 'navigate':
      return { kind: 'navigate', to: text('url') };
    default:
      return null;
  }
}
