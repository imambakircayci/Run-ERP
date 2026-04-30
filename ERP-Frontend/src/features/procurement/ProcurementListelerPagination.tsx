'use client';

import { useMemo } from 'react';
import { cn } from '@/utils/cn';
import { PROCUREMENT_BELGE_LISTE_PAGE_SIZE } from '@/features/procurement/procurementListelerConstants';

type Props = {
  /** 0-based */
  page: number;
  total: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
};

export function ProcurementListelerPagination({
  page,
  total,
  pageSize = PROCUREMENT_BELGE_LISTE_PAGE_SIZE,
  onPageChange,
}: Props) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= 0) return null;

  const start = page * pageSize + 1;
  const end = Math.min((page + 1) * pageSize, total);

  /* Tek sayfa: sadece aralık metni; çok sayfa: butonlar */
  if (totalPages <= 1) {
    return (
      <div className="pr-pagination pr-listeler-pg--foot">
        <span className="pr-pg-info" aria-live="polite">
          {start}–{end} / {total} kayıt
        </span>
      </div>
    );
  }

  const windowSize = 5;
  const pageIndices = useMemo(() => {
    let from = Math.max(0, page - Math.floor(windowSize / 2));
    let to = Math.min(totalPages - 1, from + windowSize - 1);
    from = Math.max(0, to - windowSize + 1);
    const out: number[] = [];
    for (let i = from; i <= to; i++) out.push(i);
    return out;
  }, [page, totalPages]);

  return (
    <div className="pr-pagination">
      <span className="pr-pg-info">
        {start}–{end} / {total} kayıt · sayfa {page + 1}/{totalPages}
      </span>
      <div className="pr-pg-btns">
        <button
          type="button"
          className="pr-pg-btn"
          disabled={page <= 0}
          onClick={() => onPageChange(Math.max(0, page - 1))}
          aria-label="Önceki sayfa"
        >
          ‹
        </button>
        {pageIndices.map((p) => (
          <button
            key={`pg-${p}`}
            type="button"
            className={cn('pr-pg-btn', p === page && 'pr-pg-btn-active')}
            onClick={() => onPageChange(p)}
          >
            {p + 1}
          </button>
        ))}
        <button
          type="button"
          className="pr-pg-btn"
          disabled={page >= totalPages - 1}
          onClick={() => onPageChange(page + 1)}
          aria-label="Sonraki sayfa"
        >
          ›
        </button>
      </div>
    </div>
  );
}
