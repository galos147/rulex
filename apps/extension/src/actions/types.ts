import { isRecord } from '@/guards';

/** CSS pixels in the visible part of the page. */
export interface Point {
  x: number;
  y: number;
}

/** An element from a page reading, or a place on screen. */
export type Target = { ref: string } | Point;

export type ScrollDirection = 'up' | 'down' | 'left' | 'right';

export type BrowserAction =
  | { kind: 'click'; target: Target; count: 1 | 2 | 3 }
  | { kind: 'hover'; target: Target }
  /** Without a place, in the middle of the page. */
  | { kind: 'scroll'; at: Point | null; direction: ScrollDirection; notches: number }
  | { kind: 'scroll_to'; ref: string }
  | { kind: 'type'; text: string }
  /** Key combinations pressed one after the other, such as "ctrl+a". */
  | { kind: 'key'; keys: string[] }
  | { kind: 'set_value'; ref: string; value: string | number | boolean }
  /** An address, or a step through the tab's history. */
  | { kind: 'navigate'; to: string };

export interface ActionRequest {
  /** The page load the model has seen; the action is only for that one. Null for opening a page. */
  document: string | null;
  tabId: number;
  /**
   * The site the user allowed. Nothing happens if the tab has moved to another one. Null for pages
   * that aren't websites, which can only be left.
   */
  host: string | null;
  action: BrowserAction;
  /** The `target` of an earlier `needs_approval` answer that the user agreed to. */
  approved: string | null;
}

export type ActionResult =
  | {
      status: 'done';
      /** What was done, without what was typed. */
      message: string;
      /** More for the model only, such as what a field contains now. */
      detail?: string;
      url: string;
      title: string;
    }
  /** Nothing was done yet: this step has consequences the user must agree to first. */
  | { status: 'needs_approval'; target: string }
  | { status: 'failed'; message: string };

/** What the page says about an element before RULEX uses it. */
export interface TargetReport {
  /** The page load this is about, see `PageSnapshot`. */
  document: string;
  host: string;
  /** Where to click. Null for reports about the focused element. */
  point: Point | null;
  /** For people and for Claude, such as `button "Buy now"`. */
  description: string;
  /** Why RULEX must not use it, or null. */
  refusal: string | null;
  /** Using it can buy, send, delete or agree to something. */
  consequential: boolean;
}

export type TargetQuestion =
  | { use: 'click' | 'hover'; target: Target }
  | { use: 'set_value'; target: { ref: string } }
  | { use: 'type' }
  | { use: 'key'; key: string };

export interface SetValueRequest {
  ref: string;
  value: string | number | boolean;
}

const isPoint = (value: unknown): value is Point =>
  isRecord(value) && Number.isFinite(value.x) && Number.isFinite(value.y);
const isRef = (value: unknown): value is { ref: string } =>
  isRecord(value) && typeof value.ref === 'string';
const isTarget = (value: unknown): value is Target => isRef(value) || isPoint(value);
const isValue = (value: unknown) => ['string', 'number', 'boolean'].includes(typeof value);

export function isActionRequest(value: unknown): value is ActionRequest {
  return (
    isRecord(value) &&
    Number.isInteger(value.tabId) &&
    (value.host === null || typeof value.host === 'string') &&
    (value.document === null || typeof value.document === 'string') &&
    (value.approved === null || typeof value.approved === 'string') &&
    isAction(value.action)
  );
}

function isAction(value: unknown): value is BrowserAction {
  if (!isRecord(value)) return false;
  switch (value.kind) {
    case 'click':
      return isTarget(value.target) && [1, 2, 3].includes(Number(value.count));
    case 'hover':
      return isTarget(value.target);
    case 'scroll':
      return (
        (value.at === null || isPoint(value.at)) &&
        ['up', 'down', 'left', 'right'].includes(String(value.direction)) &&
        Number.isFinite(value.notches)
      );
    case 'scroll_to':
      return isRef(value);
    case 'type':
      return typeof value.text === 'string';
    case 'key':
      return Array.isArray(value.keys) && value.keys.every((key) => typeof key === 'string');
    case 'set_value':
      return typeof value.ref === 'string' && isValue(value.value);
    case 'navigate':
      return typeof value.to === 'string';
    default:
      return false;
  }
}

export function isActionResult(value: unknown): value is ActionResult {
  if (!isRecord(value)) return false;
  if (value.status === 'needs_approval') return typeof value.target === 'string';
  if (typeof value.message !== 'string') return false;
  return (
    value.status === 'failed' ||
    (value.status === 'done' && typeof value.url === 'string' && typeof value.title === 'string')
  );
}

export function isTargetQuestion(value: unknown): value is TargetQuestion {
  if (!isRecord(value)) return false;
  switch (value.use) {
    case 'click':
    case 'hover':
      return isTarget(value.target);
    case 'set_value':
      return isRef(value.target);
    case 'type':
      return true;
    case 'key':
      return typeof value.key === 'string';
    default:
      return false;
  }
}

export function isTargetReport(value: unknown): value is TargetReport {
  return (
    isRecord(value) &&
    typeof value.document === 'string' &&
    typeof value.host === 'string' &&
    (value.point === null || isPoint(value.point)) &&
    typeof value.description === 'string' &&
    (value.refusal === null || typeof value.refusal === 'string') &&
    typeof value.consequential === 'boolean'
  );
}

export function isSetValueRequest(value: unknown): value is SetValueRequest {
  return isRecord(value) && typeof value.ref === 'string' && isValue(value.value);
}
