import type { ReactNode } from 'react';
import { PrVisualFontRoot } from './talep/PrVisualFontRoot';
import { PROCUREMENT_SECTION_MAX_CLASS } from '@/features/procurement/procurementUi';

/** Satın alma süreçleri: tipografi kökü ve ortalanmış içerik. */
export default function ProcurementLayout({ children }: { children: ReactNode }) {
  return (
    <PrVisualFontRoot>
      <div className={PROCUREMENT_SECTION_MAX_CLASS}>{children}</div>
    </PrVisualFontRoot>
  );
}
