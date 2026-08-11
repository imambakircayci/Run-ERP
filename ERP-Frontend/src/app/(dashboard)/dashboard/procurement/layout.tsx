import type { ReactNode } from 'react';
import { PrVisualFontRoot } from './talep/PrVisualFontRoot';

/**
 * Satin alma surecleri: MaterialsWorkspaceShell ile birebir ayni kabuk yapisi.
 * bg-[#f4f6f9] zemin, overflow-hidden dis, overflow-y-auto ic, px-3/sm:px-4/lg:px-6 gutter.
 */
export default function ProcurementLayout({ children }: { children: ReactNode }) {
  return (
    <PrVisualFontRoot>
      <section className="flex h-full min-h-0 w-full flex-1 flex-col bg-[#f4f6f9] overflow-hidden">
        <div className="min-h-0 w-full flex-1 overflow-y-auto">
          <div className="flex w-full max-w-none flex-col px-3 pb-16 pt-4 sm:px-4 lg:px-6">
            {children}
          </div>
        </div>
      </section>
    </PrVisualFontRoot>
  );
}
