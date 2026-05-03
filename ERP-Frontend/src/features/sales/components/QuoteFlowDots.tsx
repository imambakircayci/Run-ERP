'use client';

import { cn } from '@/utils/cn';
import type { QuoteFlowDotKind } from '@/features/sales/utils/quoteHubFlow';
import { quoteFlowStepLabels } from '@/features/sales/utils/quoteHubFlow';

const DOT_CLASS: Record<QuoteFlowDotKind, string> = {
  idle: 'bg-[var(--border)]',
  current: 'bg-primary ring-2 ring-primary/35',
  done: 'bg-success',
  bad: 'bg-error',
};

export function QuoteFlowDots({
  states,
  className,
  'aria-label': ariaLabel,
}: {
  states: QuoteFlowDotKind[];
  className?: string;
  'aria-label'?: string;
}) {
  const labels = quoteFlowStepLabels();
  const dots = states.length === 4 ? states : ['idle', 'idle', 'idle', 'idle'] as QuoteFlowDotKind[];

  return (
    <div
      className={cn('inline-flex items-center gap-1.5', className)}
      role="img"
      aria-label={ariaLabel ?? 'Teklif süreç akışı'}
    >
      {dots.map((kind, i) => (
        <span
          key={i}
          title={`${labels[i] ?? `Adım ${i + 1}`}: ${
            kind === 'done'
              ? 'Tamamlandı'
              : kind === 'current'
                ? 'Güncel aşama'
                : kind === 'bad'
                  ? 'Sonuç olumsuz'
                  : 'Bekliyor'
          }`}
          className={cn('h-2 w-2 shrink-0 rounded-full', DOT_CLASS[kind])}
        />
      ))}
    </div>
  );
}
