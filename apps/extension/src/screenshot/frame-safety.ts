import type { EmbeddedFrame, PrivateAreas, Rect } from '@/dom/types';

/**
 * Decides which embedded frames a screenshot must cover, given what the documents inside the frames
 * reported. A frame is left visible only when the document at exactly its position in the frame tree
 * answered, holds nothing private, and the same is true for every frame visible inside it.
 */
export function framesToCover(page: PrivateAreas, documents: readonly PrivateAreas[]): Rect[] {
  const answers = new Map<string, PrivateAreas | 'ambiguous'>();
  for (const document of documents) {
    if (!document.path) continue;
    const key = keyOf(document.path);
    answers.set(key, answers.has(key) ? 'ambiguous' : document);
  }

  const isSafe = (parent: readonly number[], frame: EmbeddedFrame): boolean => {
    if (frame.index === null) return false;
    const path = [...parent, frame.index];
    const document = answers.get(keyOf(path));
    if (!document || document === 'ambiguous') return false;
    return document.areas.length === 0 && document.frames.every((nested) => isSafe(path, nested));
  };

  return page.frames.filter((frame) => !isSafe([], frame)).map(({ rect }) => rect);
}

function keyOf(path: readonly number[]): string {
  return path.join('/');
}
