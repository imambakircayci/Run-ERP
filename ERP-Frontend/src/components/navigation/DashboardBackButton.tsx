'use client';

import { useRouter, usePathname } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';

type Props = {
  /** Bu path’lerde buton gösterilmez (ana paneller). */
  hideOnExact?: string[];
};

/**
 * Tarayıcı geçmişinde önceki sayfaya döner. SPA içinde normal kullanım için yeterlidir.
 */
export default function DashboardBackButton({ hideOnExact = ['/dashboard', '/admin'] }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const p = (pathname.replace(/\/$/, '') || '/').toLowerCase();
  if (hideOnExact.some((h) => p === (h.replace(/\/$/, '') || '/').toLowerCase())) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => router.back()}
      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm font-medium text-text-body shadow-sm transition hover:bg-slate-50"
      aria-label="Önceki sayfaya dön"
    >
      <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden />
      Geri
    </button>
  );
}
