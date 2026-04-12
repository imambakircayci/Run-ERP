'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BriefcaseBusiness,
  ContactRound,
  KeyRound,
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
  const loadCatalog = useAuthorizationStore((s) => s.loadCatalog);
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

  const refreshDashboard = useCallback(async () => {
    await Promise.all([
      loadDashboard(),
      loadCatalog(true).catch(() => undefined),
    ]);
  }, [loadDashboard, loadCatalog]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDashboard();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loadDashboard]);

  const tenantSummary = dashboardData.tenantSummary;
  const statCards = [
    {
      label: 'Aktif sözleşme',
      value: tenantSummary?.license_package_name ?? null,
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
      if (tenantSummary.license_end_at) {
        items.push(`Lisans sözleşmesi ${new Date(tenantSummary.license_end_at).toLocaleDateString('tr-TR')} tarihine kadar aktif.`);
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
                Hoş geldiniz{user ? `, ${user.full_name}` : ''}
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-white/82 sm:text-base">
                Günlük durumu ve öne çıkan bilgileri tek bakışta izleyin.
              </p>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-[1.7rem] border border-white/14 bg-white/10 p-5 backdrop-blur">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-white/58">Lisans</p>
              <p className="mt-2 line-clamp-2 text-lg font-semibold leading-snug text-white">
                {loading ? '…' : tenantSummary?.license_package_name ?? '—'}
              </p>
              {tenantSummary?.license_end_at && (
                <p className="mt-2 text-sm text-white/75">
                  Bitiş: {new Date(tenantSummary.license_end_at).toLocaleDateString('tr-TR')}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" onClick={() => void refreshDashboard()} disabled={loading}>
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                Yenile
              </Button>
              <Link
                href="/dashboard/license/management"
                className="inline-flex h-10 flex-1 items-center justify-center rounded-xl border border-white/25 bg-white/90 px-4 text-sm font-semibold text-primary shadow-sm transition hover:bg-white min-[380px]:flex-none"
              >
                <KeyRound className="mr-2 h-4 w-4" />
                Lisans yönetimi
              </Link>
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
              <h2 className="text-lg font-semibold text-text-heading">Yönetim notları</h2>
              <p className="mt-1 text-sm text-text-body">
                Mevcut kullanıcı kapasitesi ve cari durumuna göre oluşturulan operasyon önerileri.
              </p>
            </div>
            <span className="rounded-2xl bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
              Canlı veri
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
              Kullanıcı ve cari dağılımını tek alanda izleyin.
            </p>
          </div>

          <div className="space-y-4">
            <div className="rounded-[1.35rem] border border-border bg-slate-50/70 p-4">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-text-heading">Kullanıcı dağılımı</p>
                <p className="text-sm font-semibold text-primary">{loading ? '…' : `${tenantSummary?.active_user_count ?? 0} aktif`}</p>
              </div>
              <div className="h-2.5 rounded-full bg-slate-200">
                <div className="h-2.5 rounded-full bg-primary transition-all" style={{ width: `${Math.min(((tenantSummary?.active_user_count ?? 0) / Math.max((tenantSummary?.total_user_count ?? 1), 1)) * 100, 100)}%` }} />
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
          <h2 className="text-lg font-semibold text-text-heading">Hızlı işlemler</h2>
          <p className="mt-1 text-sm text-text-body">
            Sık kullanılan yönetim adımlarına doğrudan geçin.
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
              Bu hesap için gösterilecek hızlı işlem bulunmuyor.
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
