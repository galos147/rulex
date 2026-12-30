import { isRecord } from '@/guards';

export interface Size {
  width: number;
  height: number;
}

export interface Screenshot {
  id: string;
  tabId: number;
  /** Null for a preview the user asked for outside a task. */
  taskId: string | null;
  url: string;
  title: string;
  capturedAt: number;
  mediaType: 'image/webp';
  /** Base64, without a data: prefix. */
  data: string;
  /** Image size in pixels. Claude sees exactly this size and answers in these coordinates. */
  width: number;
  height: number;
  /** Size of the page area in the image, in CSS pixels. */
  viewport: Size;
}

export interface CaptureRequest {
  tabId: number;
  taskId: string | null;
}

export type CaptureFailureReason =
  'restricted' | 'loading' | 'closed' | 'changed' | 'timeout' | 'failed';

export type CaptureResult =
  | { ok: true; screenshot: Screenshot }
  | { ok: false; reason: CaptureFailureReason; message: string };

export function isCaptureRequest(value: unknown): value is CaptureRequest {
  return (
    isRecord(value) &&
    Number.isInteger(value.tabId) &&
    (value.taskId === null || typeof value.taskId === 'string')
  );
}

export function isCaptureResult(value: unknown): value is CaptureResult {
  if (!isRecord(value)) return false;
  if (value.ok === false) {
    return typeof value.reason === 'string' && typeof value.message === 'string';
  }
  const { screenshot } = value;
  return (
    value.ok === true &&
    isRecord(screenshot) &&
    typeof screenshot.data === 'string' &&
    typeof screenshot.width === 'number' &&
    typeof screenshot.height === 'number' &&
    isRecord(screenshot.viewport)
  );
}
