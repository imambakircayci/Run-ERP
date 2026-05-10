import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

type SalesHubRowCardShellProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  status?: ReactNode;
  keyFacts?: ReactNode;
  actions?: ReactNode;
  onClick?: () => void;
  selected?: boolean;
};

export function SalesHubRowCardShell({ title, subtitle, status, keyFacts, actions, onClick, selected }: SalesHubRowCardShellProps) {
  return (
    <li
      className={cn(
        'rounded-xl border border-border bg-white p-3 shadow-sm transition',
        onClick ? 'cursor-pointer hover:bg-primary-soft/35' : '',
        selected ? 'border-primary/35 bg-primary-soft/45' : '',
      )}
      onClick={onClick}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-text-heading">{title}</div>
          {subtitle ? <div className="mt-0.5 text-xs text-text-muted">{subtitle}</div> : null}
        </div>
        {status}
      </div>
      {keyFacts ? <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-text-body">{keyFacts}</div> : null}
      {actions ? <div className="mt-3 flex flex-wrap items-center gap-1.5">{actions}</div> : null}
    </li>
  );
}
