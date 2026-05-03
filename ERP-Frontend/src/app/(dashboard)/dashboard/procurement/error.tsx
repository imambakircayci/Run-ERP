'use client';

import { useEffect } from 'react';

/**
 * Satın alma süreçlerinde yakalanmayan render hatalarını gösterir.
 * Next’in siyah “This page couldn’t load” ekranı yerine gerçek sebebi görmek için.
 */
export default function ProcurementSegmentError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[procurement/error]', error);
  }, [error]);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 bg-gradient-to-b from-slate-100/95 via-white to-sky-50/35 p-6 text-center">
      <div className="max-w-lg rounded-2xl border border-rose-200/80 bg-white/95 px-6 py-5 shadow-sm">
        <p className="text-base font-semibold text-slate-900">Satın alma sayfası yüklenemedi</p>
        <p className="mt-2 text-xs text-slate-600">
          Gördüğünüz açıklama, hatayı tanımlamak için sistem tarafından üretilmiştir. Sayfayı yenileyip tekrar deneyin;
          sorun sürerse mesajı birlikte ekran görüntüsüyle BT veya destek biriminize iletiniz.
        </p>
        {error.digest ? (
          <p className="mt-3 font-mono text-[11px] text-slate-500">Digest: {error.digest}</p>
        ) : null}
        <pre className="mt-3 max-h-48 overflow-auto rounded-lg bg-slate-50 p-3 text-left text-[11px] text-rose-900 whitespace-pre-wrap break-words">
          {error.message || String(error)}
        </pre>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:opacity-95"
            onClick={() => reset()}
          >
            Tekrar dene
          </button>
        </div>
      </div>
    </div>
  );
}
