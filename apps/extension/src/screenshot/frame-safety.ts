import type { EmbeddedFrame, PrivateAreas, Rect } from '@/dom/types';

/**
 * Decides which embedded frames a screenshot must cover, given what the documents inside the frames
 * reported. Neither side knows which frame element belongs to which document, so they are matched by
 * size. Anything uncertain is covered: a frame without an answer, or one of several equal-sized
 * frames when any of those holds private data.
 */
export function framesToCover(page: PrivateAreas, documents: readonly PrivateAreas[]): Rect[] {
  const allFrames = [page, ...documents].flatMap(({ frames }) => frames);

  const isSafe = (frame: EmbeddedFrame, parents: readonly PrivateAreas[]): boolean => {
    const candidates = documents.filter((document) => sameSize(frame, document.viewport));
    const rivals = allFrames.filter((other) => sameSize(frame, other));
    if (candidates.length < rivals.length) return false;
    return candidates.every(
      (document) =>
        // Already being checked further up; its own result decides.
        parents.includes(document) ||
        (document.areas.length === 0 &&
          document.frames.every((nested) => isSafe(nested, [...parents, document]))),
    );
  };

  return page.frames.filter((frame) => !isSafe(frame, [])).map(({ rect }) => rect);
}

interface Dimensions {
  width: number;
  height: number;
}

function sameSize(a: Dimensions, b: Dimensions): boolean {
  return Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1;
}
