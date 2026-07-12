import type { ReactNode } from 'react';

import { HUB_FILTER_LABEL } from '@/features/sales/components/hub/salesHubListStyles';
import { cn } from '@/utils/cn';

type SalesHubFilterFieldProps = {
  label: string;
  children: ReactNode;
  className?: string;
};

export function SalesHubFilterField({ label, children, className }: SalesHubFilterFieldProps) {
  return (
    <div className={cn('flex min-w-[100px] flex-col gap-1', className)}>
      <span className={HUB_FILTER_LABEL}>{label}</span>
      {children}
    </div>
  );
}
