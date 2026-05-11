'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { BarChart3, List, Printer } from 'lucide-react';
import Button from '@/components/ui/Button';
import { SALES_FOOTER_LIST_LINK } from '@/features/sales/components/workspace/salesWorkspaceFooterClasses';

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
