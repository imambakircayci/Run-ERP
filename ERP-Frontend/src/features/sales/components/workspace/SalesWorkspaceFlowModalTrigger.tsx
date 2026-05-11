'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Waypoints, X } from 'lucide-react';

import Button from '@/components/ui/Button';

type SalesWorkspaceFlowModalTriggerProps = {
  children: ReactNode;
  /** Buton ve başlık metni */
  label?: string;
};

export function SalesWorkspaceFlowModalTrigger({ children, label = 'Süreç akışı' }: SalesWorkspaceFlowModalTriggerProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="h-8 shrink-0 gap-1.5 rounded-lg px-3 text-xs font-semibold"
        onClick={() => setOpen(true)}
      >
        <Waypoints className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {label}
      </Button>
      {open ? (
        <div
          className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sales-workspace-flow-modal-title"
            className="max-h-[min(640px,90vh)] w-full max-w-2xl overflow-hidden rounded-2xl border border-border/80 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border/80 px-4 py-3">
              <h2 id="sales-workspace-flow-modal-title" className="text-sm font-semibold text-text-heading">
                {label}
              </h2>
              <button
                type="button"
                className="rounded-lg p-1 text-text-muted transition hover:bg-slate-100 hover:text-text-heading"
                aria-label="Kapat"
                onClick={() => setOpen(false)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[min(560px,78vh)] overflow-auto p-4">{children}</div>
          </div>
        </div>
      ) : null}
    </>
  );
}
