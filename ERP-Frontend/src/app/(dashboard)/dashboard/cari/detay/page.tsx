'use client';

/**
 * Cari Detayı — sidebar tıklamasında ilk cariye otomatik yönlendir.
 *
 * Tasarım: HTML mock'ta "Cari Detayı" doğrudan tam detay ekranını açar.
 * Burada en eski kayıtlı cariye yönlendiriyoruz; cari yoksa CTA gösterilir.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ContactRound, Loader2, Plus } from 'lucide-react';
import { getPartners } from '@/features/partners/services/partnerApi';

export default function CariDetayLandingPage() {
  const router = useRouter();
  const [empty, setEmpty] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let cancelled = false;
    getPartners()
      .then((list) => {
        if (cancelled) return;
        const first = list[0];
        if (first) {
          router.replace(`/dashboard/cari/goruntule/${first.id}`);
        } else {
          setEmpty(true);
        }
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        const ax = e as { response?: { data?: { detail?: string; message?: string } } };
        setErr(ax.response?.data?.detail || ax.response?.data?.message || 'Cariler yüklenemedi.');
      });
    return () => { cancelled = true; };
  }, [router]);

  if (err) {
    return (
      <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
        <Link
          href="/dashboard/cari"
          className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
        >
          <ArrowLeft size={14} /> Cari listesine dön
        </Link>
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">{err}</div>
      </div>
    );
  }

  if (empty) {
    return (
      <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
        <Link
          href="/dashboard/cari"
          className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
        >
          <ArrowLeft size={14} /> Cari listesine dön
        </Link>
        <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
          <div className="relative z-[1]">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">Cari Yönetimi</div>
            <h1 className="mt-1.5 flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <ContactRound className="h-7 w-7 opacity-80" /> Cari detayı
            </h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Henüz cari kaydı yok. Detay görüntüleyebilmek için önce bir cari oluşturun.
            </p>
          </div>
        </div>
        <div className="surface-panel flex flex-col items-center gap-3 rounded-[14px] px-6 py-12 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-[14px] bg-[color:var(--neutral-soft,#f1f5f9)] text-[color:var(--ink-4)]">
            <ContactRound className="h-7 w-7" />
          </div>
          <div className="text-[15px] font-semibold text-[color:var(--ink)]">Kayıtlı cari yok</div>
          <p className="max-w-md text-[13px] text-[color:var(--ink-3)]">
            Cari detay ekranı, kayıtlı bir cariye bağlanır. Yeni bir cari oluşturarak başlayın.
          </p>
          <Link
            href="/dashboard/cari/yeni"
            className="mt-1 inline-flex h-10 items-center gap-2 rounded-[11px] bg-gradient-to-r from-primary to-[#0a3f8e] px-4 text-[13px] font-semibold text-white shadow-[0_10px_22px_rgba(0,102,204,0.30)] transition hover:-translate-y-px"
          >
            <Plus className="h-3.5 w-3.5" /> Yeni Cari Oluştur
          </Link>
        </div>
      </div>
    );
  }

  /** Redirect yükleniyor — kullanıcı bir flash görmemeli için minimal loader. */
  return (
    <div className="page-enter flex h-[60vh] items-center justify-center text-[color:var(--ink-3)]">
      <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cari detayı yükleniyor…
    </div>
  );
}
