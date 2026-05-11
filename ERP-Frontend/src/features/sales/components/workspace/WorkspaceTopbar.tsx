import type { ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@/utils/cn';

type WorkspaceTopbarProps = {
  title: string;
  subtitle?: string;
  backHref?: string;
  backLabel?: string;
  badges?: ReactNode;
  actions?: ReactNode;
  className?: string;
};

export function WorkspaceTopbar({
  title,
  subtitle,
  backHref,
  backLabel = 'Listeye dön',
  badges,
  actions,
  className,
}: WorkspaceTopbarProps) {
  return (
    <div className={cn('sticky top-0 z-20 rounded-[var(--radius-lg)] border border-border bg-white/95 p-4 shadow-sm backdrop-blur-sm', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {backHref ? (
            <Link href={backHref} className="text-xs font-semibold text-primary hover:underline">
              ← {backLabel}
            </Link>
          ) : null}
          <p className="font-display text-lg font-semibold tracking-tight text-text-heading">{title}</p>
          {subtitle ? <p className="text-xs text-text-muted">{subtitle}</p> : null}
          {badges ? <div className="flex flex-wrap items-center gap-2 pt-1">{badges}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}
