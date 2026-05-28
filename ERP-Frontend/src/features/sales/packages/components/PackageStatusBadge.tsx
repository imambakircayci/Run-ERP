import { cn } from '@/utils/cn';
import { SALES_PACKAGE_STATUS_LABEL, type SalesPackageStatus } from '../types';

const TONE: Record<SalesPackageStatus, string> = {
  draft: 'border-slate-200 bg-slate-50 text-slate-600',
  active: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  passive: 'border-rose-200 bg-rose-50 text-rose-700',
};

export function PackageStatusBadge({
  status,
  className,
}: {
  status: SalesPackageStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
        TONE[status] ?? TONE.draft,
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {SALES_PACKAGE_STATUS_LABEL[status] ?? status}
    </span>
  );
}
