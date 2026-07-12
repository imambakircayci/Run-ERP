import type { ReactNode } from 'react';
import { EbVisualFontRoot } from './EbVisualFontRoot';
import { cn } from '@/utils/cn';

/** e-Belge yönetimi: dashboard içinde tam genişlik çalışma alanı (zemin + iç sütun gutter). */
export default function EBelgeLayout({ children }: { children: ReactNode }) {
  return (
    <EbVisualFontRoot>
      <div className={cn('flex h-full min-h-0 w-full flex-col', 'bg-gradient-to-b from-slate-100/95 via-white to-sky-50/35')}>
        <div className={cn('mx-auto w-full max-w-[1920px] px-4 pb-6 pt-4 sm:px-6 lg:px-8', 'min-h-0 flex-1')}>{children}</div>
      </div>
    </EbVisualFontRoot>
  );
}
