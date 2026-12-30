import type { ControlInfo, PageNode, PageSnapshot } from '@/dom/types';

/** The limit Claude's browser tool sets for one reading. */
const MAX_CHARACTERS = 50_000;

export type PageFilter = 'visible' | 'interactive' | 'all';

/** Lists the page for Claude, one item per line. Page text is quoted, so it can't imitate the list. */
export function formatPage(page: PageSnapshot, filter: PageFilter): string {
  const { viewport } = page;
  const offScreen = page.nodes.filter((node) => !node.inViewport).length;

  const notes = [
    `Window ${String(viewport.width)}x${String(viewport.height)}, scrolled to ${String(viewport.scrollY)} of ${String(viewport.pageHeight)} pixels.`,
  ];
  if (filter !== 'all' && offScreen > 0) {
    notes.push(
      `${String(offScreen)} more items are off screen. Use the filter "all" to list them.`,
    );
  }
  if (page.truncated) notes.push('The page is very large, so part of it is missing.');
  return limit([...notes, '', ...listPage(page, filter)].join('\n'));
}

/** One line for each item. The same item gives the same line in every reading. */
export function listPage(page: PageSnapshot, filter: PageFilter): string[] {
  return page.nodes
    .filter(
      (node) =>
        (filter === 'all' || node.inViewport) &&
        (filter !== 'interactive' || node.kind === 'control'),
    )
    .map(formatNode);
}

/** Plain text of the whole page, for reading rather than operating it. */
export function formatText(page: PageSnapshot): string {
  const lines = page.nodes
    .map((node) => (node.kind === 'control' ? node.name : node.text))
    .filter((line) => line !== '');
  if (page.truncated) lines.push('[The page is very large, so part of it is missing.]');
  return limit(lines.join('\n')) || 'The page has no readable text.';
}

function formatNode(node: PageNode): string {
  if (node.kind === 'text') return `text ${JSON.stringify(node.text)}`;
  if (node.kind === 'heading') return `heading ${String(node.level)} ${JSON.stringify(node.text)}`;
  const details = describe(node);
  const line = `${node.role} ${JSON.stringify(node.name)} [${node.ref}]`;
  return details.length > 0 ? `${line} (${details.join(', ')})` : line;
}

function describe(control: ControlInfo): string[] {
  const details: string[] = [];
  if (control.sensitive) details.push(control.filled ? 'private, filled in' : 'private, empty');
  if (control.value !== undefined) details.push(`value ${JSON.stringify(control.value)}`);
  if (control.options) details.push(`options ${JSON.stringify(control.options)}`);
  if (control.checked !== undefined) {
    details.push(
      control.checked === 'mixed' ? 'partly checked' : control.checked ? 'checked' : 'not checked',
    );
  }
  if (control.expanded !== undefined) details.push(control.expanded ? 'expanded' : 'collapsed');
  if (control.selected) details.push('selected');
  if (control.disabled) details.push('disabled');
  if (control.covered) details.push('covered by something else');
  if (control.href) details.push(`link to ${JSON.stringify(control.href)}`);
  return details;
}

function limit(text: string): string {
  if (text.length <= MAX_CHARACTERS) return text;
  const note = '\n[Cut off here because the page is too long.]';
  return text.slice(0, MAX_CHARACTERS - note.length) + note;
}
