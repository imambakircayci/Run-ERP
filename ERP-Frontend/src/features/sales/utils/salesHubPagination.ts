import { useMemo } from 'react';

import { SALES_HUB_PAGE_SIZE } from '@/features/sales/components/hub/salesHubListStyles';

export function buildSalesHubPageButtons(activePage: number, totalPages: number, windowSize = 3): number[] {
  let start = Math.max(1, activePage - 1);
  const end = Math.min(totalPages, start + windowSize - 1);
  if (end - start + 1 < windowSize) start = Math.max(1, end - windowSize + 1);
  const out: number[] = [];
  for (let i = start; i <= end; i += 1) out.push(i);
  return out;
}

export function paginateRows<T>(rows: T[], page: number, pageSize = SALES_HUB_PAGE_SIZE): T[] {
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const activePage = Math.min(Math.max(1, page), totalPages);
  const start = (activePage - 1) * pageSize;
  return rows.slice(start, start + pageSize);
}

export function useSalesHubPagination<T>(rows: T[], page: number, pageSize = SALES_HUB_PAGE_SIZE) {
  return useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    const activePage = Math.min(Math.max(1, page), totalPages);
    const pageButtons = buildSalesHubPageButtons(activePage, totalPages);
    const pagedRows = paginateRows(rows, activePage, pageSize);
    return { totalPages, activePage, pageButtons, pagedRows };
  }, [rows, page, pageSize]);
}
