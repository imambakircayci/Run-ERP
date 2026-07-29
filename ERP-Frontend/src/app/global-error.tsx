'use client';

// Kök layout'un kendisi patladığında devreye girer; bu dosya kök layout'un YERİNE
// render edildiği için kendi <html>/<body> etiketlerini içermek ZORUNDADIR.
// Global stiller de burada yüklenmez → sunum satır içi (inline) tutulur.

import { useEffect } from 'react';

import { reportClientError } from '@/features/support/services/clientErrorReporter';

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    reportClientError({ error, component: 'global-error-boundary' });
  }, [error]);

  return (
    <html lang="tr">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
          background: '#f5f7fa',
          color: '#334155',
        }}
      >
        <div
          style={{
            maxWidth: 420,
            padding: 32,
            borderRadius: 16,
            background: '#ffffff',
            border: '1px solid rgba(15, 45, 98, 0.14)',
            textAlign: 'center',
          }}
        >
          <h2 style={{ margin: 0, fontSize: 18, color: '#0a1628' }}>Uygulama açılamadı</h2>
          <p style={{ marginTop: 8, fontSize: 14 }}>
            Beklenmeyen bir hata oluştu. Hata destek ekibine iletildi.
          </p>
          {error.digest ? (
            <p style={{ marginTop: 16, fontSize: 12, color: '#64748b' }}>
              Destek kodu: <span style={{ fontFamily: 'monospace' }}>{error.digest}</span>
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => unstable_retry()}
            style={{
              marginTop: 24,
              padding: '8px 16px',
              borderRadius: 8,
              border: 'none',
              background: '#0066cc',
              color: '#ffffff',
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            Tekrar dene
          </button>
        </div>
      </body>
    </html>
  );
}
