import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

type PaginationProps = {
  page: number;
  totalPages: number;
  pageButtons: number[];
  onPrev: () => void;
  onNext: () => void;
  onSelect: (p: number) => void;
};

type SalesHubListFooterProps = {
  summary: ReactNode;
  trailing?: ReactNode;
  pagination?: PaginationProps;
};

export function SalesHubListFooter({ summary, trailing, pagination }: SalesHubListFooterProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--bg)] px-4 py-2.5">
      <div className="text-[12px] text-[var(--text-muted)]">{summary}</div>
      {pagination ? (
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            disabled={pagination.page <= 1}
            className="grid h-[30px] w-[30px] place-items-center rounded-lg border-[1.5px] border-[var(--border)] bg-white text-sm font-semibold text-[var(--text-body)] disabled:opacity-40 hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
            onClick={pagination.onPrev}
            aria-label="Önceki sayfa"
          >
            ‹
          </button>
          {pagination.pageButtons.map((p) => (
            <button
              key={p}
              type="button"
              className={cn(
                'grid h-[30px] min-w-[30px] place-items-center rounded-lg border-[1.5px] px-1.5 text-sm font-semibold',
                p === pagination.page
                  ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                  : 'border-[var(--border)] bg-white text-[var(--text-body)] hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]',
              )}
              onClick={() => pagination.onSelect(p)}
            >
              {p}
            </button>
          ))}
          <button
            type="button"
            disabled={pagination.page >= pagination.totalPages}
            className="grid h-[30px] w-[30px] place-items-center rounded-lg border-[1.5px] border-[var(--border)] bg-white text-sm font-semibold text-[var(--text-body)] disabled:opacity-40 hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
            onClick={pagination.onNext}
            aria-label="Sonraki sayfa"
          >
            ›
          </button>
        </div>
      ) : (
        trailing ?? null
      )}
    </div>
  );
}
