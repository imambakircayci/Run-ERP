import type { ReactNode } from 'react';
import { Check, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

export type SalesViewBannerTone = 'info' | 'warning' | 'success' | 'error';

export type SalesViewBannerItem = {
  id: string;
  tone: SalesViewBannerTone;
  content: ReactNode;
};

const toneClasses: Record<SalesViewBannerTone, { wrap: string; icon: string; iconNode: LucideIcon }> = {
  info: {
    wrap: 'border-primary/25 bg-primary-soft/90 text-primary-strong',
    icon: 'text-primary',
    iconNode: Info,
  },
  warning: {
    wrap: 'border-amber-200 bg-amber-50 text-amber-950',
    icon: 'text-amber-700',
    iconNode: TriangleAlert,
  },
  success: {
    wrap: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    icon: 'text-emerald-700',
    iconNode: Check,
  },
  error: {
    wrap: 'border-rose-300 bg-rose-50 text-rose-700',
    icon: 'text-rose-700',
    iconNode: TriangleAlert,
  },
};

export function SalesViewBannerStack({ items, className }: { items: SalesViewBannerItem[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <div className={cn('space-y-2', className)}>
      {items.map((item) => {
        const tone = toneClasses[item.tone];
        const Icon = tone.iconNode;
        return (
          <div key={item.id} className={cn('flex items-start gap-2 rounded-lg border px-3.5 py-2 text-sm', tone.wrap)}>
            <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', tone.icon)} />
            <div className="min-w-0 flex-1">{item.content}</div>
          </div>
        );
      })}
    </div>
  );
}
