'use client';

import { RefreshCw } from 'lucide-react';
import { cn } from '@/utils/cn';

type DashboardHeroBarProps = {
  greetingName?: string | null;
  dateLabel: string;
  search: string;
  onSearchChange: (value: string) => void;
  alertCount: number;
  userInitial: string;
  roleLabel?: string | null;
  onRefresh?: () => void;
  refreshing?: boolean;
};

export default function DashboardHeroBar({
  greetingName,
  dateLabel,
  onRefresh,
  refreshing,
}: DashboardHeroBarProps) {
  const displayName = greetingName?.trim() || 'Kullanıcı';

  return (
    <div className="rounded-[var(--radius-lg)] border border-border bg-white px-4 py-4 shadow-sm sm:px-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold tracking-tight text-text-heading">
            Hoş geldiniz{displayName !== 'Kullanıcı' ? `, ${greetingName}` : ''}
          </h1>
          <p className="mt-1 text-sm text-text-muted">{dateLabel}</p>
        </div>

        <div className="flex items-center justify-end gap-2">
          {onRefresh ? (
            <button
              type="button"
              onClick={() => onRefresh()}
              disabled={refreshing}
              className="flex h-10 items-center justify-center gap-2 rounded-[var(--radius-md)] border border-border bg-white px-3 text-sm font-medium text-text-body shadow-sm transition hover:bg-slate-100 disabled:opacity-50"
              aria-label="Verileri yenile"
              title="Verileri yenile"
            >
              <RefreshCw className={cn('h-[18px] w-[18px]', refreshing && 'animate-spin')} aria-hidden />
              Yenile
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
