import { cn } from '@/utils/cn';

type StatusPillTone = 'default' | 'info' | 'success' | 'warning' | 'danger';

const toneClassMap: Record<StatusPillTone, string> = {
  default: 'border-border bg-slate-50 text-text-body',
  info: 'border-primary/30 bg-primary-soft text-primary',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  warning: 'border-amber-200 bg-amber-50 text-amber-700',
  danger: 'border-rose-200 bg-rose-50 text-rose-700',
};

type StatusPillProps = {
  label: string;
  tone?: StatusPillTone;
  className?: string;
};

export function StatusPill({ label, tone = 'default', className }: StatusPillProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
        toneClassMap[tone],
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}
