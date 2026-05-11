import type { HTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

type BadgeTone = 'default' | 'success' | 'warning' | 'danger' | 'info' | 'accent';

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

const toneStyles: Record<BadgeTone, string> = {
  default: 'bg-slate-100 text-slate-700 ring-slate-200',
  success: 'bg-[var(--success-light)] text-emerald-800 ring-emerald-200',
  warning: 'bg-[var(--warning-light)] text-amber-800 ring-amber-200',
  danger: 'bg-[var(--danger-light)] text-red-800 ring-red-200',
  info: 'bg-[var(--info-light)] text-blue-800 ring-blue-200',
  accent: 'bg-primary-soft text-primary ring-indigo-200',
};

export default function Badge({ tone = 'default', className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none ring-1 ring-inset',
        toneStyles[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
