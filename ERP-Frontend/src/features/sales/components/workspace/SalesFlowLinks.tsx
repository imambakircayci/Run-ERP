'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import Button from '@/components/ui/Button';
import { cn } from '@/utils/cn';
import {
  SALES_FLOW_NAV_CREATED_CLASS,
  SALES_FLOW_NAV_CURRENT_CLASS,
  SALES_FLOW_NAV_DISABLED_CLASS,
  SALES_FLOW_NAV_NEXT_CLASS,
} from '@/features/sales/components/workspace/salesFlowNavClasses';

export type SalesFlowNavMode =
  | { kind: 'current'; label?: string }
  /** state: 'created' → yaratılmış belge (yeşil); 'next'/boş → bir sonraki belge (renksiz) */
  | { kind: 'href'; href: string; label?: string; state?: 'created' | 'next' }
  | { kind: 'disabled'; title?: string; label?: string }
  | { kind: 'button'; label: string; onClick: () => void; disabled?: boolean };

export type SalesFlowLinksProps = {
  quote: SalesFlowNavMode;
  order: SalesFlowNavMode;
  delivery: SalesFlowNavMode;
  invoice: SalesFlowNavMode;
  credit: SalesFlowNavMode;
  /** Örn. yükleme spinner — akışın sağında */
  trailingSlot?: ReactNode;
  className?: string;
};

const DEFAULT_LABELS = {
  quote: 'Teklif',
  order: 'Sipariş',
  delivery: 'Teslimat',
  invoice: 'Fatura',
  credit: 'İade',
} as const;

function renderStep(mode: SalesFlowNavMode, defaultLabel: string) {
  const label = mode.label ?? defaultLabel;

  switch (mode.kind) {
    case 'current':
      return (
        <span className={SALES_FLOW_NAV_CURRENT_CLASS} aria-current="step">
          {label}
        </span>
      );
    case 'href':
      return (
        <Link
          href={mode.href}
          className={mode.state === 'created' ? SALES_FLOW_NAV_CREATED_CLASS : SALES_FLOW_NAV_NEXT_CLASS}
        >
          {label}
        </Link>
      );
    case 'disabled':
      return (
        <span className={SALES_FLOW_NAV_DISABLED_CLASS} title={mode.title}>
          {label}
        </span>
      );
    case 'button':
      return (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-8 shrink-0 rounded-full px-3 text-xs font-medium"
          disabled={mode.disabled}
          onClick={mode.onClick}
        >
          {label}
        </Button>
      );
  }
}

export function SalesFlowLinks({ quote, order, delivery, invoice, credit, trailingSlot, className }: SalesFlowLinksProps) {
  const steps = [
    renderStep(quote, DEFAULT_LABELS.quote),
    renderStep(order, DEFAULT_LABELS.order),
    renderStep(delivery, DEFAULT_LABELS.delivery),
    renderStep(invoice, DEFAULT_LABELS.invoice),
    renderStep(credit, DEFAULT_LABELS.credit),
  ];

  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-1 gap-y-2', className)}>
      {steps.map((node, i) => (
        <div key={i} className="flex shrink-0 items-center gap-1">
          {i > 0 ? <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden /> : null}
          {node}
        </div>
      ))}
      {trailingSlot ? (
        <>
          <span className="hidden min-w-[8px] flex-1 sm:block" aria-hidden />
          <div className="flex shrink-0 items-center gap-2">{trailingSlot}</div>
        </>
      ) : null}
    </div>
  );
}
