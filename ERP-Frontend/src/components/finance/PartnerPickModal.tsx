'use client';

import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';

import Button from '@/components/ui/Button';
import type { AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import type { PartnerResponse } from '@/types';
import { cn } from '@/utils/cn';

import { normQuickQuery, partnerQuickFilterRows } from '@/components/finance/CariFisShell';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  partners: PartnerResponse[];
  branches: AccountingBranch[];
  currentBranchId: string;
  fieldClass: string;
  initialSearchSeed: string;
  onSelect: (row: PartnerResponse) => void;
};

function partnerVisibleForBranch(p: PartnerResponse, branchId: string): boolean {
  if (p.all_branches) return true;
  const ids = p.branch_ids ?? [];
  if (!branchId.trim()) return true;
  if (ids.length === 0) return true;
  return ids.includes(branchId);
}

export default function PartnerPickModal({
  open,
  onClose,
  title,
  partners,
  branches,
  currentBranchId,
  fieldClass,
  initialSearchSeed,
  onSelect,
}: Props) {
  const [q, setQ] = useState('');

  useEffect(() => {
    if (open) setQ(initialSearchSeed);
  }, [open, initialSearchSeed]);

  const scoped = useMemo(
    () => partners.filter((p) => partnerVisibleForBranch(p, currentBranchId)),
    [partners, currentBranchId],
  );

  const rows = useMemo(() => partnerQuickFilterRows(scoped, q, 500), [scoped, q]);

  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="flex max-h-[min(90vh,720px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[rgba(0,0,0,0.1)] bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="partner-pick-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h2 id="partner-pick-modal-title" className="text-base font-semibold text-[#1a1a18]">
            {title}
          </h2>
          <button
            type="button"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
            aria-label="Kapat"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="shrink-0 border-b border-slate-100 px-5 py-3">
          <label className="block text-sm text-[#5f5e5a]">
            Ara
            <input
              className={cn('mt-1 w-full', fieldClass)}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Kod, ünvan, VKN, arama adı…"
              autoFocus
            />
          </label>
          <p className="mt-2 text-[11px] text-[#888780]">
            Şube: {branchById.get(currentBranchId)?.code ?? '—'} — {normQuickQuery(q) ? `${rows.length} sonuç` : `${scoped.length} cari`}
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {rows.length === 0 ? (
            <p className="py-12 text-center text-sm text-[#888780]">Kriterlere uygun cari yok.</p>
          ) : (
            <table className="w-full text-left text-[13px]">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-wide text-[#5f5e5a]">
                <tr>
                  <th className="px-4 py-2.5">Kod</th>
                  <th className="px-4 py-2.5">Ünvan</th>
                  <th className="px-4 py-2.5">VKN</th>
                  <th className="px-4 py-2.5 text-right"> </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100/90 hover:bg-slate-50/80">
                    <td className="px-4 py-2 font-mono font-semibold text-[#1a1a18]">{p.code}</td>
                    <td className="max-w-[280px] truncate px-4 py-2 text-[#1a1a18]" title={partnerDisplayName(p)}>
                      {partnerDisplayName(p)}
                    </td>
                    <td className="px-4 py-2 tabular-nums text-[#5f5e5a]">{p.tax_id ?? '—'}</td>
                    <td className="px-4 py-2 text-right">
                      <Button
                        type="button"
                        variant="secondary"
                        className="!px-2 !py-1 !text-xs"
                        onClick={() => onSelect(p)}
                      >
                        Seç
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex shrink-0 justify-end border-t border-slate-100 px-5 py-4">
          <Button type="button" variant="ghost" className="!text-sm" onClick={onClose}>
            Kapat
          </Button>
        </div>
      </div>
    </div>
  );
}
