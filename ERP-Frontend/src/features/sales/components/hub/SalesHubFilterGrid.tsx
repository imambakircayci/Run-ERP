import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

export function SalesHubFilterGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mt-3 grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6', className)}>{children}</div>;
}
