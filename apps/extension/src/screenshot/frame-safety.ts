import type { EmbeddedFrame, PrivateAreas, Rect } from '@/dom/types';

/** Pages with more frames than this are not worth the matching; everything is covered instead. */
const MAX_FRAMES = 300;

/**
 * Decides which embedded frames a screenshot must cover, given what the documents inside the frames
 * reported. Neither side knows which frame element belongs to which document, so they are matched by
 * size. Anything uncertain is covered: a frame without an answer, or one of several equal-sized
 * frames when any of those holds private data.
 */
export function framesToCover(page: PrivateAreas, documents: readonly PrivateAreas[]): Rect[] {
  const visible = page.frames.filter(({ onScreen }) => onScreen);
  const everything = visible.map(({ rect }) => rect);
  const allFrames = [page, ...documents].flatMap(({ frames }) => frames);
  if (allFrames.length > MAX_FRAMES || documents.length > MAX_FRAMES) return everything;

  const isPlaced = (document: PrivateAreas) =>
    allFrames.some((frame) => sameSize(frame, document.viewport));
  if (documents.some((document) => document.areas.length > 0 && !isPlaced(document))) {
    return everything;
  }

  /** The documents that may be inside a frame, or null when not all such frames answered. */
  const documentsFor = (frame: EmbeddedFrame): PrivateAreas[] | null => {
    const candidates = documents.filter((document) => sameSize(frame, document.viewport));
    const rivals = allFrames.filter((other) => sameSize(frame, other));
    return candidates.length === rivals.length ? candidates : null;
  };

  /** Visits every document that may be shown in the frame, directly or nested, once. */
  const isSafe = (frame: EmbeddedFrame): boolean => {
    const visited = new Set<PrivateAreas>();
    const pending = [frame];
    for (let next = pending.pop(); next; next = pending.pop()) {
      const candidates = documentsFor(next);
      if (!candidates) return false;
      for (const document of candidates) {
        if (visited.has(document)) continue;
        visited.add(document);
        if (document.areas.length > 0) return false;
        pending.push(...document.frames.filter(({ onScreen }) => onScreen));
      }
    }
    return true;
  };

  return visible.filter((frame) => !isSafe(frame)).map(({ rect }) => rect);
}

interface Dimensions {
  width: number;
  height: number;
}

function sameSize(a: Dimensions, b: Dimensions): boolean {
  return Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1;
}
