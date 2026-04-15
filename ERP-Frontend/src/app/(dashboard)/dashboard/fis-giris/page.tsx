'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import FisGirisForm from '@/components/finance/FisGirisForm';

/**
 * Tek fiş ekranı — kanonik URL: /dashboard/fis-giris
 * ?context=cari | kasa | banka | virman (yoksa kasa)
 * ?entry_id=UUID — fiş listesinden görüntüleme (bağlam fiş türünden çıkarılır)
 * Aynı düzen; sekme / menüden gelen bağlama göre yalnızca alanlar değişir.
 */
const ALLOWED_CTX = new Set(['cari', 'kasa', 'banka', 'virman']);

function FisGirisInner() {
  const sp = useSearchParams();
  const entryId = sp.get('entry_id');
  const raw = sp.get('context')?.trim().toLowerCase() ?? '';
  const entryContext = ALLOWED_CTX.has(raw) ? raw : 'kasa';
  const partnerId = sp.get('partner_id');
  const cashJournalId = sp.get('cash_journal_id');
  const bankAccountId = sp.get('bank_account_id');
  return (
    <FisGirisForm
      key={`${entryContext}:${entryId ?? ''}:${partnerId ?? ''}:${cashJournalId ?? ''}:${bankAccountId ?? ''}`}
      searchContext={entryContext}
      initialEntryId={entryId}
      initialPartnerId={partnerId}
      initialCashJournalId={cashJournalId}
      initialBankAccountId={bankAccountId}
    />
  );
}

export default function FisGirisPage() {
  return (
    <Suspense fallback={<p className="text-sm text-text-muted">Yükleniyor…</p>}>
      <FisGirisInner />
    </Suspense>
  );
}
