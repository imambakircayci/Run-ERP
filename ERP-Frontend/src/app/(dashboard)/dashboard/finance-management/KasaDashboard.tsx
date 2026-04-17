'use client';

import Link from 'next/link';
import { Banknote, ClipboardList, FileSpreadsheet, Landmark, List, Receipt, Settings2, Table } from 'lucide-react';
import Card from '@/components/ui/Card';

/**
 * Kasa hub: sıra menü ile uyumlu — hesaplar, yarat, uyarlamalar, fiş listesi, fiş girişi.
 * Türkçe arayüz: yalnızca cümle başı büyük harf (özellik adları hariç).
 */
export default function KasaDashboard() {
  const tiles = [
    {
      href: '/dashboard/finance-management/kasa/liste',
      label: 'Kasa hesapları',
      desc: 'Defterler, borç/alacak özetleri ve fiş bağlantıları',
      icon: List,
      primary: false,
    },
    {
      href: '/dashboard/finance-management/kasa/tanimlar',
      label: 'Kasa yarat',
      desc: 'Şirket, kasa numarası ve para birimine göre defter',
      icon: Landmark,
      primary: false,
    },
    {
      href: '/dashboard/finance-management/uyarlamalar/kasa',
      label: 'Kasa uyarlamaları',
      desc: 'Para birimi ile muhasebe hesabı eşlemesi',
      icon: Table,
      primary: false,
    },
    {
      href: '/dashboard/finance-management/kasa/fis-listesi',
      label: 'Fiş listesi',
      desc: 'Kasa ve ilgili virman fiş kayıtları',
      icon: ClipboardList,
      primary: false,
    },
    {
      href: '/dashboard/fis-giris?context=kasa',
      label: 'Fiş girişi',
      desc: 'Tahsilat, ödeme ve kasa hareket türleri',
      icon: FileSpreadsheet,
      primary: true,
    },
  ] as const;

  const extra = [
    { href: '/dashboard/finance-management', label: 'Finans özeti', icon: Receipt },
    { href: '/dashboard/fis-giris?context=virman', label: 'Virman fişi', icon: FileSpreadsheet },
  ] as const;

  return (
    <div className="space-y-6">
      <div className="page-banner relative overflow-hidden rounded-[1.5rem] p-5 text-white sm:p-6">
        <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white">
              <Banknote className="h-6 w-6" aria-hidden />
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Kasa</h1>
              <p className="mt-1 max-w-xl text-sm text-white/85">
                Fiş girişinde seçilen kasa defteri, buradaki hesap ve uyarlamalarla uyumlu olmalıdır.
              </p>
            </div>
          </div>
          <Link
            href="/dashboard/finance-management/uyarlamalar/kasa"
            className="inline-flex shrink-0 items-center gap-2 self-start rounded-2xl border border-white/25 bg-white/12 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/18 sm:self-center"
          >
            <Settings2 className="h-4 w-4" aria-hidden />
            Kasa uyarlamaları
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map((t) => {
          const Icon = t.icon;
          return (
            <Link key={t.href} href={t.href} className="group block">
              <Card
                className={`h-full rounded-2xl border-slate-200/90 p-5 transition-shadow hover:shadow-md ${
                  t.primary ? 'border-primary/25 bg-primary-soft/40' : ''
                }`}
              >
                <div className="flex items-start gap-3">
                  <Icon
                    className={`h-5 w-5 shrink-0 ${t.primary ? 'text-primary' : 'text-text-muted'}`}
                    aria-hidden
                  />
                  <div className="min-w-0">
                    <p className="font-semibold text-text-heading group-hover:text-primary">{t.label}</p>
                    <p className="mt-1 text-sm text-text-muted">{t.desc}</p>
                  </div>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2">
        {extra.map((e) => {
          const Icon = e.icon;
          return (
            <Link
              key={e.href}
              href={e.href}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-text-body shadow-sm hover:bg-slate-50"
            >
              <Icon className="h-4 w-4 text-primary" aria-hidden />
              {e.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
