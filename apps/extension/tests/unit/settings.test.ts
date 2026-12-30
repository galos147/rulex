import { describe, expect, it } from 'vitest';
import { createSettingsController, DEFAULT_SETTINGS } from '@/settings/controller';
import { memoryArea } from './helpers';

describe('settings', () => {
  it('starts with defaults, saves changes and restores them', async () => {
    const { area } = memoryArea();
    const settings = createSettingsController(area);
    await settings.load();
    expect(settings.getState()).toEqual(DEFAULT_SETTINGS);
    settings.update({ textSize: 'large' });
    const reopened = createSettingsController(area);
    await reopened.load();
    expect(reopened.getState()).toEqual({ ...DEFAULT_SETTINGS, textSize: 'large' });
  });

  it('replaces invalid stored values with defaults', async () => {
    const settings = createSettingsController(
      memoryArea({ settings: { sendKey: 'mod-enter', textSize: 42 } }).area,
    );
    await settings.load();
    expect(settings.getState()).toEqual({ ...DEFAULT_SETTINGS, sendKey: 'mod-enter' });
  });
});
