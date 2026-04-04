'use client';

import { Building2, Users, CheckCircle, TrendingUp, ArrowUpRight, Sparkles, ShieldCheck } from 'lucide-react';
import Card from '@/components/ui/Card';
import { useAuthStore } from '@/features/auth/store/authStore';

const stats = [
  { label: 'Aktif Kullanıcılar', value: '—', icon: Users, color: 'text-primary bg-primary-soft' },
  { label: 'Tamamlanan Görevler', value: '—', icon: CheckCircle, color: 'text-success bg-success/10' },
  { label: 'Devam Eden Projeler', value: '—', icon: TrendingUp, color: 'text-warning bg-warning/10' },
  { label: 'Departmanlar', value: '—', icon: Building2, color: 'text-primary bg-primary-soft' },
];

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);

  return (
    <div className="space-y-8 max-w-7xl">
      <section className="page-banner rounded-[2rem] p-6 text-white sm:p-8">
        <div className="relative z-10 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/16 bg-white/10 px-3 py-1 text-xs font-medium text-white/74">
              <Sparkles className="h-3.5 w-3.5" />
              Yönetim özeti
            </span>
            <div>
              <h1 className="text-3xl font-semibold tracking-tight">
                Hoş geldiniz{user ? `, ${user.full_name}` : ''}
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-white/74 sm:text-base">
                İşletmenizin genel durumuna buradan göz atabilir, ekip erişimlerini yönetebilir ve
                günlük operasyonlarınızı tek akıştan takip edebilirsiniz.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-[1.5rem] border border-white/14 bg-white/10 p-5 backdrop-blur">
              <p className="text-xs uppercase tracking-[0.2em] text-white/58">Kurumsal görünüm</p>
              <p className="mt-3 text-xl font-semibold">Tutarlı marka dili</p>
              <p className="mt-2 text-sm text-white/72">Logo, renk ve yüzey yapısı tüm panellerde eşleşir.</p>
            </div>
            <div className="rounded-[1.5rem] border border-white/14 bg-white/10 p-5 backdrop-blur">
              <div className="flex items-center gap-2 text-white/74">
                <ShieldCheck className="h-4 w-4 text-primary-glow" />
                Güvenli kullanım
              </div>
              <p className="mt-3 text-xl font-semibold">Merkezi kullanıcı kontrolü</p>
              <p className="mt-2 text-sm text-white/72">Yetkileri ve erişimleri daha net bir görünümle yönetin.</p>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        {stats.map((stat) => (
          <Card key={stat.label} className="metric-card flex items-center gap-4 rounded-[1.6rem]">
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${stat.color}`}>
              <stat.icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm text-text-body">{stat.label}</p>
              <p className="text-2xl font-bold text-text-heading">{stat.value}</p>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        <Card className="rounded-[1.6rem]">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-text-heading">Son Aktiviteler</h2>
              <p className="mt-1 text-sm text-text-body">Yakındaki işlem ve hareketler bu alanda listelenecek.</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              <ArrowUpRight className="h-4 w-4" />
            </div>
          </div>
          <div className="flex h-48 items-center justify-center rounded-[1.3rem] border border-dashed border-primary/20 bg-primary-soft/25 text-sm text-text-muted">
            Henüz aktivite bulunmuyor.
          </div>
        </Card>

        <Card className="rounded-[1.6rem] p-0">
          <div className="page-banner rounded-[1.6rem] p-6 text-white">
            <div className="relative z-10">
              <p className="text-xs uppercase tracking-[0.2em] text-white/58">Hızlı görünüm</p>
              <h2 className="mt-3 text-2xl font-semibold">Sade, güçlü, profesyonel</h2>
              <p className="mt-3 text-sm leading-6 text-white/74">
                Dashboard yüzeyi karar destek hissi verecek şekilde yeniden tasarlandı. Veri geldikçe aynı
                yapı içinde güçlenerek ilerleyecek.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
