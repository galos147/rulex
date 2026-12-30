import { isRecord } from '@/guards';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextNodeInfo {
  kind: 'text';
  text: string;
  inViewport: boolean;
}

export interface HeadingInfo {
  kind: 'heading';
  level: number;
  text: string;
  inViewport: boolean;
}

/** Something the user can operate, or a frame. Coordinates are CSS pixels in the viewport. */
export interface ControlInfo {
  kind: 'control';
  /** Identifies the element until the page is replaced, e.g. "e12". */
  ref: string;
  role: string;
  name: string;
  rect: Rect;
  inViewport: boolean;
  /** Another element is on top of its centre, e.g. a dialog. */
  covered?: true;
  disabled?: true;
  /** Absent for sensitive fields and controls without a value. */
  value?: string;
  /** The field holds private data. Its contents are never read into the snapshot. */
  sensitive?: true;
  /** For sensitive fields: whether anything has been entered. */
  filled?: boolean;
  checked?: boolean | 'mixed';
  expanded?: boolean;
  selected?: boolean;
  options?: string[];
  href?: string;
}

export type PageNode = TextNodeInfo | HeadingInfo | ControlInfo;

export interface PageSnapshot {
  /** Different for every page that loads, also at the same address. */
  document: string;
  url: string;
  title: string;
  language: string;
  capturedAt: number;
  viewport: {
    width: number;
    height: number;
    scrollX: number;
    scrollY: number;
    pageWidth: number;
    pageHeight: number;
  };
  /** In reading order. */
  nodes: PageNode[];
  /** True when the page was too large and off-screen content was left out. */
  truncated: boolean;
}

export interface EmbeddedFrame {
  rect: Rect;
  /** Position among the frames of its document, or null when the browser doesn't list it. */
  index: number | null;
}

/** What a screenshot needs to know about the page. */
export interface PrivateAreas {
  url: string;
  title: string;
  viewport: {
    width: number;
    height: number;
    scrollX: number;
    scrollY: number;
    /** Physical pixels per CSS pixel, including page zoom. */
    pixelRatio: number;
    /** 1 unless the user zoomed in with a pinch gesture, which moves everything on screen. */
    pinchZoom: number;
  };
  /** Position in the frame tree: empty for the page itself, null when it can't be determined. */
  path: number[] | null;
  /** Filled-in private fields on screen, to be covered in the image. */
  areas: Rect[];
  /** Embedded frames on screen. Their contents have to be checked from inside each frame. */
  frames: EmbeddedFrame[];
}

export function isPrivateAreas(value: unknown): value is PrivateAreas {
  return (
    isRecord(value) &&
    typeof value.url === 'string' &&
    typeof value.title === 'string' &&
    isRecord(value.viewport) &&
    typeof value.viewport.width === 'number' &&
    typeof value.viewport.height === 'number' &&
    typeof value.viewport.pixelRatio === 'number' &&
    typeof value.viewport.pinchZoom === 'number' &&
    (value.path === null || isListOf(value.path, Number.isInteger)) &&
    isListOf(value.areas, isRect) &&
    isListOf(
      value.frames,
      (frame) =>
        isRecord(frame) &&
        isRect(frame.rect) &&
        (frame.index === null || Number.isInteger(frame.index)),
    )
  );
}

function isRect(value: unknown): boolean {
  return (
    isRecord(value) && ['x', 'y', 'width', 'height'].every((k) => typeof value[k] === 'number')
  );
}

function isListOf(value: unknown, isItem: (item: unknown) => boolean): boolean {
  return Array.isArray(value) && value.every(isItem);
}

/** Checks the outer shape; the sender is always RULEX's own content script. */
export function isPageSnapshot(value: unknown): value is PageSnapshot {
  return (
    isRecord(value) &&
    typeof value.document === 'string' &&
    typeof value.url === 'string' &&
    typeof value.title === 'string' &&
    typeof value.capturedAt === 'number' &&
    typeof value.truncated === 'boolean' &&
    isRecord(value.viewport) &&
    Array.isArray(value.nodes) &&
    value.nodes.every(
      (node) => isRecord(node) && ['text', 'heading', 'control'].includes(String(node.kind)),
    )
  );
}
