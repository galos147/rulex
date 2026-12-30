import type { Screenshot, Size } from './types';

/**
 * Claude shrinks images beyond these limits before looking at them, which would shift every
 * coordinate it returns. These are the limits of the standard tier, which every model accepts.
 * https://platform.claude.com/docs/en/build-with-claude/vision-coordinates
 */
const PATCH = 28;
const MAX_EDGE = 1568;
const MAX_TOKENS = 1568;

/** The largest size with the same proportions that Claude uses without resizing. */
export function fitForClaude({ width, height }: Size): Size {
  if (fits(width, height)) return { width, height };
  if (height > width) {
    const turned = fitForClaude({ width: height, height: width });
    return { width: turned.height, height: turned.width };
  }
  // Divides by the ratio like the documented method does; rearranging it changes some roundings.
  const ratio = width / height;
  const shorterSide = (long: number) => Math.max(roundTiesToEven(long / ratio), 1);
  let low = 1; // always fits
  let high = width; // never fits
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (fits(middle, shorterSide(middle))) low = middle;
    else high = middle;
  }
  return { width: low, height: shorterSide(low) };
}

/** Reads the size from the header of a base64 PNG, without decoding the image. */
export function pngSize(png: string): Size {
  const header = Uint8Array.from(atob(png.slice(0, 32)), (character) => character.charCodeAt(0));
  const view = new DataView(header.buffer);
  if (header.length < 24 || view.getUint32(0) !== 0x89504e47) throw new Error('Not a PNG image.');
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Converts a position in the image to CSS pixels in the page, or null when outside the image. */
export function toViewportPoint(
  image: Pick<Screenshot, 'width' | 'height' | 'viewport'>,
  { x, y }: { x: number; y: number },
): { x: number; y: number } | null {
  if (!(x >= 0 && y >= 0 && x <= image.width && y <= image.height)) return null;
  return {
    x: (x / image.width) * image.viewport.width,
    y: (y / image.height) * image.viewport.height,
  };
}

function fits(width: number, height: number): boolean {
  const columns = Math.ceil(width / PATCH);
  const rows = Math.ceil(height / PATCH);
  return Math.max(columns, rows) * PATCH <= MAX_EDGE && columns * rows <= MAX_TOKENS;
}

/** Matches how the API rounds exact halves. */
function roundTiesToEven(value: number): number {
  const floor = Math.floor(value);
  if (value - floor !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}
