'use client';

import { useMemo } from 'react';

import type { AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import type { PartnerResponse } from '@/types';
import { cn } from '@/utils/cn';

const QUICK_PICK_CAP = 60;

export function normQuickQuery(s: string): string {
  return s.trim().toLocaleLowerCase('tr-TR');
}

/** Arama satırında koddan sonra gösterilen ünvan / VKN özeti. */
export function cariPartnerQuerySuffix(p: PartnerResponse): string {
  const name = partnerDisplayName(p);
  const tax = p.tax_id?.trim() ? `VKN ${p.tax_id}` : '';
  if (name !== p.code) return `${name}${tax ? ` · ${tax}` : ''}`.trim();
  return tax || name;
}

/** URL ile senkron tam arama satırı (kod + ünvan). */
export function cariPartnerInputLine(p: PartnerResponse): string {
  return `${p.code} ${cariPartnerQuerySuffix(p)}`.trim();
}

export function partnerQuickFilterRows(
  partners: PartnerResponse[],
  query: string,
  max: number = QUICK_PICK_CAP,
): PartnerResponse[] {
  const q = normQuickQuery(query);
  if (!q) return partners.slice(0, max);
  const filtered = partners.filter((p) => {
    const hay = `${p.code} ${partnerDisplayName(p)} ${p.search_name ?? ''} ${p.legal_name ?? ''} ${p.first_name ?? ''} ${p.last_name ?? ''} ${p.tax_id ?? ''} ${p.tax_office ?? ''}`
      .toLocaleLowerCase('tr-TR');
    return hay.includes(q);
  });
  return filtered.slice(0, max);
}

type PartnerQuickPickTableProps = {
  rows: PartnerResponse[];
  branches: AccountingBranch[];
  activeId: string | null | undefined;
  emptyMessage: string;
  showCapHint: boolean;
  onPick: (p: PartnerResponse) => void;
};

function branchHint(p: PartnerResponse, branchById: Map<string, AccountingBranch>): string {
  if (p.all_branches) return 'Tüm şubeler';
  const ids = p.branch_ids ?? [];
  if (ids.length === 0) return '—';
  return ids
    .map((id) => {
      const b = branchById.get(id);
      return b ? `${b.code}` : id.slice(0, 8);
    })
    .join(', ');
}

export function PartnerQuickPickTable({
  rows,
  branches,
  activeId,
  emptyMessage,
  showCapHint,
  onPick,
}: PartnerQuickPickTableProps) {
  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  if (rows.length === 0) {
    return <p className="px-3 py-4 text-center text-sm text-[#888780]">{emptyMessage}</p>;
  }

  return (
    <div>
      <table className="w-full text-left text-[13px]">
        <thead className="sticky top-0 border-b border-slate-200 bg-slate-100/90 text-[11px] font-semibold uppercase tracking-wide text-[#5f5e5a]">
          <tr>
            <th className="px-3 py-2">Kod</th>
            <th className="px-3 py-2">Ünvan</th>
            <th className="px-3 py-2">VKN</th>
            <th className="px-3 py-2">Şube</th>
            <th className="px-3 py-2 text-right"> </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr
              key={p.id}
              className={cn(
                'border-b border-slate-100/90 transition-colors',
                activeId === p.id ? 'bg-primary/10' : 'hover:bg-white',
              )}
            >
              <td className="px-3 py-2 font-mono font-semibold text-[#1a1a18]">{p.code}</td>
              <td className="max-w-[220px] truncate px-3 py-2 text-[#1a1a18]" title={partnerDisplayName(p)}>
                {partnerDisplayName(p)}
              </td>
              <td className="px-3 py-2 tabular-nums text-[#5f5e5a]">{p.tax_id ?? '—'}</td>
              <td className="max-w-[120px] truncate px-3 py-2 text-[11px] text-[#888780]" title={branchHint(p, branchById)}>
                {branchHint(p, branchById)}
              </td>
              <td className="px-3 py-2 text-right">
                <button
                  type="button"
                  className="rounded-lg border border-[#185FA5]/30 bg-[#185FA5]/10 px-2 py-1 text-[11px] font-semibold text-[#185FA5] hover:bg-[#185FA5]/15"
                  onClick={() => onPick(p)}
                >
                  Seç
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {showCapHint ? (
        <p className="border-t border-slate-200 px-3 py-2 text-[11px] text-amber-800">
          En fazla {QUICK_PICK_CAP} sonuç gösteriliyor; aramayı daraltın.
        </p>
      ) : null}
    </div>
  );
}
