import type { ContextState } from '@/context/browser-context';

export type AgentState = 'checking' | 'offline' | 'ready' | 'working' | 'asking' | 'failed';

const AGENT: Record<AgentState, { text: string; dot: string }> = {
  checking: { text: 'Connecting…', dot: 'bg-muted' },
  offline: { text: 'Not connected', dot: 'bg-warn' },
  ready: { text: 'Ready', dot: 'bg-ok' },
  working: { text: 'Working…', dot: 'bg-accent' },
  asking: { text: 'Needs your answer', dot: 'bg-warn' },
  failed: { text: 'Last request failed', dot: 'bg-danger' },
};

interface AgentStatusProps {
  agent: AgentState;
  page: ContextState;
  onOpenPage: () => void;
}

export function AgentStatus({ agent, page, onOpenPage }: AgentStatusProps) {
  const { text, dot } = AGENT[agent];
  return (
    <div className="shrink-0 text-xs text-muted">
      <div className="flex items-center gap-2 px-4 pb-2" role="status">
        <span aria-hidden="true" className={`size-1.5 rounded-full ${dot}`} />
        <span className="shrink-0" data-testid="agent-status" data-state={agent}>
          {text}
        </span>
        <button
          type="button"
          dir="auto"
          title="See what RULEX reads on this page"
          data-testid="page-status"
          data-state={page.status}
          onClick={onOpenPage}
          className="ml-auto min-w-0 truncate rounded underline decoration-line underline-offset-4 hover:text-ink"
        >
          {pageLabel(page)}
        </button>
      </div>
      <div className={`signal ${agent === 'working' ? 'signal-active' : ''}`} />
    </div>
  );
}

function pageLabel(page: ContextState): string {
  switch (page.status) {
    case 'loading':
      return page.tab?.title ?? 'Loading page…';
    case 'available':
      return page.tab.title ?? 'Current page';
    case 'restricted':
      return 'Page not available';
    case 'error':
      return 'Page check failed';
  }
}
