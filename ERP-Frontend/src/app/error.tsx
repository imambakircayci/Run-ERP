'use client';

// Error boundary'ler Client Component olmak zorundadır (Next.js error.js sözleşmesi).
// DİKKAT: bu Next sürümünde kurtarma prop'u `reset` değil `unstable_retry`.

import { useEffect } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

import { reportClientError } from '@/features/support/services/clientErrorReporter';

export default function RouteError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    // Hata sunucuya bildirilir → destek portalında kullanıcının o anki aktivitesiyle
    // aynı zaman çizelgesinde görünür.
    reportClientError({
      error,
      component: 'route-error-boundary',
      extra: error.digest ? { digest: error.digest } : undefined,
    });
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-soft">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-error/10">
          <AlertTriangle className="h-6 w-6 text-error" />
        </div>

        <h2 className="text-lg font-semibold text-text-heading">Bir şeyler ters gitti</h2>
        <p className="mt-2 text-sm text-text-body">
          Bu ekran yüklenirken beklenmeyen bir hata oluştu. Hata destek ekibine otomatik
          olarak iletildi.
        </p>

        {error.digest ? (
          <p className="mt-4 text-xs text-text-muted">
            Destek kodu: <span className="font-mono">{error.digest}</span>
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => unstable_retry()}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition hover:bg-primary-hover"
        >
          <RotateCcw className="h-4 w-4" />
          Tekrar dene
        </button>
      </div>
    </div>
  );
}
