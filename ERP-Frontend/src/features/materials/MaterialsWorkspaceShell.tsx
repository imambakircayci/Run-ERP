'use client';

import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

export function MaterialsWorkspaceShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('flex h-full min-h-0 w-full flex-1 flex-col gap-4 bg-[#f4f6f9]', className)}>{children}</section>
  );
}

export function MaterialsWorkspaceBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn('flex min-h-0 w-full flex-1 flex-col px-3 pb-4 sm:px-4 lg:px-5', className)}>{children}</div>;
}
