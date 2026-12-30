import { describe, expect, it } from 'vitest';
import type { EmbeddedFrame, PrivateAreas } from '@/dom/types';
import { framesToCover } from '@/screenshot/frame-safety';

const frame = (index: number | null): EmbeddedFrame => ({
  rect: { x: (index ?? 99) * 100, y: 0, width: 90, height: 90 },
  index,
});
const doc = (path: number[] | null, frames: EmbeddedFrame[] = [], hasPrivate = false) =>
  ({
    url: '',
    title: '',
    viewport: { width: 1, height: 1, scrollX: 0, scrollY: 0, pixelRatio: 1, pinchZoom: 1 },
    path,
    areas: hasPrivate ? [{ x: 0, y: 0, width: 1, height: 1 }] : [],
    frames,
  }) satisfies PrivateAreas;

describe('framesToCover', () => {
  const [card, video] = [frame(0), frame(1)];
  const page = doc([], [card, video]);

  it('covers only the frame that holds private data', () => {
    expect(framesToCover(page, [doc([0], [], true), doc([1])])).toEqual([card.rect]);
    expect(framesToCover(page, [doc([1]), doc([0])])).toEqual([]);
  });

  it('covers a frame that did not answer, whatever other frames say', () => {
    expect(framesToCover(page, [doc([1])])).toEqual([card.rect]);
    expect(framesToCover(page, [doc([1]), doc([0, 0]), doc([2])])).toEqual([card.rect]);
    expect(framesToCover(page, [])).toEqual([card.rect, video.rect]);
  });

  it('covers a frame when something nested in it is private or silent', () => {
    const single = doc([], [card]);
    const outer = doc([0], [frame(3)]);
    expect(framesToCover(single, [outer, doc([0, 3])])).toEqual([]);
    expect(framesToCover(single, [outer, doc([0, 3], [], true)])).toEqual([card.rect]);
    expect(framesToCover(single, [outer])).toEqual([card.rect]);
    expect(framesToCover(single, [outer, doc([1, 3])])).toEqual([card.rect]);
  });

  it('covers frames whose position is unknown', () => {
    const hidden = frame(null);
    expect(framesToCover(doc([], [hidden]), [doc(null)])).toEqual([hidden.rect]);
  });

  it('does not trust two answers for the same position', () => {
    const answers = [doc([0]), doc([0], [], true), doc([1])];
    expect(framesToCover(page, answers)).toEqual([card.rect]);
    expect(framesToCover(page, answers.reverse())).toEqual([card.rect]);
  });
});
