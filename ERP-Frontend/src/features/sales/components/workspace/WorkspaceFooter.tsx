import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

type WorkspaceFooterProps = {
  children: ReactNode;
  className?: string;
};

export function WorkspaceFooter({ children, className }: WorkspaceFooterProps) {
  return (
    <div
      className={cn(
        'shrink-0 overflow-hidden border border-border border-b-0 bg-white/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_32px_rgba(15,23,42,0.08)] backdrop-blur-sm',
        'rounded-t-2xl',
        'sticky bottom-0 z-20',
        className,
      )}
    >
      {/* Üst aksan şeridi — mockup DocFooter ile uyumlu */}
      <div
        aria-hidden
        className="-mx-3 -mt-3 mb-3 h-[3px]"
        style={{
          background:
            'linear-gradient(90deg, var(--primary-strong) 0%, var(--primary) 45%, var(--primary-glow) 100%)',
        }}
      />
      {children}
    </div>
  );
}

/** @deprecated WorkspaceFooter ile birlikte `@/features/sales/components/workspace/SalesFooterPresetButtons` içinden import edin */
export { WorkspaceFooterActionsSection, WorkspaceFooterTotalsSection } from '@/features/sales/components/workspace/SalesFooterPresetButtons';
