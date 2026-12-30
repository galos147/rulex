import { describe, expect, it } from 'vitest';
import { createShortcutsController, matchShortcuts } from '@/shortcuts/controller';
import { memoryArea } from './helpers';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function start(area = memoryArea().area) {
  const shortcuts = createShortcutsController(area);
  await shortcuts.load();
  const names = () => shortcuts.getState().items.map((item) => item.name);
  return { shortcuts, names };
}

describe('shortcuts', () => {
  it('normalises names, sorts, edits, deletes and persists', async () => {
    const { area } = memoryArea();
    const { shortcuts, names } = await start(area);
    expect(shortcuts.save({ name: '/Weekly Report', prompt: ' Summarise ' })).toBeNull();
    expect(shortcuts.save({ name: 'compare', prompt: 'Compare' })).toBeNull();
    expect(names()).toEqual(['compare', 'weekly-report']);
    const report = shortcuts.getState().items[1];
    expect(report?.prompt).toBe('Summarise');
    expect(shortcuts.save({ id: report?.id, name: 'report', prompt: 'New' })).toBeNull();
    expect(names()).toEqual(['compare', 'report']);
    await flush();
    const reopened = await start(area);
    expect(reopened.names()).toEqual(['compare', 'report']);
    reopened.shortcuts.remove(report?.id ?? '');
    await flush();
    expect(names()).toEqual(['compare']);
  });

  it('refuses unusable names, empty prompts and duplicates', async () => {
    const { shortcuts, names } = await start();
    expect(shortcuts.save({ name: '  ', prompt: 'x' })).toMatch(/name/i);
    expect(shortcuts.save({ name: 'a/b', prompt: 'x' })).toMatch(/letters/i);
    expect(shortcuts.save({ name: 'ok', prompt: ' ' })).toMatch(/prompt/i);
    shortcuts.save({ name: 'ok', prompt: 'x' });
    expect(shortcuts.save({ name: 'OK', prompt: 'y' })).toMatch(/already/i);
    expect(names()).toEqual(['ok']);
  });

  it('accepts names in any language and skips damaged records', async () => {
    const { shortcuts, names } = await start(memoryArea({ shortcuts: [{ id: 1 }, null] }).area);
    expect(names()).toEqual([]);
    expect(shortcuts.save({ name: 'סיכום', prompt: 'x' })).toBeNull();
  });

  it('matches only while a single slash word is being typed', () => {
    const items = ['compare', 'report'].map((name) => ({ id: name, name, prompt: name }));
    const match = (draft: string) => matchShortcuts(draft, items)?.map((item) => item.name);
    expect(match('/')).toEqual(['compare', 'report']);
    expect(match('/RE')).toEqual(['report']);
    expect(match('/zzz')).toEqual([]);
    expect(match('hello /re')).toBeUndefined();
    expect(match('/report now')).toBeUndefined();
  });
});
