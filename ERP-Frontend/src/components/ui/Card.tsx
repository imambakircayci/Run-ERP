import type { HTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  noPadding?: boolean;
}

export default function Card({ className, noPadding, children, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'surface-panel rounded-[var(--radius-lg)] bg-white text-text-heading shadow-sm',
        !noPadding && 'p-5',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
