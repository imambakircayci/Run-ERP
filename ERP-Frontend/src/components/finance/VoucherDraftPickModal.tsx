'use client';

import { FolderOpen, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { listVoucherEntries, type VoucherEntryResponse, type VoucherType } from '@/features/finance/services/voucherEntryApi';
import { cn } from '@/utils/cn';

type VoucherDraftPickModalProps = {
  open: boolean;
  onClose: () => void;
  onPick: (entryId: string) => void;
  voucherTypeTitle: (v: VoucherType) => string;
  formatTrAmount: (amount: string, currency: string) => string;
  formatDateTr: (v: string | null | undefined) => string;
};

export default function VoucherDraftPickModal({
  open,
  onClose,
  onPick,
  voucherTypeTitle,
  formatTrAmount,
  formatDateTr,
}: VoucherDraftPickModalProps) {
  const [rows, setRows] = useState<VoucherEntryResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setLoading(true);
      setLoadErr('');
      void listVoucherEntries({ status: 'DRAFT', limit: 100 })
        .then((r) => {
          if (!cancelled) setRows(r);
        })
        .catch(() => {
          if (!cancelled) setLoadErr('Taslak listesi yüklenemedi.');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <Card
        noPadding
        className="flex max-h-[min(88vh,640px)] w-full max-w-2xl flex-col overflow-hidden rounded-[1.25rem] border border-border/80 bg-white p-0 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="draft-pick-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <FolderOpen className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <h2 id="draft-pick-title" className="text-lg font-semibold text-text-heading">
                Taslak çağır
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                Kayıtlı taslaklardan birini seçin; form dolar. Ardından &quot;Belge oluştur&quot; ile kesinleştirin.
              </p>
            </div>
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

        <div className="min-h-[200px] overflow-y-auto px-5 py-3">
          {loading ? (
            <p className="py-10 text-center text-sm text-text-muted">Yükleniyor…</p>
          ) : loadErr ? (
            <p className="py-10 text-center text-sm text-error">{loadErr}</p>
          ) : rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-text-muted">
              Henüz taslak fiş yok. Önce &quot;Taslağa kaydet&quot; ile kaydedin.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200/90">
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className={cn(
                      'flex w-full flex-col gap-1 px-4 py-3 text-left transition hover:bg-amber-50/60 sm:flex-row sm:items-center sm:justify-between',
                    )}
                    onClick={() => {
                      onPick(r.id);
                      onClose();
                    }}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-text-heading">
                        {voucherTypeTitle(r.voucher_type as VoucherType)}
                      </p>
                      <p className="text-[11px] text-text-muted">
                        {formatDateTr(r.document_date)} · {r.series_code} · {r.fiscal_year}
                        {r.document_number_10 ? ` · #${r.document_number_10}` : ''}
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-medium tabular-nums text-text-heading">
                      {formatTrAmount(String(r.amount_local), r.currency_code)}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex justify-end border-t border-slate-100 px-5 py-3">
          <Button type="button" variant="ghost" className="!text-sm" onClick={onClose}>
            Kapat
          </Button>
        </div>
      </Card>
    </div>
  );
}
