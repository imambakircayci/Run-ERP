import type { ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@/utils/cn';

type WorkspaceTopbarProps = {
  title: string;
  subtitle?: string;
  backHref?: string;
  backLabel?: string;
  badges?: ReactNode;
  /** Sağ üst: Yenile, e-Fatura vb. — öncelikli */
  utilityActions?: ReactNode;
  /** @deprecated `utilityActions` kullanın */
  actions?: ReactNode;
  /** Alt satır: Teklif → Sipariş → … akış şeridi */
  flowLinks?: ReactNode;
  className?: string;
};

export function WorkspaceTopbar({
  title,
  subtitle,
  backHref,
  backLabel = 'Listeye dön',
  badges,
  utilityActions,
  actions,
  flowLinks,
  className,
}: WorkspaceTopbarProps) {
  const rightSlot = utilityActions ?? actions;

  return (
    <div className={cn('sticky top-0 z-20 rounded-[var(--radius-lg)] border border-border bg-white/95 p-4 shadow-sm backdrop-blur-sm', className)}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            {backHref ? (
              <Link href={backHref} className="text-xs font-semibold text-primary hover:underline">
                ← {backLabel}
              </Link>
            ) : null}
            <p className="font-display text-lg font-semibold tracking-tight text-text-heading">{title}</p>
            {subtitle ? <p className="text-xs text-text-muted">{subtitle}</p> : null}
            {badges ? <div className="flex flex-wrap items-center gap-2 pt-1">{badges}</div> : null}
          </div>
          {rightSlot ? <div className="flex flex-wrap items-center justify-end gap-2">{rightSlot}</div> : null}
        </div>
        {flowLinks ? (
          <div className="border-t border-border/70 pt-3">
            <div className="min-w-0">{flowLinks}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
