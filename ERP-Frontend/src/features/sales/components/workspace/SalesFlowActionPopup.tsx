'use client';

import Link from 'next/link';
import { CheckCircle2, Info, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { cn } from '@/utils/cn';

export type SalesFlowPopupTone = 'success' | 'info';

export type SalesFlowPopupAction = {
  label: string;
  href?: string;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
};

type Props = {
  open: boolean;
  message: string;
  tone?: SalesFlowPopupTone;
  actions?: SalesFlowPopupAction[];
  onClose: () => void;
};

export function SalesFlowActionPopup({ open, message, tone = 'success', actions = [], onClose }: Props) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Akış bildirimi"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[min(92vw,430px)] rounded-2xl border border-border bg-white p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
      <div className="flex items-start gap-2.5">
        {tone === 'success' ? (
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
        ) : (
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        )}
        <div className="min-w-0 flex-1">
          <p className={cn('text-sm font-semibold', tone === 'success' ? 'text-emerald-900' : 'text-text-heading')}>
            {message}
          </p>
          {actions.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {actions.map((action) =>
                action.href ? (
                  // Aynı route'a (ör. /dashboard/sales/siparis?id=...) yapılan client-side
                  // gezinmede çalışma alanı bileşeni unmount OLMADIĞINDAN popup state'i
                  // sıfırlanmıyordu; `fixed inset-0` overlay ekranı kapatıp "donma"ya yol
                  // açıyordu. onNavigate ile gezinme başlarken popup'ı kapatıyoruz.
                  <Link
                    key={`${action.label}:${action.href}`}
                    href={action.href}
                    onNavigate={() => {
                      action.onClick?.();
                      onClose();
                    }}
                  >
                    <Button type="button" size="sm" variant={action.variant ?? 'secondary'}>
                      {action.label}
                    </Button>
                  </Link>
                ) : (
                  <Button
                    key={action.label}
                    type="button"
                    size="sm"
                    variant={action.variant ?? 'secondary'}
                    onClick={action.onClick}
                  >
                    {action.label}
                  </Button>
                ),
              )}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="grid h-7 w-7 place-items-center rounded-lg border border-border text-text-muted transition hover:bg-slate-50"
          onClick={onClose}
          aria-label="Kapat"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      </div>
    </div>
  );
}
