'use client';

import { Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { cn } from '@/utils/cn';
import type { AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import type { PartnerResponse } from '@/types';

export type PartnerPickSortKey = 'code_asc' | 'code_desc' | 'title_asc' | 'title_desc' | 'tax_asc';

export type PartnerPickModalProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  partners: PartnerResponse[];
  branches: AccountingBranch[];
  /** Fişte seçili şube (şube filtresi için). */
  currentBranchId: string;
  onSelect: (partner: PartnerResponse) => void;
  fieldClass: string;
  disabled?: boolean;
  /** Fiş formunda yazılı arama metni — açılışta hızlı arama ve arama adı alanına aktarılır. */
  initialSearchSeed?: string;
};

function partnerDisplayTitle(row: PartnerResponse): string {
  if (row.partner_type === 'PERSON') {
    const n = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();
    return (
      row.search_name?.trim() ||
      n ||
      row.legal_name?.trim() ||
      row.code
    ).trim();
  }
  return (row.search_name?.trim() || row.legal_name?.trim() || row.code).trim();
}

/** Tablo / süzme: ticari ünvan (legal_name). */
function partnerUnvanCell(row: PartnerResponse): string {
  return row.legal_name?.trim() || '—';
}

/** Tablo / süzme: arama adı (search_name). */
function partnerAramaAdiCell(row: PartnerResponse): string {
  return row.search_name?.trim() || '—';
}

function partnerUnvanSortKey(row: PartnerResponse): string {
  const leg = row.legal_name?.trim();
  if (leg) return leg;
  return partnerDisplayTitle(row);
}

function normalizeTr(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Ana satır → popup: tam metin hızlı aramada; arama adı yalnızca search_name filtresi için dolar.
 * Ünvan (legal) ana satırdan otomatik doldurulmaz — yanlış alan eşlemesini önler.
 */
function seedFieldsFromMainScreenQuery(seed: string): { freeText: string; unvan: string; aramaAdi: string } {
  const t = seed.trim();
  if (!t) return { freeText: '', unvan: '', aramaAdi: '' };
  const parts = t.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return { freeText: t, unvan: '', aramaAdi: parts.slice(1).join(' ') };
  }
  return { freeText: t, unvan: '', aramaAdi: t };
}

/** Seçili şubede geçerli say: tüm şubeler bayrağı, boş tanım veya şube listesinde fiş şubesi. */
function partnerVisibleForBranch(row: PartnerResponse, branchId: string): boolean {
  if (!branchId.trim()) return true;
  if (row.all_branches) return true;
  const ids = row.branch_ids;
  if (!ids?.length) return true;
  return ids.includes(branchId);
}

function tagsText(row: PartnerResponse): string {
  return (row.tags ?? []).join(', ');
}

export default function PartnerPickModal({
  open,
  onClose,
  title,
  partners,
  branches,
  currentBranchId,
  onSelect,
  fieldClass,
  disabled,
  initialSearchSeed = '',
}: PartnerPickModalProps) {
  const [freeText, setFreeText] = useState('');
  const [vkn, setVkn] = useState('');
  const [unvan, setUnvan] = useState('');
  const [aramaAdi, setAramaAdi] = useState('');
  const [etiket, setEtiket] = useState('');
  const [branchScope, setBranchScope] = useState<'any' | 'current'>('any');
  const [sortKey, setSortKey] = useState<PartnerPickSortKey>('code_asc');

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const { freeText: ft, unvan: uv, aramaAdi: aa } = seedFieldsFromMainScreenQuery(initialSearchSeed);
      setFreeText(ft);
      setUnvan(uv);
      setAramaAdi(aa);
      setVkn('');
      setEtiket('');
      setBranchScope('any');
      setSortKey('code_asc');
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, initialSearchSeed]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filteredSorted = useMemo(() => {
    const q = normalizeTr(freeText);
    const qVkn = vkn.replace(/\D/g, '');
    const qUnvan = normalizeTr(unvan);
    const qArama = normalizeTr(aramaAdi);
    const qTag = normalizeTr(etiket);
    /** Aynı metin hem hızlı aramada hem dar alanda yazılıysa çift AND uygulanmaz. */
    const unvanSameAsFree = q.length > 0 && qUnvan.length > 0 && q === qUnvan;
    const aramaSameAsFree = q.length > 0 && qArama.length > 0 && q === qArama;

    const rows = partners.filter((row) => {
      if (branchScope === 'current' && !partnerVisibleForBranch(row, currentBranchId)) return false;

      if (qVkn) {
        const tid = (row.tax_id ?? '').replace(/\D/g, '');
        if (!tid.includes(qVkn)) return false;
      }
      if (qUnvan && !unvanSameAsFree) {
        const legal = normalizeTr(row.legal_name ?? '');
        if (!legal.includes(qUnvan)) return false;
      }
      if (qArama && !aramaSameAsFree) {
        const sn = normalizeTr(row.search_name ?? '');
        if (!sn.includes(qArama)) return false;
      }
      if (qTag) {
        const tagStr = normalizeTr(tagsText(row));
        const hit = (row.tags ?? []).some((t) => normalizeTr(t).includes(qTag));
        if (!hit && !tagStr.includes(qTag)) return false;
      }
      if (q) {
        const code = row.code.toLowerCase();
        const sn = normalizeTr(row.search_name ?? '');
        const legal = normalizeTr(row.legal_name ?? '');
        const person = normalizeTr([row.first_name, row.last_name].filter(Boolean).join(' '));
        const tid = (row.tax_id ?? '').replace(/\D/g, '');
        const qDigits = freeText.replace(/\D/g, '');
        const matchesText =
          code.includes(q) || sn.includes(q) || legal.includes(q) || person.includes(q);
        const matchesTax = qDigits.length >= 3 && tid.includes(qDigits);
        if (!matchesText && !matchesTax) return false;
      }
      return true;
    });

    const sorted = [...rows].sort((a, b) => {
      switch (sortKey) {
        case 'code_desc':
          return b.code.localeCompare(a.code, 'tr');
        case 'title_asc':
          return partnerUnvanSortKey(a).localeCompare(partnerUnvanSortKey(b), 'tr');
        case 'title_desc':
          return partnerUnvanSortKey(b).localeCompare(partnerUnvanSortKey(a), 'tr');
        case 'tax_asc': {
          const ta = (a.tax_id ?? '').replace(/\D/g, '');
          const tb = (b.tax_id ?? '').replace(/\D/g, '');
          return ta.localeCompare(tb, 'tr') || a.code.localeCompare(b.code, 'tr');
        }
        case 'code_asc':
        default:
          return a.code.localeCompare(b.code, 'tr');
      }
    });

    return sorted;
  }, [partners, branchScope, currentBranchId, freeText, vkn, unvan, aramaAdi, etiket, sortKey]);

  if (!open) return null;

  const branchLabel =
    branches.find((b) => b.id === currentBranchId)?.name ??
    branches.find((b) => b.id === currentBranchId)?.code ??
    'Bu fiş şubesi';

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <Card
        noPadding
        className="flex max-h-[min(90vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-[1.25rem] border border-border/80 bg-white p-0 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="partner-pick-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id="partner-pick-title" className="text-lg font-semibold text-text-heading">
              {title}
            </h2>
            <p className="mt-1 text-xs text-text-muted">
              Kod, ticari ünvan, arama adı, VKN, etiket ve şube ile süzün; satıra tıklayarak seçin.
            </p>
          </div>
          <button
            type="button"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-text-heading"
            aria-label="Kapat"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-text-muted">Hızlı arama</span>
              <div className="relative">
                <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  className={cn('w-full py-2 pl-2 pr-8 text-sm', fieldClass)}
                  value={freeText}
                  disabled={disabled}
                  placeholder="Kod, arama adı, ünvan, VKN…"
                  onChange={(e) => setFreeText(e.target.value)}
                />
              </div>
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-text-muted">VKN / TCKN</span>
              <input
                className={cn('w-full py-2 text-sm tabular-nums', fieldClass)}
                value={vkn}
                disabled={disabled}
                placeholder="Örn. 1234567890"
                onChange={(e) => setVkn(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-text-muted">Ünvan</span>
              <input
                className={cn('w-full py-2 text-sm', fieldClass)}
                value={unvan}
                disabled={disabled}
                placeholder="Ticari ünvan (legal_name)"
                onChange={(e) => setUnvan(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-text-muted">Arama adı</span>
              <input
                className={cn('w-full py-2 text-sm', fieldClass)}
                value={aramaAdi}
                disabled={disabled}
                placeholder="Arama adı (search_name)"
                onChange={(e) => setAramaAdi(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-text-muted">Etiket</span>
              <input
                className={cn('w-full py-2 text-sm', fieldClass)}
                value={etiket}
                disabled={disabled}
                placeholder="Etiket içinde ara"
                onChange={(e) => setEtiket(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-xs sm:col-span-2 xl:col-span-2">
              <span className="font-medium text-text-muted">Şube</span>
              <select
                className={cn('w-full py-2 text-sm', fieldClass)}
                value={branchScope}
                disabled={disabled}
                onChange={(e) => setBranchScope(e.target.value as 'any' | 'current')}
              >
                <option value="any">Tüm şubeler (kayıt tanımına bakmadan)</option>
                <option value="current">{branchLabel} — bu fiş şubesine uygun cariler</option>
              </select>
            </label>
            <label className="space-y-1 text-xs sm:col-span-2 lg:col-span-3 xl:col-span-4">
              <span className="font-medium text-text-muted">Sıralama</span>
              <select
                className={cn('w-full py-2 text-sm', fieldClass)}
                value={sortKey}
                disabled={disabled}
                onChange={(e) => setSortKey(e.target.value as PartnerPickSortKey)}
              >
                <option value="code_asc">Kod (A → Z)</option>
                <option value="code_desc">Kod (Z → A)</option>
                <option value="title_asc">Ticari ünvan (A → Z)</option>
                <option value="title_desc">Ticari ünvan (Z → A)</option>
                <option value="tax_asc">VKN (sayısal / metin)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
            <span>
              <strong className="text-text-heading">{filteredSorted.length}</strong> kayıt
            </span>
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => {
                setFreeText('');
                setVkn('');
                setUnvan('');
                setAramaAdi('');
                setEtiket('');
                setBranchScope('any');
                setSortKey('code_asc');
              }}
            >
              Filtreleri temizle
            </button>
          </div>

          <div className="max-h-[min(52vh,380px)] overflow-auto rounded-xl border border-slate-200/90">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="sticky top-0 z-[1] border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-wide text-text-muted backdrop-blur">
                <tr>
                  <th className="px-3 py-2">Kod</th>
                  <th className="px-3 py-2">Ünvan</th>
                  <th className="px-3 py-2">Arama adı</th>
                  <th className="px-3 py-2">VKN</th>
                  <th className="px-3 py-2">Etiket</th>
                  <th className="px-3 py-2">Şube</th>
                </tr>
              </thead>
              <tbody>
                {filteredSorted.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-10 text-center text-xs text-text-muted">
                      Kriterlere uygun kayıt yok.
                    </td>
                  </tr>
                ) : (
                  filteredSorted.map((row) => {
                    const tagLine = tagsText(row);
                    const branchHint = row.all_branches
                      ? 'Tüm şubeler'
                      : row.branch_ids?.length
                        ? row.branch_ids
                            .map((id) => branches.find((b) => b.id === id)?.code ?? id.slice(0, 8))
                            .join(', ')
                        : '—';
                    return (
                      <tr
                        key={row.id}
                        className={cn(
                          'cursor-pointer border-b border-slate-100 bg-white transition hover:bg-primary/5',
                          disabled && 'cursor-not-allowed opacity-50 hover:bg-white',
                        )}
                        onClick={() => {
                          if (disabled) return;
                          onSelect(row);
                          onClose();
                        }}
                      >
                        <td className="px-3 py-2 font-mono text-xs font-medium text-text-heading">
                          {row.code}
                        </td>
                        <td className="max-w-[180px] px-3 py-2 text-xs text-text-heading">
                          <span className="line-clamp-2" title={partnerUnvanCell(row)}>
                            {partnerUnvanCell(row)}
                          </span>
                        </td>
                        <td className="max-w-[180px] px-3 py-2 text-xs text-text-heading">
                          <span className="line-clamp-2" title={partnerAramaAdiCell(row)}>
                            {partnerAramaAdiCell(row)}
                          </span>
                        </td>
                        <td className="px-3 py-2 tabular-nums text-xs text-text-muted">
                          {row.tax_id ?? '—'}
                        </td>
                        <td className="max-w-[160px] px-3 py-2 text-xs text-text-muted">
                          <span className="line-clamp-2" title={tagLine}>
                            {tagLine || '—'}
                          </span>
                        </td>
                        <td className="max-w-[140px] px-3 py-2 text-xs text-text-muted">
                          <span className="line-clamp-2" title={branchHint}>
                            {branchHint}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <Button type="button" variant="ghost" className="!text-sm" onClick={onClose}>
            Kapat
          </Button>
        </div>
      </Card>
    </div>
  );
}
