import type { ReactNode } from 'react';
import Card from '@/components/ui/Card';
import { cn } from '@/utils/cn';

interface DataTableProps {
  columns: ReactNode;
  children: ReactNode;
  minWidth?: string;
  className?: string;
}

export default function DataTable({ columns, children, minWidth = '900px', className }: DataTableProps) {
  return (
    <Card noPadding className={cn('overflow-hidden', className)}>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm" style={{ minWidth }}>
          <thead className="sticky top-0 z-10 border-b border-border bg-slate-50 text-[11px] font-semibold uppercase tracking-[0.06em] text-text-muted">
            {columns}
          </thead>
          <tbody className="divide-y divide-border/80 [&_tr:nth-child(even)]:bg-slate-50/55 [&_tr:hover]:bg-primary-soft/70">
            {children}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
