'use client';

import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';

import type { ActiveSupportSession } from '@/types';

/**
 * Destek oturumu bandı — tenant arayüzünün en üstünde, her ekranda görünür.
 *
 * "Onaysız erişim + tam şeffaflık" kararının görünür yüzü: admin izin istemeden
 * bağlanabilir, ama bağlantı asla gizli değildir. Bandı gören iki taraf da vardır:
 * destek personeli (kendi sekmesinde) ve — aynı anda oturumu açıksa — kullanıcının
 * kendisi (bkz. GET /api/v1/support-sessions).
 */

function remainingLabel(expiresAt: string, now: number): string {
  const diffMs = new Date(expiresAt).getTime() - now;
  if (Number.isNaN(diffMs) || diffMs <= 0) return 'süresi doldu';

  const totalSeconds = Math.floor(diffMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export default function SupportSessionBanner({
  session,
  onEnd,
}: {
  session: ActiveSupportSession;
  onEnd?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = remainingLabel(session.expires_at, now);

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-[12.5px] font-medium text-white"
      style={{ background: 'linear-gradient(90deg, #b91c1c, #dc2626)' }}
    >
      <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
      <span className="font-semibold uppercase tracking-wide">Destek oturumu</span>
      <span className="opacity-90">
        <span className="font-mono">{session.admin_email}</span> olarak bağlısınız
      </span>
      <span className="opacity-75">· Sebep: {session.reason}</span>
      <span className="ml-auto flex items-center gap-3">
        <span className="font-mono opacity-90">Kalan {remaining}</span>
        {onEnd ? (
          <button
            type="button"
            onClick={onEnd}
            className="rounded-md border border-white/40 px-2.5 py-1 text-[11.5px] font-semibold transition hover:bg-white/15"
          >
            Oturumu bitir
          </button>
        ) : null}
      </span>
    </div>
  );
}
