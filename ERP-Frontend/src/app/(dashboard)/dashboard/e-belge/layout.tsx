import type { ReactNode } from 'react';
import { EbVisualFontRoot } from './EbVisualFontRoot';

/**
 * e-Belge yönetimi: MaterialsWorkspaceShell ile birebir aynı kabuk yapısı.
 * Workspace viewport-fill olduğundan scroll layout'ta değil sayfa içinde yönetilir.
 */
export default function EBelgeLayout({ children }: { children: ReactNode }) {
  return (
    <EbVisualFontRoot>
      <section className="flex h-full min-h-0 w-full flex-1 flex-col bg-[#f4f6f9] overflow-hidden">
        <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden px-3 pt-4 sm:px-4 lg:px-6">
          {children}
        </div>
      </section>
    </EbVisualFontRoot>
  );
}
