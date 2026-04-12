'use client';

import type { AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { cn } from '@/utils/cn';

type Props = {
  branches: AccountingBranch[];
  loading?: boolean;
  allBranches: boolean;
  selectedBranchIds: string[];
  onAllBranchesChange: (v: boolean) => void;
  onToggleBranch: (id: string) => void;
  disabled?: boolean;
  className?: string;
};

export function BranchScopeFields({
  branches,
  loading,
  allBranches,
  selectedBranchIds,
  onAllBranchesChange,
  onToggleBranch,
  disabled,
  className,
}: Props) {
  const sel = new Set(selectedBranchIds);

  return (
    <div className={cn('space-y-3 rounded-2xl border border-slate-200/90 bg-slate-50/50 p-4', className)}>
      <div>
        <h3 className="text-sm font-semibold text-text-heading">Şube kapsamı</h3>
        <p className="mt-0.5 text-xs text-text-body">
          Cari veya malzemenin hangi şubelerde geçerli olacağını seçin. &quot;Tüm şubeler&quot; yeni eklenen
          şubeleri de otomatik kapsar.
        </p>
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-sm text-text-body">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300"
          checked={allBranches}
          disabled={disabled || loading}
          onChange={(e) => onAllBranchesChange(e.target.checked)}
        />
        Tüm şubeler
      </label>
      {!allBranches && (
        <div className="space-y-2">
          {loading ? (
            <p className="text-xs text-text-body">Şubeler yükleniyor…</p>
          ) : branches.length === 0 ? (
            <p className="text-xs text-amber-700">Şube tanımı bulunamadı. Önce muhasebe → Şube yönetiminden ekleyin.</p>
          ) : (
            <ul className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2">
              {branches.map((b) => (
                <li key={b.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300"
                      checked={sel.has(b.id)}
                      disabled={disabled}
                      onChange={() => onToggleBranch(b.id)}
                    />
                    <span className="font-medium text-text-heading">{b.name}</span>
                    <span className="text-xs text-text-body">({b.code})</span>
                    {b.is_default ? (
                      <span className="ml-auto rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-semibold text-primary">
                        Merkez
                      </span>
                    ) : null}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
