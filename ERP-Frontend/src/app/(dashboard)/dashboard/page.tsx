'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BriefcaseBusiness,
  ContactRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCog,
  Users,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { CARI_VIEW, getQuickActionRoutes } from '@/features/authorization/permissionRegistry';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { usePermissions } from '@/features/authorization/usePermissions';
import { useAuthStore } from '@/features/auth/store/authStore';
import { getPartners } from '@/features/partners/services/partnerApi';
import { getCurrentTenantSummary } from '@/features/tenant/services/tenantApi';
import type { TenantCurrentSummary } from '@/types';

type DashboardData = {
  tenantSummary: TenantCurrentSummary | null;
  totalPartners: number | null;
  activePartners: number | null;
  passivePartners: number | null;
};

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const catalogRoutes = useAuthorizationStore((state) => state.catalog?.routes);
  const { hasAllPermissions } = usePermissions();
  const quickActionRoutes = useMemo(() => getQuickActionRoutes(catalogRoutes), [catalogRoutes]);
  const [loading, setLoading] = useState(true);
  const [dashboardData, setDashboardData] = useState<DashboardData>({
    tenantSummary: null,
    totalPartners: null,
    activePartners: null,
    passivePartners: null,
  });

  const canViewCari = hasAllPermissions([CARI_VIEW]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);

    const [tenantResult, partnersResult] = await Promise.allSettled([
      getCurrentTenantSummary(),
      canViewCari ? getPartners() : Promise.resolve([]),
    ]);

    const tenantSummary = tenantResult.status === 'fulfilled' ? tenantResult.value : null;
    const partners = partnersResult.status === 'fulfilled' ? partnersResult.value : [];

    setDashboardData({
      tenantSummary,
      totalPartners: canViewCari ? partners.length : null,
      activePartners: canViewCari ? partners.filter((item) => item.status === 'ACTIVE').length : null,
      passivePartners: canViewCari ? partners.filter((item) => item.status === 'PASSIVE').length : null,
    });

    setLoading(false);
  }, [canViewCari]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDashboard();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loadDashboard]);

  const tenantSummary = dashboardData.tenantSummary;
  const seatUsageRate = tenantSummary && tenantSummary.seat_limit > 0
    ? Math.min(Math.round((tenantSummary.active_user_count / tenantSummary.seat_limit) * 100), 100)
    : 0;

  const statCards = [
    {
      label: 'Toplam kullanıcı hakkı',
      value: tenantSummary?.seat_limit ?? null,
      icon: ShieldCheck,
      color: 'bg-primary-soft text-primary',
    },
    {
      label: 'Aktif kullanıcı',
      value: tenantSummary?.active_user_count ?? null,
      icon: Users,
      color: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'Pasif kullanıcı',
      value: tenantSummary?.passive_user_count ?? null,
      icon: UserCog,
      color: 'bg-slate-100 text-slate-700',
    },
    {
      label: 'Toplam cari',
      value: dashboardData.totalPartners,
      icon: BriefcaseBusiness,
      color: 'bg-amber-50 text-amber-700',
    },
  ];

  const recommendations = useMemo(() => {
    const items: string[] = [];

    if (tenantSummary) {
      if (tenantSummary.remaining_seats === 0) {
        items.push('Aktif kullanıcı hakkı dolu. Yeni kullanıcı açmadan önce pasif hesapları gözden geçirin.');
      } else if (tenantSummary.remaining_seats <= 2) {
        items.push(`Kalan kullanıcı hakkı ${tenantSummary.remaining_seats}. Ekip büyümesi için limit planlaması yapın.`);
      }
      if (tenantSummary.passive_user_count > 0) {
        items.push(`${tenantSummary.passive_user_count} pasif kullanıcı hesabı bulunuyor. Gerekli olanları tekrar aktifleştirebilirsiniz.`);
      }
    }

    if (dashboardData.activePartners !== null && dashboardData.activePartners === 0) {
      items.push('Operasyon akışını başlatmak için ilk aktif cari kaydınızı oluşturun.');
    }
    if (dashboardData.passivePartners !== null && dashboardData.passivePartners > 0) {
      items.push(`${dashboardData.passivePartners} pasif cari kaydını değerlendirip yeniden kullanıma alabilirsiniz.`);
    }
    if (items.length === 0) {
      items.push('Kullanıcı hakları ve cari kayıtları dengeli görünüyor. Mevcut operasyon düzeni sağlıklı ilerliyor.');
      items.push('Hızlı işlemler alanından günlük operasyon adımlarına doğrudan ulaşabilirsiniz.');
    }

    return items;
  }, [dashboardData.activePartners, dashboardData.passivePartners, tenantSummary]);

  const quickActions = quickActionRoutes.filter((route) => hasAllPermissions(route.required));

  return (
    <div className="max-w-7xl space-y-8">
      <section className="page-banner rounded-[2rem] p-6 text-white sm:p-8">
        <div className="relative z-10 grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/16 bg-white/10 px-3 py-1 text-xs font-medium text-white/80">
              <Sparkles className="h-3.5 w-3.5" />
              Güncel özet
            </span>
            <div>
              <h1 className="text-3xl font-semibold tracking-tight">
                Hos geldiniz{user ? `, ${user.full_name}` : ''}
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-white/82 sm:text-base">
                Günlük durumu ve öne çıkan bilgileri tek bakışta izleyin.
              </p>
            </div>
          </div>

          <div className="rounded-[1.7rem] border border-white/14 bg-white/10 p-5 backdrop-blur">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-white/58">Kullanici kapasitesi</p>
                <p className="mt-2 text-3xl font-semibold text-white">
                  {loading ? '…' : tenantSummary ? `%${seatUsageRate}` : '—'}
                </p>
              </div>
              <Button type="button" variant="secondary" onClick={() => void loadDashboard()} disabled={loading}>
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                Yenile
              </Button>
            </div>

            <div className="mt-5 h-3 rounded-full bg-white/15">
              <div
                className="h-3 rounded-full bg-white transition-all"
                style={{ width: `${seatUsageRate}%` }}
              />
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-white/10 bg-white/10 px-4 py-3">
                <p className="text-xs text-white/65">Aktif</p>
                <p className="mt-1 text-xl font-semibold text-white">
                  {loading ? '…' : tenantSummary?.active_user_count ?? '—'}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/10 px-4 py-3">
                <p className="text-xs text-white/65">Pasif</p>
                <p className="mt-1 text-xl font-semibold text-white">
                  {loading ? '…' : tenantSummary?.passive_user_count ?? '—'}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/10 px-4 py-3">
                <p className="text-xs text-white/65">Kalan hak</p>
                <p className="mt-1 text-xl font-semibold text-white">
                  {loading ? '…' : tenantSummary?.remaining_seats ?? '—'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((stat) => (
          <Card key={stat.label} className="metric-card flex items-center gap-4 rounded-[1.6rem]">
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${stat.color}`}>
              <stat.icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm text-text-body">{stat.label}</p>
              <p className="text-2xl font-bold text-text-heading">{loading ? '…' : stat.value ?? '—'}</p>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
        <Card className="rounded-[1.6rem]">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-text-heading">Yonetim notlari</h2>
              <p className="mt-1 text-sm text-text-body">
                Mevcut kullanici kapasitesi ve cari durumuna gore olusturulan operasyon onerileri.
              </p>
            </div>
            <span className="rounded-2xl bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
              Canli veri
            </span>
          </div>

          <div className="space-y-3">
            {recommendations.map((item) => (
              <div
                key={item}
                className="rounded-[1.3rem] border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm text-text-body"
              >
                {item}
              </div>
            ))}
          </div>
        </Card>

        <Card className="rounded-[1.6rem]">
          <div className="mb-5">
            <h2 className="text-lg font-semibold text-text-heading">Operasyon dengesi</h2>
            <p className="mt-1 text-sm text-text-body">
              Kullanici ve cari dagilimini tek alanda izleyin.
            </p>
          </div>

          <div className="space-y-4">
            <div className="rounded-[1.35rem] border border-border bg-slate-50/70 p-4">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-text-heading">Kullanici kullanim orani</p>
                <p className="text-sm font-semibold text-primary">{loading ? '…' : `%${seatUsageRate}`}</p>
              </div>
              <div className="h-2.5 rounded-full bg-slate-200">
                <div className="h-2.5 rounded-full bg-primary transition-all" style={{ width: `${seatUsageRate}%` }} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-[1.35rem] border border-emerald-100 bg-emerald-50/70 p-4">
                <p className="text-sm font-semibold text-emerald-800">Aktif cari</p>
                <p className="mt-2 text-2xl font-semibold text-emerald-900">
                  {loading ? '…' : dashboardData.activePartners ?? '—'}
                </p>
              </div>
              <div className="rounded-[1.35rem] border border-slate-200 bg-slate-50/80 p-4">
                <p className="text-sm font-semibold text-slate-800">Pasif cari</p>
                <p className="mt-2 text-2xl font-semibold text-slate-900">
                  {loading ? '…' : dashboardData.passivePartners ?? '—'}
                </p>
              </div>
            </div>

            {!canViewCari && (
              <div className="rounded-[1.3rem] border border-dashed border-border bg-slate-50 px-4 py-4 text-sm text-text-body">
                Bu alanda gösterilecek bilgi bulunmuyor.
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card className="rounded-[1.6rem]">
        <div className="mb-5">
          <h2 className="text-lg font-semibold text-text-heading">Hizli islemler</h2>
          <p className="mt-1 text-sm text-text-body">
            Siklikla kullanilan yonetim adimlarina dogrudan gecin.
          </p>
        </div>

        <div className="grid gap-3 lg:grid-cols-3">
          {quickActions.length > 0 ? (
            quickActions.map((route) => (
              <Link
                key={route.id}
                href={route.href}
                className="flex items-center justify-between rounded-[1.3rem] border border-border bg-white px-4 py-4 transition hover:border-primary/20 hover:bg-primary-soft/20"
              >
                <div>
                  <p className="font-semibold text-text-heading">{route.quickActionTitle ?? route.label}</p>
                  <p className="mt-1 text-sm text-text-body">
                    {route.quickActionDescription ?? route.label}
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 text-primary" />
              </Link>
            ))
          ) : (
            <div className="rounded-[1.3rem] border border-dashed border-border bg-slate-50 px-4 py-4 text-sm text-text-body">
              Bu hesap icin gosterilecek hizli islem bulunmuyor.
            </div>
          )}
        </div>

        <div className="mt-4 rounded-[1.3rem] border border-dashed border-border bg-slate-50/70 px-4 py-4 text-sm text-text-body">
          <div className="flex items-center gap-2 font-medium text-text-heading">
            <ContactRound className="h-4 w-4 text-primary" />
            Günlük işlemlere buradan hızlıca ulaşabilirsiniz.
          </div>
        </div>
      </Card>
    </div>
  );
}
