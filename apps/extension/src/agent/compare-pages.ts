/*
 * diffLines() and the marks in describeChanges() are adapted from Nanobrowser
 * (https://github.com/nanobrowser/nanobrowser, src/browser-control/core/perception/diff.ts),
 * licensed under the Apache License 2.0. Changed for RULEX: smaller, other line format, no revisions.
 * See public/third-party-notices.txt.
 */
import { listPage } from '@/ai/format-page';
import type { PageSnapshot } from '@/dom/types';

/**
 * What an action did to the page, as far as RULEX can see. "left" means another page is shown now;
 * "unknown" that the page couldn't be read afterwards.
 */
export type Effect = 'changed' | 'none' | 'left' | 'unknown';

export interface Comparison {
  effect: Effect;
  /** For the model. Page text in it is quoted. */
  text: string;
}

const MAX_LINES = 2500;
const MAX_CHANGES = 4000;
const MAX_NEW_PAGE = 8000;

/**
 * Tells the model what happened after an action, so it doesn't have to assume. `onScreenOnly` is for
 * scrolling, which changes nothing but what is visible.
 */
export function comparePages(
  before: PageSnapshot | null,
  after: PageSnapshot,
  { onScreenOnly = false } = {},
): Comparison {
  const stayed = before?.document === after.document && addressOf(before) === addressOf(after);
  if (!stayed) {
    const lines = listPage(after, 'visible').join('\n');
    return { effect: 'left', text: `This page is open now:\n${shorten(lines, MAX_NEW_PAGE)}` };
  }
  const filter = onScreenOnly ? 'visible' : 'all';
  const old = listPage(before, filter);
  const now = listPage(after, filter);
  if (old.length === now.length && old.every((line, index) => line === now[index])) {
    return { effect: 'none', text: 'Nothing changed on the page as far as RULEX can see.' };
  }
  const changes = diffLines(old, now);
  if (!changes) return { effect: 'changed', text: 'Much of the page changed. Read it again.' };
  return {
    effect: 'changed',
    text: `Changes on the page (+ new, - gone, ~ different now):\n${shorten(describeChanges(changes), MAX_CHANGES)}`,
  };
}

/** Parameters and fragments often change while the page stays the same. */
function addressOf({ url }: PageSnapshot): string {
  return url.split(/[?#]/)[0] ?? url;
}

interface Change {
  kind: 'keep' | 'add' | 'remove';
  line: string;
}

/** How to get from the old lines to the new ones with few changes, or null when there is too much to compare. */
export function diffLines(old: string[], now: string[]): Change[] | null {
  let head = 0;
  while (head < old.length && head < now.length && old[head] === now[head]) head++;
  let tail = 0;
  const shorter = Math.min(old.length, now.length) - head;
  while (tail < shorter && old.at(-1 - tail) === now.at(-1 - tail)) tail++;

  const a = old.slice(head, old.length - tail);
  const b = now.slice(head, now.length - tail);
  if (a.length > MAX_LINES || b.length > MAX_LINES) return null;
  // Length of the longest common part of a[i..] and b[j..], one row for each i.
  const width = b.length + 1;
  const common = new Uint16Array((a.length + 1) * width);
  const at = (i: number, j: number) => common[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i * width + j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }

  const keep = (line: string): Change => ({ kind: 'keep', line });
  const changes = old.slice(0, head).map(keep);
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const from = a[i];
    const to = b[j];
    if (from !== undefined && from === to) {
      changes.push({ kind: 'keep', line: from });
      i++;
      j++;
    } else if (from !== undefined && (to === undefined || at(i + 1, j) >= at(i, j + 1))) {
      changes.push({ kind: 'remove', line: from });
      i++;
    } else if (to !== undefined) {
      changes.push({ kind: 'add', line: to });
      j++;
    }
  }
  return [...changes, ...old.slice(old.length - tail).map(keep)];
}

function describeChanges(changes: Change[]): string {
  const refs = (kind: Change['kind']) =>
    new Set(changes.flatMap((change) => (change.kind === kind ? (refOf(change.line) ?? []) : [])));
  const added = refs('add');
  const removed = refs('remove');
  return changes
    .flatMap(({ kind, line }) => {
      if (kind === 'keep') return [];
      const ref = refOf(line);
      if (kind === 'add') return `${ref && removed.has(ref) ? '~' : '+'} ${line}`;
      return ref && added.has(ref) ? [] : `- ${line}`;
    })
    .join('\n');
}

/** The reference of a control. Page text can contain something that looks like one. */
function refOf(line: string): string | undefined {
  if (/^(text|heading) /.test(line)) return undefined;
  return /" \[(e\d+)\](?: \(|$)/.exec(line)?.[1];
}

function shorten(text: string, limit: number): string {
  if (text.length <= limit) return text;
  // Whole lines where possible, but one line can be longer than all there is room for.
  const end = text.lastIndexOf('\n', limit);
  return `${text.slice(0, end > 0 ? end : limit)}\n[There is more. Read the page to see it.]`;
}
