import { cn } from '@/utils/cn';

export type SummaryCardRow = {
  label: string;
  value: string;
  highlight?: boolean;
};

type SummaryCardProps = {
  title: string;
  rows: SummaryCardRow[];
  className?: string;
};

export function SummaryCard({ title, rows, className }: SummaryCardProps) {
  return (
    <div className={cn('overflow-hidden rounded-[var(--radius-lg)] border border-border bg-white shadow-sm', className)}>
      <div className="flex items-center justify-between border-b border-border bg-slate-50/70 px-4 py-2.5">
        <span className="text-[10px] font-bold uppercase tracking-[0.09em] text-text-muted">{title}</span>
      </div>
      <div className="space-y-0 p-4">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between border-b border-border/80 py-2 text-[12px]">
            <span className="text-text-muted">{row.label}</span>
            <span className={cn('font-mono tabular-nums text-text-body', row.highlight && 'font-semibold text-text-heading')}>
              {row.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
