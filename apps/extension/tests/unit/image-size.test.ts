import { describe, expect, it } from 'vitest';
import { fitForClaude, pngSize, toViewportPoint } from '@/screenshot/image-size';

describe('fitForClaude', () => {
  // Expected values come from Anthropic's vision documentation.
  it.each([
    [200, 200, 200, 200],
    [1092, 1092, 1092, 1092],
    [1920, 1080, 1456, 819],
    // The table in the docs says 1269; the reference code gives 1270. Both fit, so both are safe.
    [2000, 1500, 1270, 952],
    [3840, 2160, 1456, 819],
    [1075, 1520, 924, 1307],
  ])('%i×%i becomes %i×%i', (width, height, fitWidth, fitHeight) => {
    expect(fitForClaude({ width, height })).toEqual({ width: fitWidth, height: fitHeight });
  });
});

describe('pngSize', () => {
  it('reads the size from the file header', () => {
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    expect(pngSize(png)).toEqual({ width: 1, height: 1 });
    expect(() => pngSize(btoa('not an image, but long enough'))).toThrow();
  });
});

describe('toViewportPoint', () => {
  const image = { width: 1456, height: 819, viewport: { width: 1920, height: 1080 } };

  it('maps image pixels to page pixels', () => {
    expect(toViewportPoint(image, { x: 728, y: 409.5 })).toEqual({ x: 960, y: 540 });
    expect(toViewportPoint(image, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('rejects points outside the image', () => {
    for (const point of [
      { x: -1, y: 5 },
      { x: 1457, y: 5 },
      { x: 5, y: 820 },
      { x: NaN, y: 5 },
    ]) {
      expect(toViewportPoint(image, point)).toBeNull();
    }
  });
});
