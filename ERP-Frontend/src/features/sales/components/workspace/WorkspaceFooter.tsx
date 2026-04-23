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
        'sticky bottom-0 z-20 mt-4 rounded-t-xl border border-border border-b-0 bg-white/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_32px_rgba(15,23,42,0.08)] backdrop-blur-sm',
        className,
      )}
    >
      {children}
    </div>
  );
}
