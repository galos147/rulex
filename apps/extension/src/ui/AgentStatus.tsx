import type { ConnectionStatus } from './useConnectionStatus';

export type AgentState = 'offline' | 'ready' | 'working' | 'failed';

const AGENT: Record<AgentState, { text: string; dot: string }> = {
  offline: { text: 'AI not connected', dot: 'bg-warn' },
  ready: { text: 'Ready', dot: 'bg-ok' },
  working: { text: 'Working…', dot: 'bg-accent' },
  failed: { text: 'Last request failed', dot: 'bg-danger' },
};

const PAGE: Record<ConnectionStatus['state'], string> = {
  loading: 'Checking page…',
  connected: 'Page connected',
  unavailable: 'Page not available',
  error: 'Page check failed',
};

export function AgentStatus({ agent, page }: { agent: AgentState; page: ConnectionStatus }) {
  const { text, dot } = AGENT[agent];
  return (
    <div className="shrink-0 text-xs text-muted">
      <div className="flex items-center gap-2 px-4 pb-2" role="status">
        <span aria-hidden="true" className={`size-1.5 rounded-full ${dot}`} />
        <span data-testid="agent-status" data-state={agent}>
          {text}
        </span>
        <span className="ml-auto" data-testid="page-status" data-state={page.state}>
          {PAGE[page.state]}
        </span>
      </div>
      <div className={`signal ${agent === 'working' ? 'signal-active' : ''}`} />
    </div>
  );
}
