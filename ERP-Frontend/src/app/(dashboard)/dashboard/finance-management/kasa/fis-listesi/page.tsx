'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import FinanceFisListesiPanel from '@/components/finance/FinanceFisListesiPanel';

function KasaFisListesiInner() {
  const sp = useSearchParams();
  const cashJournalId = sp.get('cash_journal_id')?.trim() ?? '';
  return (
    <FinanceFisListesiPanel
      mode="kasa"
      title="Kasa fiş listesi"
      description="Kasa, kasa gideri ve kasa ayağı olan virman fiş kayıtları."
      fisGirisHref="/dashboard/fis-giris?context=kasa"
      filterCashJournalId={cashJournalId || undefined}
    />
  );
}

export default function KasaFisListesiPage() {
  return (
    <Suspense fallback={<p className="text-sm text-text-muted">Yükleniyor…</p>}>
      <KasaFisListesiInner />
    </Suspense>
  );
}
