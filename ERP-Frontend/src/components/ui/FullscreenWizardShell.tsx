'use client';

import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';

/**
 * FullscreenWizardShell — tasarım sekmesinden gelen "Yarat/İşlem" sihirbazları için
 * tam genişlik çalışma alanı kabuğu.
 *
 * Liste ekranlarıyla (bakiyeler, hareketler, malzeme listesi…) BİREBİR aynı düzeni
 * kullanır: sidebar görünür kalır, içerik dashboard içerik alanını uçtan uca doldurur
 * (`max-w-none`), kendi içinde dikey kaydırılır. Sidebar'ı kaplayan portal/overlay YOK.
 *
 * Tüm yeni tasarım ekranları varsayılan olarak bu kabuğu kullanır (kullanıcı tercihi).
 */
export default function FullscreenWizardShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <MaterialsWorkspaceShell className="overflow-hidden">
      <div className="min-h-0 w-full flex-1 overflow-y-auto">
        <div className={cn('flex w-full max-w-none flex-col gap-3.5 px-3 pb-16 pt-4 sm:px-4 lg:px-6', className)}>
          {children}
        </div>
      </div>
    </MaterialsWorkspaceShell>
  );
}
