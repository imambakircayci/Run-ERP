'use client';

/**
 * Cari Düzenleme — paylaşılan PartnerEditorForm'u edit modunda çağırır.
 * Önceki "PartnerCariForm" eski tasarımı kaldırıldı; HTML mock'a göre tasarlanan
 * yeni form (Yeni Cari ile aynı düzen) burada da kullanılır.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Loader2 } from 'lucide-react';
import PartnerEditorForm from '@/components/partners/PartnerEditorForm';
import { getPartner } from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';

export default function CariDuzenlePage() {
  const params = useParams();
  const id = typeof params?.id === 'string' ? params.id : '';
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
      <div className="page-enter flex h-[60vh] items-center justify-center text-[13px] text-[color:var(--ink-3)]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cari yükleniyor…
      </div>
    );
  }

  if (loadError || !partner) {
    return (
      <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
        <Link
          href="/dashboard/cari"
          className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
        >
          <ArrowLeft size={14} /> Cari listesine dön
        </Link>
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {loadError || 'Kayıt bulunamadı.'}
        </div>
      </div>
    );
  }

  return <PartnerEditorForm mode="edit" initialPartner={partner} />;
}
