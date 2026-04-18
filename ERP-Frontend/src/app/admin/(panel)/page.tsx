'use client';

import Link from 'next/link';
import { Building2, Settings2, Sparkles } from 'lucide-react';
import Card from '@/components/ui/Card';

export default function AdminHomePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Sparkles className="h-3.5 w-3.5" />
              Sistem yönetimi
            </span>
            <h1 className="text-2xl font-semibold tracking-tight">Admin paneli</h1>
            <p className="max-w-xl text-sm font-medium leading-relaxed text-white/90">
              Şirket kayıtları doğrudan tamamlanır. Buradan şirketleri ve genel uyarlamaları yönetebilirsiniz.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/admin/companies">
          <Card className="h-full rounded-2xl border-slate-200/90 p-5 transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-sm">
            <div className="flex items-center gap-3">
              <Building2 className="h-8 w-8 text-primary" />
              <div>
                <h2 className="text-lg font-semibold text-text-heading">Şirketler</h2>
                <p className="text-sm text-text-body">Tenant listesi ve özet</p>
              </div>
            </div>
          </Card>
        </Link>
        <Link href="/admin/settings/partner-code">
          <Card className="h-full rounded-2xl border-slate-200/90 p-5 transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-sm">
            <div className="flex items-center gap-3">
              <Settings2 className="h-8 w-8 text-primary" />
              <div>
                <h2 className="text-lg font-semibold text-text-heading">Uyarlamalar</h2>
                <p className="text-sm text-text-body">Partner, banka, kurlar</p>
              </div>
            </div>
          </Card>
        </Link>
      </div>
    </div>
  );
}
