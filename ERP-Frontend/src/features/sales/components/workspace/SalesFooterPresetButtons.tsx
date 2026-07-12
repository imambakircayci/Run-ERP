'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { BarChart3, List, Printer } from 'lucide-react';
import Button from '@/components/ui/Button';
import { cn } from '@/utils/cn';
import { SALES_FOOTER_LIST_LINK } from '@/features/sales/components/workspace/salesWorkspaceFooterClasses';

/** Footer metrik çipi — mockup DocFooter `Metric` ile birebir (mono etiket + değer + dikey ayraç). */
export function SalesFooterMetric({
  label,
  value,
  currency,
  highlight,
  last,
}: {
  label: string;
  value: ReactNode;
  currency?: string;
  highlight?: boolean;
  last?: boolean;
}) {
  return (
    <div className={cn('inline-flex flex-col px-3.5 leading-[1.1]', !last && 'border-r border-border-soft')}>
      <span
        className={cn(
          'mb-[3px] font-mono text-[9px] font-bold uppercase tracking-[0.10em]',
          highlight ? 'text-primary-strong' : 'text-text-muted',
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          'whitespace-nowrap font-mono',
          highlight ? 'text-[14.5px] font-bold text-primary-strong' : 'text-[12.5px] font-semibold text-text-heading',
        )}
      >
        {value}
        {currency ? <span className="ml-1 text-[10px] font-semibold tracking-[0.04em] text-text-muted">{currency}</span> : null}
      </span>
    </div>
  );
}

export function SalesFooterPrintPdfButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button type="button" variant="secondary" size="sm" onClick={onClick} disabled={disabled}>
      <Printer className="h-4 w-4" />
      Yazdır / PDF
    </Button>
  );
}

export function SalesFooterListLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className={SALES_FOOTER_LIST_LINK}>
      <List className="h-4 w-4" />
      {label}
    </Link>
  );
}

export function SalesFooterProfitabilityButton({
  active,
  disabled,
  title,
  onClick,
}: {
  active?: boolean;
  disabled?: boolean;
  title?: string;
  onClick?: () => void;
}) {
  return (
    <Button
      type="button"
      variant={active ? 'primary' : 'secondary'}
      size="sm"
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      <BarChart3 className="h-4 w-4" />
      Karlılık
    </Button>
  );
}

/** Alt toolbar ikinci satır — sol / sağ gruplar */
export function WorkspaceFooterActionsSection({
  secondary,
  primary,
}: {
  secondary: ReactNode;
  primary: ReactNode;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{secondary}</div>
      <div className="flex flex-wrap items-center justify-end gap-2">{primary}</div>
    </div>
  );
}

/** Üst satır — sol metrikler + sağ karlılık */
export function WorkspaceFooterTotalsSection({
  metrics,
  rightSlot,
  className,
}: {
  metrics: ReactNode;
  rightSlot?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-3 text-xs ${className ?? ''}`}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 text-[#666]">{metrics}</div>
      {rightSlot}
    </div>
  );
}
