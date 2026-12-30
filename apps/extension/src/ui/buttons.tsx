import type { ComponentProps, ReactNode } from 'react';

interface IconButtonProps extends Omit<ComponentProps<'button'>, 'aria-label' | 'title'> {
  label: string;
  children: ReactNode;
}

export function IconButton({ label, className = '', ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`grid size-8 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-40 ${className}`}
      {...props}
    />
  );
}

const TONES = {
  neutral: 'border-line text-ink hover:bg-raised',
  danger: 'border-danger/40 text-danger hover:bg-danger/10',
};

interface TextButtonProps extends ComponentProps<'button'> {
  tone?: keyof typeof TONES;
}

export function TextButton({ tone = 'neutral', className = '', ...props }: TextButtonProps) {
  return (
    <button
      type="button"
      className={`rounded-lg border px-3 py-1.5 font-medium transition-colors ${TONES[tone]} ${className}`}
      {...props}
    />
  );
}
