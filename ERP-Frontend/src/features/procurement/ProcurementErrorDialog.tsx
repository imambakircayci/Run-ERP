'use client';

import { AlertCircle, X } from 'lucide-react';

type ProcurementErrorDialogProps = {
  open: boolean;
  onClose: () => void;
  title?: string;
  message: string;
  closeLabel?: string;
  closeOnBackdrop?: boolean;
};

export function ProcurementErrorDialog({
  open,
  onClose,
  title = 'İşlem başarısız',
  message,
  closeLabel = 'Tamam',
  closeOnBackdrop = true,
}: ProcurementErrorDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[210] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
      role="presentation"
      onClick={() => {
        if (closeOnBackdrop) onClose();
      }}
    >
      <div
        className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-rose-200/90 bg-[var(--pr-white)] shadow-[0_24px_64px_-24px_rgba(15,23,42,0.45)] ring-1 ring-black/5"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="proc-error-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="absolute right-3 top-3 z-[1] rounded-lg p-1.5 text-[var(--pr-ink-3)] transition-colors hover:bg-[var(--pr-paper)] hover:text-[var(--pr-ink)]"
          onClick={onClose}
          aria-label="Kapat"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="border-b border-rose-200/85 bg-gradient-to-br from-rose-50 via-white to-slate-50/30 px-5 py-4">
          <div className="flex items-start gap-3.5 pr-8">
            <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500/15 to-rose-600/10 text-rose-700 shadow-sm ring-1 ring-rose-400/25">
              <AlertCircle className="h-5 w-5" strokeWidth={2.2} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-extrabold uppercase tracking-widest text-rose-800/90">Hata</p>
              <h2
                id="proc-error-title"
                className="mt-0.5 text-lg font-semibold leading-snug tracking-tight text-[var(--pr-ink)]"
              >
                {title}
              </h2>
            </div>
          </div>
        </div>

        <div className="space-y-5 px-5 py-5">
          <div className="whitespace-pre-line rounded-xl border border-rose-200/75 bg-rose-50/35 px-4 py-3.5 text-[13px] leading-relaxed text-[var(--pr-ink-2)]">
            {message}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              className="pr-btn pr-btn-sm inline-flex min-h-10 min-w-[7rem] items-center justify-center border border-rose-200/90 bg-gradient-to-r from-rose-600 to-rose-700 px-5 font-semibold text-white shadow-md shadow-rose-900/20 hover:brightness-[1.03] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500/40"
              onClick={onClose}
            >
              {closeLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
