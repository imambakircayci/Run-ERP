import { Suspense } from 'react';
import KasaDashboard from '../../KasaDashboard';

export default function FinanceKasaDefterPage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-text-muted">Yükleniyor…</p>}>
      <KasaDashboard />
    </Suspense>
  );
}
