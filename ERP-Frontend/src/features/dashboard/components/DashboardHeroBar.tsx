'use client';

import { Bell, RefreshCw } from 'lucide-react';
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
  alertCount,
  userInitial,
  roleLabel,
  onRefresh,
  refreshing,
}: DashboardHeroBarProps) {
  const trimmedName = greetingName?.trim() || '';
  const firstName = trimmedName ? trimmedName.split(/\s+/)[0] : '';

  return (
    <div className="page-banner rounded-[var(--radius-xl)] px-5 py-5 text-white sm:px-7 sm:py-6">
      <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4 min-w-0">
          <div
            aria-hidden
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-white/15 font-mono text-base font-semibold uppercase tracking-wider text-white shadow-inner backdrop-blur"
          >
            {userInitial}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/65">
              Hoş geldiniz{roleLabel ? ` · ${roleLabel}` : ''}
            </p>
            <h1 className="mt-1 font-display text-[1.6rem] font-semibold leading-tight tracking-tight text-white sm:text-[1.75rem]">
              {firstName ? `Merhaba, ${firstName}` : 'Merhaba'}
            </h1>
            <p className="mt-1.5 text-sm text-white/75">{dateLabel}</p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 self-stretch sm:self-auto">
          <div
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/18 bg-white/10 px-3 text-sm font-medium text-white/90 backdrop-blur"
            title={alertCount > 0 ? `${alertCount} açık uyarı` : 'Uyarı yok'}
          >
            <Bell className="h-4 w-4" aria-hidden />
            <span className="font-mono tabular-nums">{alertCount}</span>
            <span className="hidden text-xs text-white/65 sm:inline">uyarı</span>
          </div>
          {onRefresh ? (
            <button
              type="button"
              onClick={() => onRefresh()}
              disabled={refreshing}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 text-sm font-medium text-white backdrop-blur transition hover:bg-white/18 disabled:opacity-60"
              aria-label="Verileri yenile"
              title="Verileri yenile"
            >
              <RefreshCw className={cn('h-[18px] w-[18px]', refreshing && 'animate-spin')} aria-hidden />
              <span className="hidden sm:inline">Yenile</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
