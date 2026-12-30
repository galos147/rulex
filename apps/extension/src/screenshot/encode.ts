import type { Rect } from '@/dom/types';
import { fitForClaude } from './image-size';
import type { Screenshot, Size } from './types';

export type EncodedImage = Pick<Screenshot, 'data' | 'mediaType' | 'width' | 'height'>;

const QUALITY = 0.9;
/** Extra cover around a hidden field, in CSS pixels, for rounding and borders. */
const MARGIN = 3;

/** Shrinks a PNG to the size Claude uses and covers the given areas of the page. */
export async function encodeForClaude(
  png: string,
  { viewport, hide }: { viewport: Size; hide: readonly Rect[] },
): Promise<EncodedImage> {
  const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
  const source = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  try {
    const { width, height } = fitForClaude(source);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create a canvas for the screenshot.');
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, width, height);

    context.fillStyle = '#000';
    const scaleX = width / viewport.width;
    const scaleY = height / viewport.height;
    for (const area of hide) {
      context.fillRect(
        (area.x - MARGIN) * scaleX,
        (area.y - MARGIN) * scaleY,
        (area.width + 2 * MARGIN) * scaleX,
        (area.height + 2 * MARGIN) * scaleY,
      );
    }

    const image = await canvas.convertToBlob({ type: 'image/webp', quality: QUALITY });
    return { data: await toBase64(image), mediaType: 'image/webp', width, height };
  } finally {
    source.close();
  }
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const CHUNK = 0x8000; // Stays below the limit on function arguments.
  let text = '';
  for (let start = 0; start < bytes.length; start += CHUNK) {
    text += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }
  return btoa(text);
}
