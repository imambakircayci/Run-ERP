import type { ReactNode } from 'react';

/** POSTED STANDARD fatura iade kapsamı (NONE | PARTIAL | FULL) — rozet veya null. */
export function invoiceReturnCoverageBadge(cov: string | undefined): ReactNode {
  const c = (cov ?? 'NONE').toUpperCase();
  if (c === 'PARTIAL') {
    return (
      <span className="rounded-md bg-yellow-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-yellow-950">
        Kısmi iade
      </span>
    );
  }
  if (c === 'FULL') {
    return (
      <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-900">
        Tam iade
      </span>
    );
  }
  return null;
}
