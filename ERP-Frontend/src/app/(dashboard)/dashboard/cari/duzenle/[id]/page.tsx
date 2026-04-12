'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PartnerCariForm } from '@/features/partners/PartnerCariForm';
import { VOUCHER_ENTRY_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getPartner } from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';

export default function CariDuzenlePage() {
  const { hasAllPermissions } = usePermissions();
  const canFinanceFis = hasAllPermissions([VOUCHER_ENTRY_VIEW]);
  const params = useParams();
  const id = typeof params.id === 'string' ? params.id : '';
  const [partner, setPartner] = useState<PartnerResponse | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) {
      setLoading(false);
      setLoadError('Geçersiz adres.');
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError('');
      try {
        const p = await getPartner(id);
        if (!cancelled) setPartner(p);
      } catch {
        if (!cancelled) {
          setLoadError('Cari yüklenemedi.');
          setPartner(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-600">
        Yükleniyor…
      </div>
    );
  }

  if (loadError || !partner) {
    return (
      <div className="space-y-4">
        <p className="text-error">{loadError || 'Kayıt bulunamadı.'}</p>
        <Link href="/dashboard/cari/liste" className="font-semibold text-emerald-800 hover:underline">
          Listeye dön
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {canFinanceFis && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Link
            href={`/dashboard/fis-giris?context=cari&partner_id=${encodeURIComponent(id)}`}
            className="text-sm font-semibold text-primary hover:underline"
          >
            Finans fişi oluştur (cari)
          </Link>
        </div>
      )}
      <PartnerCariForm mode="edit" partnerId={id} initialPartner={partner} />
    </div>
  );
}
