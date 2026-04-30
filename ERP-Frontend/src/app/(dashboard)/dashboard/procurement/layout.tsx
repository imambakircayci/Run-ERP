import type { ReactNode } from 'react';
import { PrVisualFontRoot } from './talep/PrVisualFontRoot';
import { PROCUREMENT_SECTION_MAX_CLASS } from '@/features/procurement/procurementUi';
import { cn } from '@/utils/cn';

/**
 * Satın alma süreçleri: dashboard’da tam genişlik çalışma alanı (`layout.tsx` procurementWorkspace).
 * Dış katman zemin + iç sütun gutter ile yapı bozulmadan “full screen” hissi.
 */
export default function ProcurementLayout({ children }: { children: ReactNode }) {
  return (
    <PrVisualFontRoot>
      <div
        className={cn(
          'flex h-full min-h-0 w-full flex-col',
          'bg-gradient-to-b from-slate-100/95 via-white to-sky-50/35',
        )}
      >
        <div className={cn(PROCUREMENT_SECTION_MAX_CLASS, 'min-h-0 flex-1')}>{children}</div>
      </div>
    </PrVisualFontRoot>
  );
}
