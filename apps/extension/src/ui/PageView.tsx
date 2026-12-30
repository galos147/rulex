import { useEffect, useState } from 'react';
import type { BrowserContext, ContextState, PageReading } from '@/context/browser-context';
import type { ControlInfo, PageNode } from '@/dom/types';
import { TextButton } from './buttons';
import type { Platform } from './App';
import { Notice } from './Notice';
import { ScreenshotPreview } from './ScreenshotPreview';

const PROBLEM_TITLES: Record<Extract<PageReading, { ok: false }>['reason'], string> = {
  restricted: 'RULEX can’t read this page',
  loading: 'The page is still loading',
  changed: 'The page changed',
  failed: 'Couldn’t read the page',
};

interface PageViewProps {
  context: BrowserContext;
  state: ContextState;
  capture: Platform['capture'];
}

/** Shows exactly what RULEX reads from the active tab. */
export function PageView({ context, state, capture }: PageViewProps) {
  const [reading, setReading] = useState<PageReading | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Read again whenever the tab, its address or its availability changes.
  const pageKey = `${String(state.tab?.id)} ${String(state.tab?.url)} ${state.status}`;

  useEffect(() => {
    let current = true;
    void context.readPage().then((result) => {
      if (current) setReading(result);
    });
    return () => {
      current = false;
    };
  }, [context, pageKey, attempt]);

  const readAgain = (
    <TextButton
      onClick={() => {
        setAttempt((number) => number + 1);
      }}
    >
      Read again
    </TextButton>
  );

  if (!reading) return <p className="p-4 text-muted">Reading the page…</p>;
  if (!reading.ok) {
    return (
      <div className="p-4">
        <Notice
          tone={reading.reason === 'failed' ? 'danger' : 'neutral'}
          title={PROBLEM_TITLES[reading.reason]}
          action={readAgain}
        >
          {reading.reason === 'restricted'
            ? 'Chrome protects its own pages and the Web Store. Switch to a regular website.'
            : reading.message}
        </Notice>
      </div>
    );
  }

  const { page, tab } = reading;
  const controls = page.nodes.filter((node) => node.kind === 'control').length;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <h2 className="font-semibold break-words" dir="auto">
        {page.title || 'Untitled page'}
      </h2>
      <p className="mt-0.5 text-xs break-all text-muted">{page.url}</p>
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-muted">
          {controls} {controls === 1 ? 'control' : 'controls'}
          {page.truncated && ', long page shortened'}
        </p>
        {readAgain}
      </div>
      <ScreenshotPreview key={pageKey} tabId={tab.id} capture={capture} />
      <ol data-testid="page-nodes" className="mt-4 space-y-2 border-t border-line pt-4">
        {page.nodes.map((node, index) => (
          <li key={index} dir="auto" className={node.inViewport ? '' : 'text-muted'}>
            <NodeLine node={node} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function NodeLine({ node }: { node: PageNode }) {
  if (node.kind === 'text') return <p className="break-words">{node.text}</p>;
  if (node.kind === 'heading') return <p className="font-semibold break-words">{node.text}</p>;
  const details = controlDetails(node);
  return (
    <p className="break-words">
      <span className="mr-2 rounded bg-user px-1.5 py-0.5 text-xs text-ink">{node.role}</span>
      {node.name || <span className="text-muted">no name</span>}
      {details && <span className="text-xs text-muted"> ({details})</span>}
    </p>
  );
}

function controlDetails(control: ControlInfo): string {
  return [
    control.sensitive && `private, ${control.filled ? 'filled in' : 'empty'}, not read`,
    control.value && `“${control.value}”`,
    control.checked === true && 'on',
    control.checked === false && 'off',
    control.checked === 'mixed' && 'partly on',
    control.expanded === true && 'open',
    control.expanded === false && 'closed',
    control.selected && 'selected',
    control.disabled && 'disabled',
    control.covered && 'covered',
  ]
    .filter(Boolean)
    .join(', ');
}
