import { cn } from '@/utils/cn';

export type SalesHubColumnPriority = 'always' | 'lg' | 'xl';

export function salesHubHeaderPriorityClass(priority: SalesHubColumnPriority): string {
  if (priority === 'lg') return 'hidden lg:table-cell';
  if (priority === 'xl') return 'hidden xl:table-cell';
  return 'table-cell';
}

export function salesHubCellPriorityClass(priority: SalesHubColumnPriority): string {
  if (priority === 'lg') return 'hidden lg:table-cell';
  if (priority === 'xl') return 'hidden xl:table-cell';
  return 'table-cell';
}

export function withSalesHubPriority(baseClass: string, priority: SalesHubColumnPriority): string {
  return cn(baseClass, salesHubCellPriorityClass(priority));
}
