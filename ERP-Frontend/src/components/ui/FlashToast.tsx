'use client';

/**
 * FlashToast — sayfa mount olduğunda sessionStorage'daki tek seferlik
 * bildirimi okuyup sağ üstte gösterir, 4 sn sonra kendi kendine kapanır.
 *
 * Kullanım: kaydeden sayfa `setFlash('Cari oluşturuldu.')` çağırır ve
 * yönlendirir; hedef sayfa gövdesine `<FlashToast />` koyar.
 */

import { useEffect, useState } from 'react';
import { Check, Info, X, AlertTriangle } from 'lucide-react';
import { takeFlash, type FlashMessage } from '@/utils/flashMessage';

const TONE = {
  success: { bg: '#dcfce7', fg: '#14532d', ring: '#86efac', Icon: Check },
  error: { bg: '#fee2e2', fg: '#7f1d1d', ring: '#fca5a5', Icon: AlertTriangle },
  info: { bg: '#dbeafe', fg: '#1e3a8a', ring: '#93c5fd', Icon: Info },
} as const;

export function FlashToast() {
  const [flash, setFlashState] = useState<FlashMessage | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage yalnızca istemcide okunabilir; useState initializer'ında okumak hydration uyuşmazlığı yaratır (sunucu HTML'inde toast yok). Ayrıca `takeFlash` mesajı siler, render sırasında çağrılamaz.
    setFlashState(takeFlash());
  }, []);

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlashState(null), 4000);
    return () => window.clearTimeout(t);
  }, [flash]);

  if (!flash) return null;
  const tone = TONE[flash.tone];
  const { Icon } = tone;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 top-4 z-[100] flex max-w-[380px] items-start gap-2.5 rounded-[12px] px-4 py-3 text-[13px] font-medium shadow-[0_16px_40px_rgba(15,23,42,0.18)]"
      style={{ background: tone.bg, color: tone.fg, boxShadow: `0 0 0 1px ${tone.ring}, 0 16px 40px rgba(15,23,42,0.18)` }}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.5} />
      <span className="min-w-0 flex-1">{flash.message}</span>
      <button
        type="button"
        onClick={() => setFlashState(null)}
        aria-label="Bildirimi kapat"
        className="-mr-1 shrink-0 rounded p-0.5 opacity-60 transition hover:opacity-100"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export default FlashToast;
