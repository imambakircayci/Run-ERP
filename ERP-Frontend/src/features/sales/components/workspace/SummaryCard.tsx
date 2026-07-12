import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

export type SummaryCardRow = {
  label: string;
  value: string;
  highlight?: boolean;
};

type SummaryCardProps = {
  title: string;
  rows: SummaryCardRow[];
  footer?: ReactNode;
  className?: string;
};

export function SummaryCard({ title, rows, footer, className }: SummaryCardProps) {
  return (
    <div className={cn('overflow-hidden rounded-[var(--radius-lg)] border border-border bg-white shadow-sm', className)}>
      <div className="flex items-center justify-between border-b border-border bg-slate-50/70 px-4 py-2.5">
        <span className="font-mono text-[10px] font-bold uppercase tracking-[0.09em] text-text-muted">{title}</span>
      </div>
      <div className="space-y-0 p-4">
        {rows.map((row, i) => (
          <div
            key={row.label}
            className={cn(
              'flex items-center justify-between py-2 text-[12px]',
              i < rows.length - 1 && 'border-b border-border/80',
            )}
          >
            <span className="text-text-muted">{row.label}</span>
            <span
              className={cn(
                'font-mono tabular-nums text-text-body',
                row.highlight && 'text-sm font-bold text-text-heading',
              )}
            >
              {row.value}
            </span>
          </div>
        ))}
      </div>
      {footer ? (
        <div className="border-t border-border bg-slate-50/50 px-4 py-2.5">{footer}</div>
      ) : null}
    </div>
  );
}
