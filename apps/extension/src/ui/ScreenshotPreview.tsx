import { useState } from 'react';
import type { CaptureResult } from '@/screenshot/types';
import type { Platform } from './App';
import { TextButton } from './buttons';
import { Notice } from './Notice';

interface ScreenshotPreviewProps {
  tabId: number;
  capture: Platform['capture'];
}

/** Lets the user see the image the AI would get. */
export function ScreenshotPreview({ tabId, capture }: ScreenshotPreviewProps) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CaptureResult | null>(null);

  const take = async () => {
    setBusy(true);
    const reply = await capture(tabId);
    setResult(
      reply.ok ? reply.data : { ok: false, reason: 'failed', message: reply.error.message },
    );
    setBusy(false);
  };

  return (
    <section className="mt-4 space-y-3 border-t border-line pt-4">
      {result?.ok && (
        <figure>
          <img
            src={`data:${result.screenshot.mediaType};base64,${result.screenshot.data}`}
            alt={`Screenshot of ${result.screenshot.title || 'the page'}`}
            className="w-full rounded-lg border border-line"
          />
          <figcaption className="mt-1.5 text-xs text-muted">
            {new Date(result.screenshot.capturedAt).toLocaleTimeString()}, {result.screenshot.width}{' '}
            × {result.screenshot.height} pixels. Private fields are blacked out.
          </figcaption>
        </figure>
      )}
      {result?.ok === false && (
        <Notice tone="danger" title="Couldn’t take a screenshot">
          {result.message}
        </Notice>
      )}
      <TextButton disabled={busy} onClick={() => void take()}>
        {busy ? 'Taking screenshot…' : result?.ok ? 'Take another' : 'Take screenshot'}
      </TextButton>
      {!result && (
        <p className="text-xs text-muted">
          Chrome shows a “started debugging” bar for a few seconds while RULEX does this.
        </p>
      )}
    </section>
  );
}
