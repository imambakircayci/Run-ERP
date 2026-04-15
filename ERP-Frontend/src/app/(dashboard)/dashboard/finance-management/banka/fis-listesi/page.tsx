'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import FinanceFisListesiPanel from '@/components/finance/FinanceFisListesiPanel';

function BankaFisListesiInner() {
  const sp = useSearchParams();
  const bankAccountId = sp.get('bank_account_id')?.trim() ?? '';
  return (
    <FinanceFisListesiPanel
      mode="banka"
      title="Banka fiş listesi"
      description="Banka, banka gideri ve banka ayağı olan virman fiş kayıtları."
      fisGirisHref="/dashboard/fis-giris?context=banka"
      filterBankAccountId={bankAccountId || undefined}
    />
  );
}

export default function BankaFisListesiPage() {
  return (
    <Suspense fallback={<p className="text-sm text-text-muted">Yükleniyor…</p>}>
      <BankaFisListesiInner />
    </Suspense>
  );
}
