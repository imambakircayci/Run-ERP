'use client';

import { cn } from '@/utils/cn';
import type { SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';
import { FileText, Receipt, ShoppingCart, Truck, Zap } from 'lucide-react';

type StepTone = 'muted' | 'progress' | 'done' | 'danger' | 'skip';

function toneClasses(tone: StepTone): string {
  switch (tone) {
    case 'done':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'progress':
      return 'border-amber-200 bg-amber-50 text-amber-900';
    case 'danger':
      return 'border-rose-200 bg-rose-50 text-rose-800';
    case 'skip':
      return 'border-slate-200/80 bg-slate-50 text-text-muted';
    default:
      return 'border-border bg-white text-text-muted';
  }
}

function connectorClass(left: StepTone, right: StepTone): string {
  if (left === 'done' && right === 'done') return 'bg-emerald-300';
  if (left === 'done' || left === 'progress' || right === 'progress' || right === 'done')
    return 'bg-primary/35';
  return 'bg-border';
}

type MiniStepProps = {
  label: string;
  short: string;
  Icon: typeof FileText;
  tone: StepTone;
};

function MiniStep({ label, short, Icon, tone }: MiniStepProps) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl border px-1.5 py-2 sm:flex-row sm:gap-2 sm:px-2.5',
        toneClasses(tone),
      )}
      title={label}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden />
      <span className="truncate text-[9px] font-semibold uppercase tracking-wide sm:text-[10px]">{short}</span>
    </div>
  );
}

export function SalesFlowStepsRow({ row }: { row: SalesOrderFlowSummaryItem }) {
  const teklifTone: StepTone = row.teklif_step === 'linked' ? 'done' : 'skip';
  const siparisTone: StepTone =
    row.siparis_step === 'cancelled' ? 'danger' : row.siparis_step === 'draft' ? 'progress' : 'done';
  const teslimatTone: StepTone =
    row.teslimat_step === 'not_applicable'
      ? 'skip'
      : row.teslimat_step === 'done'
        ? 'done'
        : row.teslimat_step === 'partial'
          ? 'progress'
          : 'muted';
  const faturaTone: StepTone =
    row.fatura_step === 'not_applicable'
      ? 'skip'
      : row.fatura_step === 'done'
        ? 'done'
        : row.fatura_step === 'partial'
          ? 'progress'
          : 'muted';
  const efaturaTone: StepTone =
    row.efatura_step === 'not_applicable'
      ? 'skip'
      : row.efatura_step === 'done'
        ? 'done'
        : row.efatura_step === 'partial'
          ? 'progress'
          : 'muted';

  const hideDeliveryStep =
    row.teslimat_step === 'not_applicable' || (row.posted_invoice_count > 0 && row.posted_delivery_count === 0);

  const steps = [
    ...(row.teklif_step === 'linked'
      ? [{ key: 'teklif', label: 'Teklif', short: 'Teklif', Icon: FileText, tone: teklifTone }]
      : []),
    { key: 'siparis', label: 'Sipariş', short: 'Sipariş', Icon: ShoppingCart, tone: siparisTone },
    ...(hideDeliveryStep
      ? []
      : [{ key: 'teslimat', label: 'Teslimat', short: 'Teslimat', Icon: Truck, tone: teslimatTone }]),
    { key: 'fatura', label: 'Fatura', short: 'Fatura', Icon: Receipt, tone: faturaTone },
    { key: 'efatura', label: 'E-Fatura', short: 'E-Fat', Icon: Zap, tone: efaturaTone },
  ];

  return (
    <div className="min-w-[220px]" aria-label="Satış süreç akışı">
      <div className="flex items-stretch gap-0">
        {steps.map((step, index) => (
          <div key={step.key} className="contents">
            <MiniStep label={step.label} short={step.short} Icon={step.Icon} tone={step.tone} />
            {index < steps.length - 1 ? (
              <div
                className={cn(
                  'mx-0.5 mt-5 hidden h-0.5 w-3 shrink-0 sm:block',
                  connectorClass(step.tone, steps[index + 1].tone),
                )}
              />
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
