import { useState } from 'react';
import type { Step } from '@/chat/types';

interface StepListProps {
  steps: readonly Step[];
  /** How the page looked after a step, by step. Older ones are gone. */
  pictures: Readonly<Record<string, string>>;
  /** Shows the list right away. Otherwise only its length. */
  running?: boolean;
}

/** What RULEX did, step by step. */
export function StepList({ steps, pictures, running = false }: StepListProps) {
  const [open, setOpen] = useState(running);
  return (
    <details
      open={open}
      onToggle={(event) => {
        // Pictures inside have a toggle of their own.
        if (event.target === event.currentTarget) setOpen(event.currentTarget.open);
      }}
      className="text-xs text-muted"
    >
      <summary className="cursor-pointer rounded select-none hover:text-ink">
        {steps.length === 1 ? '1 step' : `${String(steps.length)} steps`}
      </summary>
      <ol className="mt-1.5 space-y-1 border-l border-line pl-3">
        {steps.map((step) => (
          <li key={step.id} dir="auto" className="break-words">
            <span className={step.ok ? '' : 'text-danger'}>
              {!step.ok && <span className="font-medium">Didn’t work. </span>}
              {step.label}
            </span>
            {pictures[step.id] && (
              <details>
                <summary className="w-fit cursor-pointer rounded underline decoration-line underline-offset-4 hover:text-ink">
                  See the page
                </summary>
                <img
                  src={pictures[step.id]}
                  alt="The page after this step"
                  className="mt-1 w-full rounded border border-line"
                />
              </details>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
