import type { ReactNode } from 'react';
import Card from '@/components/ui/Card';
import { cn } from '@/utils/cn';

type SalesHubListCardProps = {
  title: string;
  actions?: ReactNode;
  filterArea?: ReactNode;
  body: ReactNode;
  footer?: ReactNode;
  className?: string;
};

export function SalesHubListCard({ title, actions, filterArea, body, footer, className }: SalesHubListCardProps) {
  return (
    <Card className={cn('overflow-hidden rounded-none border-0 border-border shadow-none', className)}>
      <div className="border-b border-border bg-background-strong/80 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wide text-text-muted">{title}</span>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </div>
        {filterArea}
      </div>
      {body}
      {footer}
    </Card>
  );
}
