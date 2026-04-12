import type { HTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  noPadding?: boolean;
}

export default function Card({ className, noPadding, children, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'surface-panel rounded-2xl border border-border shadow-[var(--shadow-soft)] backdrop-blur-sm',
        !noPadding && 'p-6',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
