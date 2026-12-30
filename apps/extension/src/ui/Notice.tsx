import type { ReactNode } from 'react';

const TONES = {
  neutral: 'border-line bg-raised',
  warn: 'border-warn/30 bg-warn/5',
  danger: 'border-danger/30 bg-danger/5',
};

interface NoticeProps {
  tone: keyof typeof TONES;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

export function Notice({ tone, title, children, action }: NoticeProps) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : undefined}
      className={`rounded-xl border p-3 ${TONES[tone]}`}
    >
      <p className="font-medium">{title}</p>
      {children && <p className="mt-0.5 break-words text-muted">{children}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
