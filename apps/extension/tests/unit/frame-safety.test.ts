import { describe, expect, it } from 'vitest';
import type { EmbeddedFrame, PrivateAreas } from '@/dom/types';
import { framesToCover } from '@/screenshot/frame-safety';

const frame = (width: number, height: number, x = 0, onScreen = true): EmbeddedFrame => ({
  rect: { x, y: 0, width: width + 4, height: height + 4 },
  width,
  height,
  onScreen,
});
const doc = (width: number, height: number, frames: EmbeddedFrame[] = [], hasPrivate = false) =>
  ({
    url: '',
    title: '',
    viewport: { width, height, scrollX: 0, scrollY: 0, pixelRatio: 1, pinchZoom: 1 },
    areas: hasPrivate ? [{ x: 0, y: 0, width: 1, height: 1 }] : [],
    frames,
  }) satisfies PrivateAreas;

describe('framesToCover', () => {
  const card = frame(300, 200);
  const video = frame(640, 360, 400);
  const page = doc(1200, 800, [card, video]);

  it('covers only the frame that holds private data', () => {
    expect(framesToCover(page, [doc(300, 200, [], true), doc(640, 360)])).toEqual([card.rect]);
    expect(framesToCover(page, [doc(300, 200), doc(640, 360)])).toEqual([]);
  });

  it('allows for rounding', () => {
    expect(framesToCover(page, [doc(301, 199), doc(640, 360)])).toEqual([]);
  });

  it('covers a visible frame that did not answer', () => {
    expect(framesToCover(page, [doc(640, 360)])).toEqual([card.rect]);
    expect(framesToCover(page, [])).toEqual([card.rect, video.rect]);
  });

  it('covers every frame of a size when it cannot tell them apart', () => {
    const twin = frame(300, 200, 500);
    const twins = doc(1200, 800, [card, twin]);
    expect(framesToCover(twins, [doc(300, 200), doc(300, 200, [], true)])).toHaveLength(2);
    expect(framesToCover(twins, [doc(300, 200)])).toHaveLength(2);
    expect(framesToCover(twins, [doc(300, 200), doc(300, 200)])).toEqual([]);
  });

  it('is not fooled by an off-screen frame of the same size', () => {
    const both = doc(1200, 800, [card, frame(300, 200, 5000, false)]);
    // One answer for two frames: the visible one may be the silent one.
    expect(framesToCover(both, [doc(300, 200)])).toEqual([card.rect]);
    expect(framesToCover(both, [doc(300, 200), doc(300, 200)])).toEqual([]);
  });

  it('covers everything when private data is in a frame it cannot place', () => {
    const answers = [doc(300, 200), doc(640, 360), doc(77, 77, [], true)];
    expect(framesToCover(page, answers)).toEqual([card.rect, video.rect]);
  });

  it('stays fast when many equal frames contain each other', () => {
    const many = Array.from({ length: 60 }, () => doc(300, 200, [frame(300, 200)]));
    const started = performance.now();
    framesToCover(doc(1200, 800, [card]), [...many, doc(300, 200)]);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('looks inside nested frames', () => {
    const outer = doc(300, 200, [frame(100, 50)]);
    const single = doc(1200, 800, [card]);
    expect(framesToCover(single, [outer, doc(100, 50, [], true)])).toEqual([card.rect]);
    expect(framesToCover(single, [outer])).toEqual([card.rect]);
    expect(framesToCover(single, [outer, doc(100, 50)])).toEqual([]);
  });

  it('does not loop on frames nested in frames of the same size', () => {
    const nested = doc(300, 200, [frame(300, 200)]);
    expect(framesToCover(doc(1200, 800, [card]), [nested, doc(300, 200)])).toEqual([]);
    expect(framesToCover(doc(1200, 800, [card]), [nested, doc(300, 200, [], true)])).toEqual([
      card.rect,
    ]);
  });
});
