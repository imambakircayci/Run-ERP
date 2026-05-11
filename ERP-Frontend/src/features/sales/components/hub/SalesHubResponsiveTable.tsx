import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { salesHubCellPriorityClass, salesHubHeaderPriorityClass, type SalesHubColumnPriority } from '@/features/sales/components/hub/salesHubColumnPriority';

type SalesHubColumn<Row> = {
  id: string;
  label: string;
  priority: SalesHubColumnPriority;
  headerClassName?: string;
  cellClassName?: string;
  renderCell: (row: Row) => ReactNode;
};

type SalesHubResponsiveTableProps<Row> = {
  columns: SalesHubColumn<Row>[];
  rows: Row[];
  getRowKey: (row: Row) => string;
  renderMobileCard: (row: Row) => ReactNode;
  tableClassName?: string;
  rowClassName?: (row: Row) => string;
  onRowClick?: (row: Row) => void;
  mobileListClassName?: string;
  loading?: boolean;
  loadingText?: string;
  emptyText: string;
  emptyColSpan?: number;
};

export function SalesHubResponsiveTable<Row>({
  columns,
  rows,
  getRowKey,
  renderMobileCard,
  tableClassName,
  rowClassName,
  onRowClick,
  mobileListClassName,
  loading = false,
  loadingText = 'Yükleniyor…',
  emptyText,
  emptyColSpan,
}: SalesHubResponsiveTableProps<Row>) {
  const colSpan = emptyColSpan ?? columns.length;

  return (
    <>
      <div className={cn('hidden lg:block')}>
        <table className={cn('w-full text-left text-sm', tableClassName)}>
          <thead>
            <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
              {columns.map((col) => (
                <th key={col.id} className={cn(salesHubHeaderPriorityClass(col.priority), col.headerClassName)}>
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={colSpan} className="px-6 py-12 text-center text-sm text-text-muted">
                  {loadingText}
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={colSpan} className="px-6 py-14 text-center text-sm text-text-muted">
                  {emptyText}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={getRowKey(row)}
                  className={cn('border-b border-border/80 transition-colors', rowClassName?.(row), onRowClick ? 'cursor-pointer hover:bg-primary-soft/35' : '')}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {columns.map((col) => (
                    <td key={col.id} className={cn(salesHubCellPriorityClass(col.priority), col.cellClassName)}>
                      {col.renderCell(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ul className={cn('space-y-2 p-3 lg:hidden', mobileListClassName)}>
        {loading && rows.length === 0 ? (
          <li className="rounded-xl border border-border bg-white px-4 py-6 text-center text-sm text-text-muted">{loadingText}</li>
        ) : rows.length === 0 ? (
          <li className="rounded-xl border border-border bg-white px-4 py-6 text-center text-sm text-text-muted">{emptyText}</li>
        ) : (
          rows.map((row) => <li key={getRowKey(row)}>{renderMobileCard(row)}</li>)
        )}
      </ul>
    </>
  );
}
