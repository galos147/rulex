import { describe, expect, it } from 'vitest';
import { comparePages, diffLines } from '@/agent/compare-pages';
import type { PageNode, PageSnapshot } from '@/dom/types';

const text = (value: string, inViewport = true): PageNode => ({
  kind: 'text',
  text: value,
  inViewport,
});
const field = (ref: string, value: string): PageNode => ({
  kind: 'control',
  ref,
  role: 'textbox',
  name: 'Name',
  value,
  rect: { x: 0, y: 0, width: 1, height: 1 },
  inViewport: true,
});
const page = (nodes: PageNode[], url = 'https://a.example/x'): PageSnapshot => ({
  document: 'd1',
  url,
  title: '',
  language: '',
  capturedAt: 0,
  viewport: { width: 1, height: 1, scrollX: 0, scrollY: 0, pageWidth: 1, pageHeight: 1 },
  nodes,
  truncated: false,
});

describe('comparing pages', () => {
  it('lists what is new, gone and different', () => {
    const before = page([text('A'), text('Old'), field('e1', ''), text('Z')]);
    const after = page([text('A'), field('e1', 'Dana'), text('New'), text('Z')]);
    const { effect, text: said } = comparePages(before, after);
    expect(effect).toBe('changed');
    expect(said.split('\n').slice(1)).toEqual([
      '- text "Old"',
      '~ textbox "Name" [e1] (value "Dana")',
      '+ text "New"',
    ]);
  });

  it('is not fooled by page text that looks like a control', () => {
    const fake = 'x" [e1] (';
    const { text: said } = comparePages(page([text(fake)]), page([field('e1', 'a')]));
    expect(said).toContain('- text');
    expect(said).toContain('+ textbox');
  });

  it('notices another page, but not other parameters', () => {
    const before = page([text('A')]);
    expect(comparePages(before, page([text('A')], 'https://a.example/x?q=1#b')).effect).toBe(
      'none',
    );
    expect(comparePages(before, page([text('A')], 'https://a.example/y')).effect).toBe('left');
    expect(comparePages(null, before).effect).toBe('left');
    expect(comparePages(before, { ...before, document: 'd2' }).effect).toBe('left');
  });

  it('sees scrolling only when asked to', () => {
    const before = page([text('A'), text('B', false)]);
    const after = page([text('A', false), text('B')]);
    expect(comparePages(before, after).effect).toBe('none');
    expect(comparePages(before, after, { onScreenOnly: true }).effect).toBe('changed');
  });

  it('keeps long changes short', () => {
    const lines = Array.from({ length: 1000 }, (_, i) => text(`Line ${String(i)}`));
    const { text: said } = comparePages(page([]), page(lines));
    expect(said.length).toBeLessThan(4200);
    expect(said).toContain('There is more');
    const huge = Array.from({ length: 3000 }, (_, i) => text(`Line ${String(i)}`));
    expect(comparePages(page([text('A')]), page(huge)).text).toContain('Much of the page');
  });

  it('shortens one endless line too', () => {
    const { text: said } = comparePages(page([]), page([text('x'.repeat(50_000))]));
    expect(said.length).toBeLessThan(4200);
    expect(said).toContain('+ text "xxx');
  });

  it('gives a script that turns the old lines into the new ones', () => {
    // Fixed numbers, so a failure can be repeated.
    let seed = 7;
    const random = (limit: number) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % limit;
    for (let run = 0; run < 300; run++) {
      const make = () => Array.from({ length: random(9) }, () => 'abc'[random(3)] ?? 'a');
      const [old, now] = [make(), make()];
      const changes = diffLines(old, now) ?? [];
      const lines = (skip: string) =>
        changes.filter(({ kind }) => kind !== skip).map(({ line }) => line);
      expect(lines('add')).toEqual(old);
      expect(lines('remove')).toEqual(now);
    }
  });
});
