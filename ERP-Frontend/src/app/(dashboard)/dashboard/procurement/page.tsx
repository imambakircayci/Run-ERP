'use client';

import Link from 'next/link';
import {
  ArrowRight,
  ClipboardList,
  ListOrdered,
  PackagePlus,
  ShoppingCart,
  Sparkles,
  Truck,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import {
  PROCUREMENT_INVOICE_VIEW,
  PROCUREMENT_ORDER_VIEW,
  PROCUREMENT_RECEIPT_VIEW,
  PROCUREMENT_REQUEST_VIEW,
  PROCUREMENT_REQUIREMENTS_VIEW,
  PROCUREMENT_SUITE_VIEW,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';

export default function ProcurementHubPage() {
  const { hasAllPermissions } = usePermissions();
  const canSuite = hasAllPermissions([PROCUREMENT_SUITE_VIEW]);

  if (!canSuite) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu bölümü görüntülemek için &quot;Satınalma süreçleri (menü)&quot; yetkisi gerekir. Yönetici panelinde
        izin paketine <code className="rounded bg-slate-100 px-1 text-xs">dashboard.procurement.suite.view</code> ve
        alt modül anahtarlarını ekleyin.
      </div>
    );
  }

  const cards: {
    href: string;
    title: string;
    desc: string;
    icon: typeof ClipboardList;
    can: boolean;
  }[] = [
    {
      href: '/dashboard/procurement/talep',
      title: 'Satınalma talebi',
      desc: 'Talep oluşturma ve onay akışı (yakında).',
      icon: ClipboardList,
      can: hasAllPermissions([PROCUREMENT_REQUEST_VIEW]),
    },
    {
      href: '/dashboard/procurement/satin-alma-siparis',
      title: 'Satınalma siparişi',
      desc: 'SAS oluşturma ve satır kimlikleri.',
      icon: PackagePlus,
      can: hasAllPermissions([PROCUREMENT_ORDER_VIEW]),
    },
    {
      href: '/dashboard/procurement/mal-kabul',
      title: 'Mal kabul',
      desc: 'Taslak ve post (101, MAP).',
      icon: Truck,
      can: hasAllPermissions([PROCUREMENT_RECEIPT_VIEW]),
    },
    {
      href: '/dashboard/procurement/fatura',
      title: 'Fatura girişi',
      desc: 'Satınalma faturası kaydı (yakında).',
      icon: ClipboardList,
      can: hasAllPermissions([PROCUREMENT_INVOICE_VIEW]),
    },
    {
      href: '/dashboard/procurement/ihtiyac-planlamasi',
      title: 'İhtiyaç planlaması',
      desc: 'MRP / ihtiyaç önerileri (yakında).',
      icon: ListOrdered,
      can: hasAllPermissions([PROCUREMENT_REQUIREMENTS_VIEW]),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="page-banner rounded-[1.4rem] p-4 text-white sm:p-5">
        <div className="relative z-10 flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
              <Sparkles className="h-3.5 w-3.5" />
              Satınalma süreçleri
            </div>
            <p className="max-w-2xl text-sm leading-6 text-white/82">
              Talep, sipariş, mal kabul ve fatura adımlarına buradan geçin. Bazı ekranlar geliştirme aşamasındadır.
            </p>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
            <ShoppingCart className="h-5 w-5" aria-hidden />
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {cards
          .filter((c) => c.can)
          .map((c) => (
            <Card
              key={c.href}
              className="rounded-2xl border-slate-200/90 p-6 transition hover:border-sky-200 hover:shadow-md"
            >
              <div className="flex items-start gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-900">
                  <c.icon className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold text-slate-900">{c.title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{c.desc}</p>
                  <Link
                    href={c.href}
                    className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-sky-900 hover:text-sky-950"
                  >
                    Git
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </Card>
          ))}
      </div>
      {cards.every((c) => !c.can) && (
        <p className="text-sm text-text-muted">
          Alt modül yetkileriniz tanımlı değil. Lisans paketinde talep / fatura / ihtiyaç / SAS / mal kabul izinlerini
          etkinleştirin.
        </p>
      )}
    </div>
  );
}
