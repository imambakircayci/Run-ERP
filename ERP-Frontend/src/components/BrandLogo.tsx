'use client';

import Image from 'next/image';
import { cn } from '@/utils/cn';

interface BrandLogoProps {
  compact?: boolean;
  light?: boolean;
  showSubtitle?: boolean;
  subtitle?: string;
  className?: string;
  imageClassName?: string;
  textClassName?: string;
}

export default function BrandLogo({
  compact = false,
  light = false,
  showSubtitle = false,
  subtitle = 'Kurumsal operasyon merkezi',
  className,
  imageClassName,
  textClassName,
}: BrandLogoProps) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <div
        className={cn(
          'relative shrink-0 overflow-hidden rounded-xl',
          compact ? 'h-10 w-10' : 'h-14 w-14',
          light ? 'bg-transparent ring-0' : 'bg-transparent',
          imageClassName,
        )}
      >
        <Image
          src="/logo.jpeg"
          alt="RUN ERP logo"
          fill
          sizes={compact ? '40px' : '56px'}
          className="object-contain object-center p-0"
          priority
          unoptimized
        />
      </div>
      <div className={cn('min-w-0', textClassName)}>
        <p
          className={cn(
            'truncate text-base font-semibold tracking-[0.24em] uppercase',
            compact ? 'text-sm' : 'text-base',
            light ? 'text-white' : 'text-slate-900',
          )}
        >
          RUN ERP
        </p>
        {showSubtitle && (
          <p className={cn('truncate text-xs font-medium', light ? 'text-white/80' : 'text-slate-600')}>
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}
