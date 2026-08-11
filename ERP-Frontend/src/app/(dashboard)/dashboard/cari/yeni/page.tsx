'use client';

/**
 * Yeni Cari — paylaşılan PartnerEditorForm'u create modunda çağırır.
 *
 * Önceden bu sayfa PartnerEditorForm'un neredeyse birebir kopyası olan
 * ~970 satırlık ayrı bir form içeriyordu. İki kopyanın zamanla ayrışması
 * "yeni carida çalışan doğrulama düzenlemede yok" tipindeki hataların
 * kaynağıydı; tek kaynağa indirildi.
 *
 * Gelen e-Fatura entegrasyonu: `?einvoice=<uuid>` ile açıldığında faturadaki
 * tedarikçi bilgileri (ünvan, VKN, vergi dairesi, adres, iletişim) forma
 * otomatik doldurulur ve kayıt sonrası eşleştirme ekranına geri dönülür.
 *
 * Düzenleme sayfası: cari/duzenle/[id]/page.tsx → mode="edit"
 */

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import PartnerEditorForm, { type PartnerCreatePrefill } from '@/components/partners/PartnerEditorForm';
import { fetchSupplierPrefill } from '@/features/e-belge/services/ebelgeApi';

function YeniCariInner() {
  const params = useSearchParams();
  const router = useRouter();
  const einvoiceUuid = params.get('einvoice');

  const [prefill, setPrefill] = useState<PartnerCreatePrefill | null>(null);
  const [loading, setLoading] = useState(Boolean(einvoiceUuid));

  useEffect(() => {
    if (!einvoiceUuid) return;
    let cancelled = false;
    setLoading(true);
    fetchSupplierPrefill(einvoiceUuid)
      .then((p) => {
        if (cancelled) return;
        const s = p.suggested;
        if (!s) { setPrefill(null); return; }
        const taxId = (s.tax_id ?? '').trim();
        const isPerson = taxId.length === 11;
        const title = (s.legal_name || `${s.first_name ?? ''} ${s.last_name ?? ''}`).trim();
        setPrefill({
          type: 'tedarikci',
          title,
          tax: isPerson ? '' : taxId,
          tc: isPerson ? taxId : '',
          taxOffice: isPerson ? '' : (s.tax_office ?? ''),
          eInvoice: true,
          phone: s.phone1 ?? '',
          email: s.email1 ?? '',
          country: s.address.country || 'TR',
          city: s.address.city || '',
          district: s.address.district ?? '',
          postalCode: s.address.postal_code ?? '',
          address: s.address.line1 ?? '',
        });
      })
      .catch(() => setPrefill(null))
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [einvoiceUuid]);

  const onCreated = useMemo(() => {
    if (!einvoiceUuid) return undefined;
    return () => router.push(`/dashboard/e-belge/gelen?match=${einvoiceUuid}`);
  }, [einvoiceUuid, router]);

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Faturadaki tedarikçi bilgileri yükleniyor…
      </div>
    );
  }

  return (
    <PartnerEditorForm
      mode="create"
      initialCreateForm={prefill ?? undefined}
      onCreated={onCreated}
      relaxTaxChecksum={Boolean(einvoiceUuid)}
    />
  );
}

export default function YeniCariPage() {
  return (
    <Suspense fallback={null}>
      <YeniCariInner />
    </Suspense>
  );
}
