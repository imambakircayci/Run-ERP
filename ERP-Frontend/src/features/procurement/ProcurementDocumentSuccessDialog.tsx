'use client';

import { CheckCircle2, FileText, X } from 'lucide-react';
import { cn } from '@/utils/cn';

export type ProcurementDocExtraLine = { label: string; value: string };

type ProcurementDocumentSuccessDialogProps = {
  open: boolean;
  onClose: () => void;
  /** Örn. «Belge oluşturuldu» / «Güncellendi» */
  title: string;
  /** Belge türü veya kısa üst açıklama */
  badge?: string;
  /** Ana açıklama (alt metin) */
  message: string;
  /** Birincil belge numarası (MAK, SAS, SAT, SAF) */
  documentNo: string;
  documentNoLabel?: string;
  /** İkincil belge (ör. mal kabul: SAF) */
  extraLines?: ProcurementDocExtraLine[];
};

/**
 * Satınalma süreçleri: belge kesinleşince / onaya giderken belge no + açıklama (popup).
 */
export function ProcurementDocumentSuccessDialog({
  open,
  onClose,
  title,
  badge,
  message,
  documentNo,
  documentNoLabel = 'Belge numarası',
  extraLines,
}: ProcurementDocumentSuccessDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={() => onClose()}
    >
      <div
        className="relative w-full max-w-md overflow-hidden rounded-2xl border border-[var(--pr-line)] bg-[var(--pr-white)] shadow-[0_20px_50px_-20px_rgba(15,23,42,0.35)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pr-doc-success-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="absolute right-3 top-3 rounded-lg p-1.5 text-[var(--pr-ink-3)] transition-colors hover:bg-[var(--pr-paper)] hover:text-[var(--pr-ink)]"
          onClick={onClose}
          aria-label="Kapat"
        >
          <X className="h-4 w-4" />
        </button>
        <div className="border-b border-[var(--pr-line)]/80 bg-gradient-to-b from-emerald-50/90 to-white px-5 py-4">
          <div className="flex items-start gap-3 pr-8">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600">
              <CheckCircle2 className="h-5 w-5" strokeWidth={2.2} />
            </span>
            <div className="min-w-0">
              {badge ? (
                <p className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-700/90">{badge}</p>
              ) : null}
              <h2 id="pr-doc-success-title" className="text-lg font-semibold leading-snug text-[var(--pr-ink)]">
                {title}
              </h2>
            </div>
          </div>
        </div>
        <div className="space-y-4 px-5 py-4">
          <div className="rounded-xl border border-dashed border-[var(--pr-line)] bg-[var(--pr-paper)]/80 px-3 py-2.5">
            <p className="text-[9px] font-extrabold uppercase tracking-wider text-[var(--pr-ink-3)]">{documentNoLabel}</p>
            <p className="pr-mono mt-1 break-all text-lg font-semibold tracking-tight text-[var(--pr-blue)]">{documentNo}</p>
            {extraLines && extraLines.length > 0 ? (
              <div className="mt-3 space-y-2 border-t border-[var(--pr-line)]/80 pt-2">
                {extraLines.map((row) => (
                  <div key={row.label} className="flex items-start justify-between gap-2 text-sm">
                    <span className="shrink-0 text-[10px] font-extrabold uppercase tracking-wider text-[var(--pr-ink-3)]">
                      {row.label}
                    </span>
                    <span className="pr-mono max-w-[65%] break-all text-right font-medium text-[var(--pr-ink-2)]">
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
          <p className="text-sm leading-relaxed text-[var(--pr-ink-2)]">
            <FileText className="mr-1.5 -mt-0.5 inline h-3.5 w-3.5 text-[var(--pr-ink-3)]" strokeWidth={2} aria-hidden />
            {message}
          </p>
          <div className="flex justify-end pt-1">
            <button
              type="button"
              className={cn(
                'pr-btn pr-btn-primary px-5',
                'shadow-md shadow-[var(--pr-blue)]/20',
              )}
              onClick={onClose}
            >
              Tamam
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
