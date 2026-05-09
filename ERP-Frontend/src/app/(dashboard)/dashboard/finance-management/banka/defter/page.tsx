import { Suspense } from 'react';
import BankaDashboard from '../../BankaDashboard';

export default function FinanceBankaDefterPage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-text-muted">Yükleniyor…</p>}>
      <BankaDashboard />
    </Suspense>
  );
}
