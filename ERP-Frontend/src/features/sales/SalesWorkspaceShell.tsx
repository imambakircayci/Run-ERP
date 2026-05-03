'use client';

import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/utils/cn';

export function SalesWorkspaceShell({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <section
      style={style}
      className={cn('flex h-full min-h-0 w-full flex-col gap-4 bg-background', className)}
    >
      {children}
    </section>
  );
}

export function SalesWorkspaceBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex-1 min-h-0 w-full px-3 pb-4 sm:px-4 lg:px-5', className)}>{children}</div>
  );
}
