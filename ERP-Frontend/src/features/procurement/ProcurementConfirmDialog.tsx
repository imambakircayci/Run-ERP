'use client';

import { AlertTriangle, CheckCircle, Info, Loader2, Send, Trash2, X } from 'lucide-react';
import { cn } from '@/utils/cn';

type ProcurementConfirmDialogProps = {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
  badge?: string;
  message: string;
  cancelLabel?: string;
  confirmLabel?: string;
  /** Uyarı, onay (olumlu), bilgi veya geri alınamaz silme */
  tone?: 'warning' | 'positive' | 'neutral' | 'danger';
  /** Arka plan tıklayınca iptal */
  closeOnBackdrop?: boolean;
  /** Onay butonunda yükleme (API çağrısı sırasında) */
  confirmLoading?: boolean;
};

export function ProcurementConfirmDialog({
  open,
  onCancel,
  onConfirm,
  title,
  badge,
  message,
  cancelLabel = 'Vazgeç',
  confirmLabel = 'Devam et',
  tone = 'warning',
  closeOnBackdrop = true,
  confirmLoading = false,
}: ProcurementConfirmDialogProps) {
  if (!open) return null;

  const isWarn = tone === 'warning';
  const isDanger = tone === 'danger';
  const isPositive = tone === 'positive';
  const backdropCloses = closeOnBackdrop && !confirmLoading;

  return (
    <div
      className="fixed inset-0 z-[205] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
      role="presentation"
      onClick={() => {
        if (backdropCloses) onCancel();
      }}
    >
      <div
        className={cn(
          'relative w-full max-w-lg overflow-hidden rounded-2xl border bg-[var(--pr-white)] shadow-[0_24px_64px_-24px_rgba(15,23,42,0.45)] ring-1 ring-black/5',
          isDanger
            ? 'border-rose-200/90'
            : isWarn
              ? 'border-amber-200/90'
              : isPositive
                ? 'border-emerald-200/90'
                : 'border-[var(--pr-line)]',
        )}
        role="dialog"
        aria-modal="true"
        aria-labelledby="proc-confirm-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="absolute right-3 top-3 z-[1] rounded-lg p-1.5 text-[var(--pr-ink-3)] transition-colors hover:bg-[var(--pr-paper)] hover:text-[var(--pr-ink)] disabled:pointer-events-none disabled:opacity-40"
          onClick={onCancel}
          disabled={confirmLoading}
          aria-label="Kapat"
        >
          <X className="h-4 w-4" />
        </button>

        <div
          className={cn(
            'border-b px-5 py-4',
            isDanger
              ? 'border-rose-200/85 bg-gradient-to-br from-rose-50 via-white to-slate-50/30'
              : isWarn
                ? 'border-amber-200/80 bg-gradient-to-br from-amber-50 via-amber-50/50 to-white'
                : isPositive
                  ? 'border-emerald-200/80 bg-gradient-to-br from-emerald-50 via-emerald-50/40 to-white'
                  : 'border-[var(--pr-line)]/80 bg-gradient-to-b from-[var(--pr-paper)] to-white',
          )}
        >
          <div className="flex items-start gap-3.5 pr-8">
            <span
              className={cn(
                'mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-sm',
                isDanger
                  ? 'bg-gradient-to-br from-rose-500/15 to-rose-600/10 text-rose-700 ring-1 ring-rose-400/25'
                  : isWarn
                    ? 'bg-gradient-to-br from-amber-400/25 to-amber-600/10 text-amber-700 ring-1 ring-amber-500/20'
                    : isPositive
                      ? 'bg-gradient-to-br from-emerald-400/20 to-emerald-600/10 text-emerald-800 ring-1 ring-emerald-500/25'
                      : 'bg-[var(--pr-blue-bg)] text-[var(--pr-blue)] ring-1 ring-[var(--pr-line)]',
              )}
            >
              {isDanger ? (
                <Trash2 className="h-5 w-5" strokeWidth={2.2} aria-hidden />
              ) : isWarn ? (
                <AlertTriangle className="h-5 w-5" strokeWidth={2.2} aria-hidden />
              ) : isPositive ? (
                <CheckCircle className="h-5 w-5" strokeWidth={2.2} aria-hidden />
              ) : (
                <Info className="h-5 w-5" strokeWidth={2.2} aria-hidden />
              )}
            </span>
            <div className="min-w-0 flex-1">
              {badge ? (
                <p
                  className={cn(
                    'text-[10px] font-extrabold uppercase tracking-widest',
                    isDanger
                      ? 'text-rose-800/90'
                      : isWarn
                        ? 'text-amber-800/85'
                        : isPositive
                          ? 'text-emerald-900/85'
                          : 'text-[var(--pr-ink-3)]',
                  )}
                >
                  {badge}
                </p>
              ) : null}
              <h2
                id="proc-confirm-title"
                className="mt-0.5 text-lg font-semibold leading-snug tracking-tight text-[var(--pr-ink)]"
              >
                {title}
              </h2>
            </div>
          </div>
        </div>

        <div className="space-y-5 px-5 py-5">
          <div
            className={cn(
              'whitespace-pre-line rounded-xl border px-4 py-3.5 text-[13px] leading-relaxed text-[var(--pr-ink-2)]',
              isDanger
                ? 'border-rose-200/75 bg-rose-50/35'
                : isWarn
                  ? 'border-amber-200/70 bg-amber-50/40'
                  : isPositive
                    ? 'border-emerald-200/70 bg-emerald-50/35'
                    : 'border-[var(--pr-line)] bg-[var(--pr-paper)]/60',
            )}
          >
            {message}
          </div>
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end sm:gap-3">
            <button
              type="button"
              className="pr-btn pr-btn-outline pr-btn-sm h-10 min-w-[7rem] px-4 font-semibold text-[var(--pr-ink-2)] shadow-sm shadow-slate-900/5 disabled:pointer-events-none disabled:opacity-50"
              onClick={onCancel}
              disabled={confirmLoading}
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              className={cn(
                'pr-btn pr-btn-sm inline-flex min-h-10 min-w-[10rem] items-center justify-center gap-2 px-5 font-semibold transition-[transform,filter] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-70',
                isDanger &&
                  'border border-rose-200/90 bg-gradient-to-r from-rose-600 to-rose-700 text-white shadow-md shadow-rose-900/20 hover:brightness-[1.03] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500/40',
                isWarn &&
                  'pr-btn-send shadow-md shadow-[var(--pr-purple)]/25 hover:brightness-[0.95] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pr-purple)]/45',
                isPositive &&
                  'border border-emerald-200/90 bg-gradient-to-r from-emerald-600 to-emerald-700 text-white shadow-md shadow-emerald-900/15 hover:brightness-[1.03] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500/40',
                !isDanger && !isWarn && !isPositive && 'pr-btn-primary shadow-md shadow-[var(--pr-blue)]/20',
              )}
              onClick={onConfirm}
              disabled={confirmLoading}
            >
              {confirmLoading ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={2} aria-hidden />
              ) : isWarn ? (
                <Send className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
              ) : isDanger ? (
                <Trash2 className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
              ) : isPositive ? (
                <CheckCircle className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
              ) : null}
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
