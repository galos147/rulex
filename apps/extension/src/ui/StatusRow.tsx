import type { ConnectionStatus } from './useConnectionStatus';

interface StatusRowProps {
  id: string;
  label: string;
  status: ConnectionStatus;
  unavailable: { text: string; hint: string };
}

const DOT_CLASS: Record<ConnectionStatus['state'], string> = {
  loading: 'bg-muted animate-pulse motion-reduce:animate-none',
  connected: 'bg-ok',
  unavailable: 'bg-warn',
  error: 'bg-danger',
};

export function StatusRow({ id, label, status, unavailable }: StatusRowProps) {
  const { text, hint } = describe(status, unavailable);
  return (
    <li className="flex gap-3 py-3" data-testid={id} data-state={status.state}>
      <span
        aria-hidden="true"
        className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT_CLASS[status.state]}`}
      />
      <div className="min-w-0">
        <p className="font-medium">{label}</p>
        <p className="text-muted">{text}</p>
        {hint && <p className="mt-1 break-words text-muted">{hint}</p>}
      </div>
    </li>
  );
}

function describe(
  status: ConnectionStatus,
  unavailable: StatusRowProps['unavailable'],
): { text: string; hint?: string } {
  switch (status.state) {
    case 'loading':
      return { text: 'Checking…' };
    case 'connected':
      return { text: 'Connected' };
    case 'unavailable':
      return unavailable;
    case 'error':
      return { text: 'Check failed', hint: status.message };
  }
}
