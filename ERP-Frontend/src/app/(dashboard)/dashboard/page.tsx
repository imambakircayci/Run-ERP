'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  KeyRound,
  Layers,
  Package,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  Warehouse,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { useAuthStore } from '@/features/auth/store/authStore';
import { listBoms } from '@/features/bom/services/bomApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import { listPurchaseOrders, listPurchaseReceipts } from '@/features/procurement/services/procurementApi';
import { listBalances, listMovements } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { getCurrentTenantSummary } from '@/features/tenant/services/tenantApi';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import {
  DASHBOARD_HOME_SECTION_KEY,
  buildDashboardHomeShortcutCandidates,
} from '@/features/ui-layout/shortcutCandidates';
import type { TenantCurrentSummary } from '@/types';
import { cn } from '@/utils/cn';

type DashboardSnapshot = {
  tenantSummary: TenantCurrentSummary | null;
  partners: { total: number; active: number; passive: number } | null;
  materialsCount: number | null;
  materialsCapped: boolean;
  stockLinesWithQty: number | null;
  movementsLast7Days: number | null;
  activeBoms: number | null;
  warehouseCount: number | null;
  openPurchaseOrders: number | null;
  draftPurchaseReceipts: number | null;
};

async function safe<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch {
    return null;
  }
}

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const catalogRoutes = useAuthorizationStore((state) => state.catalog?.routes);
  const loadCatalog = useAuthorizationStore((s) => s.loadCatalog);

  const canViewCari = true;
  const canStock = true;
  const canWarehouse = true;
  const canReceipt = true;
  const canMaterial = true;
  const canBom = true;
  const canPo = true;

  const homeShortcutCandidates = useMemo(
    () => buildDashboardHomeShortcutCandidates(catalogRoutes),
    [catalogRoutes],
  );

  const [loading, setLoading] = useState(true);
  const [snap, setSnap] = useState<DashboardSnapshot>({
    tenantSummary: null,
    partners: null,
    materialsCount: null,
    materialsCapped: false,
    stockLinesWithQty: null,
    movementsLast7Days: null,
    activeBoms: null,
    warehouseCount: null,
    openPurchaseOrders: null,
    draftPurchaseReceipts: null,
  });

  const loadDashboard = useCallback(async () => {
    setLoading(true);

    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const dateFrom = weekAgo.toISOString().slice(0, 10);

    const [
      tenantSummary,
      partnersRows,
      materials,
      balances,
      movements,
      boms,
      warehouses,
      orders,
      receipts,
    ] = await Promise.all([
      safe(getCurrentTenantSummary()),
      canViewCari ? safe(getPartners()) : Promise.resolve(null),
      canMaterial ? safe(listMaterials({ limit: 2001 })) : Promise.resolve(null),
      canStock ? safe(listBalances({ limit: 5000 })) : Promise.resolve(null),
      canStock ? safe(listMovements({ date_from: dateFrom, limit: 800 })) : Promise.resolve(null),
      canBom ? safe(listBoms(0, 800)) : Promise.resolve(null),
      canWarehouse ? safe(listWarehouses(false)) : Promise.resolve(null),
      canPo ? safe(listPurchaseOrders({ limit: 400 })) : Promise.resolve(null),
      canReceipt ? safe(listPurchaseReceipts({ limit: 400 })) : Promise.resolve(null),
    ]);

    const partners =
      partnersRows && canViewCari
        ? {
            total: partnersRows.length,
            active: partnersRows.filter((p) => p.status === 'ACTIVE').length,
            passive: partnersRows.filter((p) => p.status === 'PASSIVE').length,
          }
        : null;

    let materialsCount: number | null = null;
    let materialsCapped = false;
    if (materials && canMaterial) {
      materialsCount = materials.length;
      if (materials.length > 2000) {
        materialsCapped = true;
        materialsCount = 2000;
      }
    }

    let stockLinesWithQty: number | null = null;
    if (balances && canStock) {
      stockLinesWithQty = balances.filter((b) => Number(b.on_hand_quantity) > 0).length;
    }

    let movementsLast7Days: number | null = null;
    if (movements && canStock) {
      movementsLast7Days = movements.length;
    }

    let activeBoms: number | null = null;
    if (boms && canBom) {
      activeBoms = boms.filter((b) => b.is_active).length;
    }

    let warehouseCount: number | null = null;
    if (warehouses && canWarehouse) {
      warehouseCount = warehouses.length;
    }

    let openPurchaseOrders: number | null = null;
    if (orders && canPo) {
      const closed = new Set(['CLOSED', 'CANCELLED', 'CANCELED']);
      openPurchaseOrders = orders.filter((o) => !closed.has(String(o.status).toUpperCase())).length;
    }

    let draftPurchaseReceipts: number | null = null;
    if (receipts && canReceipt) {
      draftPurchaseReceipts = receipts.filter((r) => !r.posted_at).length;
    }

    setSnap({
      tenantSummary,
      partners,
      materialsCount,
      materialsCapped,
      stockLinesWithQty,
      movementsLast7Days,
      activeBoms,
      warehouseCount,
      openPurchaseOrders,
      draftPurchaseReceipts,
    });

    setLoading(false);
  }, [canViewCari, canMaterial, canStock, canBom, canWarehouse, canPo, canReceipt]);

  const refreshDashboard = useCallback(async () => {
    await Promise.all([loadDashboard(), loadCatalog(true).catch(() => undefined)]);
  }, [loadDashboard, loadCatalog]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDashboard();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadDashboard]);

  const tenantSummary = snap.tenantSummary;

  const recommendations = useMemo(() => {
    const items: string[] = [];
    if (snap.partners && snap.partners.active === 0 && snap.partners.total > 0) {
      items.push('Aktif cari hesabınız bulunmuyor; iş ortaklarınızı cari kartları üzerinden güncelleyebilirsiniz.');
    }
    if (snap.partners && snap.partners.total === 0 && canViewCari) {
      items.push('Cari hesap açarak satış ve tahsilat süreçlerinizi tek çatı altında yürütebilirsiniz.');
    }
    if (canStock && snap.stockLinesWithQty === 0 && snap.movementsLast7Days === 0) {
      items.push('Son yedi günde stok hareketi kaydı yok. Depo giriş ve çıkışlarınızı kontrol etmenizi öneririz.');
    }
    if (items.length === 0) {
      items.push('Özet bilgileriniz güncel. İşlemlerinize aşağıdaki bağlantılardan devam edebilirsiniz.');
    }
    return items.slice(0, 4);
  }, [snap.partners, snap.stockLinesWithQty, snap.movementsLast7Days, canViewCari, canStock]);

  const coreStats = useMemo(() => {
    return [
      {
        label: 'Aktif cari',
        value: snap.partners?.active,
        lines: snap.partners
          ? [`Toplam ${snap.partners.total} kayıt`, `${snap.partners.passive} pasif cari`]
          : canViewCari
            ? loading
              ? []
              : ['Özet alınamadı; yenilemeyi deneyin']
            : ['Bu özet için yetki gerekli'],
        icon: BriefcaseBusiness,
        tone: 'text-amber-800',
        bg: 'bg-amber-50',
        ring: 'ring-amber-100/80',
        href: canViewCari ? '/dashboard/cari/liste' : undefined,
      },
      {
        label: 'Malzeme kartı',
        value: snap.materialsCount != null ? (snap.materialsCapped ? `${snap.materialsCount}+` : snap.materialsCount) : null,
        lines: snap.materialsCapped ? ['İlk 2000+ kayıt'] : ['Malzeme ana verisi'],
        icon: Package,
        tone: 'text-sky-800',
        bg: 'bg-sky-50',
        ring: 'ring-sky-100/80',
        href: '/dashboard/materials/liste',
      },
      {
        label: 'Stok satırı (elde)',
        value: snap.stockLinesWithQty,
        lines: snap.movementsLast7Days != null ? [`Son 7 gün: ${snap.movementsLast7Days} hareket`] : [],
        icon: Warehouse,
        tone: 'text-emerald-800',
        bg: 'bg-emerald-50',
        ring: 'ring-emerald-100/80',
        href: '/dashboard/stock/bakiyeler',
      },
      {
        label: 'Depo',
        value: snap.warehouseCount,
        lines: ['Lokasyon tanımları'],
        icon: Building2,
        tone: 'text-slate-800',
        bg: 'bg-slate-50',
        ring: 'ring-slate-200/80',
        href: '/dashboard/materials/depolar',
      },
    ];
  }, [
    snap.partners,
    snap.materialsCount,
    snap.materialsCapped,
    snap.stockLinesWithQty,
    snap.movementsLast7Days,
    snap.warehouseCount,
    canViewCari,
    loading,
  ]);

  const moduleTiles: {
    key: string;
    title: string;
    value: string | number | null;
    hint: string | null;
    href: string;
    icon: typeof Package;
    show: boolean;
  }[] = [
    {
      key: 'mat',
      title: 'Malzeme kartı',
      value: snap.materialsCount != null ? (snap.materialsCapped ? `${snap.materialsCount}+` : snap.materialsCount) : null,
      hint: snap.materialsCapped ? 'Üst sınır: ilk 2000+' : null,
      href: '/dashboard/materials/liste',
      icon: Package,
      show: canMaterial,
    },
    {
      key: 'stock',
      title: 'Stok satırı (elde)',
      value: snap.stockLinesWithQty,
      hint: snap.movementsLast7Days != null ? `Son 7 gün: ${snap.movementsLast7Days} hareket` : null,
      href: '/dashboard/stock/bakiyeler',
      icon: Warehouse,
      show: canStock,
    },
    {
      key: 'wh',
      title: 'Depo',
      value: snap.warehouseCount,
      hint: null,
      href: '/dashboard/materials/depolar',
      icon: Building2,
      show: canWarehouse,
    },
    {
      key: 'bom',
      title: 'Aktif reçete',
      value: snap.activeBoms,
      hint: null,
      href: '/dashboard/bom/liste',
      icon: Layers,
      show: canBom,
    },
    {
      key: 'po',
      title: 'Açık satınalma siparişi',
      value: snap.openPurchaseOrders,
      hint: null,
      href: '/dashboard/procurement/satin-alma-siparis',
      icon: ShoppingCart,
      show: canPo,
    },
    {
      key: 'gr',
      title: 'Taslak mal kabul',
      value: snap.draftPurchaseReceipts,
      hint: null,
      href: '/dashboard/procurement/mal-kabul',
      icon: ShoppingCart,
      show: canReceipt,
    },
  ];

  const visibleModules = moduleTiles.filter((m) => m.show);

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8">
      <section className="page-banner relative overflow-hidden rounded-2xl p-5 text-white sm:p-6">
        <div
          className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10 blur-3xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-16 left-1/3 h-36 w-36 rounded-full bg-sky-300/18 blur-3xl"
          aria-hidden
        />
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/18 bg-white/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-white/88">
              <Sparkles className="h-3.5 w-3.5" />
              Ana sayfa
            </span>
            <div>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
                Hoş geldiniz{user?.full_name ? `, ${user.full_name}` : ''}
              </h1>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-white/82">
                {tenantSummary?.name ?? 'Şirketiniz'} için güncel operasyon özeti ve yönlendirmeler.
              </p>
            </div>
          </div>

          <div className="flex w-full shrink-0 flex-col gap-3 rounded-xl border border-white/16 bg-white/10 p-4 backdrop-blur-sm sm:max-w-[280px]">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/58">Şirket</p>
              <p className="mt-1 line-clamp-2 text-sm font-semibold leading-snug">
                {loading ? '…' : (tenantSummary?.name ?? '—')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                className="h-9 min-w-[6.5rem] border-white/25 bg-white/90 px-3 text-sm text-primary hover:bg-white"
                onClick={() => void refreshDashboard()}
                disabled={loading}
              >
                <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
                Yenile
              </Button>
              <Link
                href="/dashboard/security"
                className="inline-flex h-9 min-w-[6.5rem] flex-1 items-center justify-center rounded-lg border border-white/25 bg-white/90 px-3 text-xs font-semibold text-primary shadow-sm transition hover:bg-white sm:flex-none"
              >
                Güvenlik
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {coreStats.map((stat) => {
          const inner = (
            <Card
              className={cn(
                'metric-card flex h-full flex-col gap-2 rounded-xl p-3.5 ring-1 transition-[box-shadow,transform] hover:shadow-md',
                stat.ring,
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">{stat.label}</p>
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]',
                    stat.bg,
                    stat.tone,
                  )}
                >
                  <stat.icon className="h-3.5 w-3.5" aria-hidden />
                </span>
              </div>
              <p className="text-2xl font-bold tabular-nums leading-none tracking-tight text-slate-900">
                {loading ? '…' : stat.value ?? '—'}
              </p>
              {stat.lines.length > 0 && (
                <div className="space-y-0.5 border-t border-slate-100/90 pt-2">
                  {stat.lines.map((line, idx) => (
                    <p key={`${stat.label}-${idx}`} className="text-[12px] font-medium leading-snug text-slate-600">
                      {line}
                    </p>
                  ))}
                </div>
              )}
            </Card>
          );
          return stat.href ? (
            <Link
              key={stat.label}
              href={stat.href}
              className="block rounded-xl transition hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/35"
            >
              {inner}
            </Link>
          ) : (
            <div key={stat.label}>{inner}</div>
          );
        })}
      </div>

      {visibleModules.length > 0 && (
        <div>
          <h2 className="mb-2.5 text-sm font-semibold tracking-tight text-slate-900">Operasyon özeti</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {visibleModules.map((m) => (
              <Link
                key={m.key}
                href={m.href}
                className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white/90 px-3.5 py-3 shadow-sm ring-1 ring-slate-100/70 transition hover:-translate-y-px hover:border-primary/30 hover:shadow-md"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-primary shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] transition group-hover:bg-primary-soft/90">
                    <m.icon className="h-[18px] w-[18px]" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-tight text-slate-900">{m.title}</p>
                    {m.hint && <p className="mt-0.5 text-[12px] font-medium text-slate-600">{m.hint}</p>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="text-base font-bold tabular-nums text-slate-900">
                    {loading ? '…' : m.value ?? '—'}
                  </span>
                  <ArrowRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-primary" />
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-5">
        <Card className="rounded-xl p-4 lg:col-span-3">
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">Öneriler</h2>
          <p className="mt-1 text-xs font-medium text-slate-600">Operasyonunuza özel kısa uyarılar.</p>
          <ul className="mt-3 space-y-2">
            {recommendations.map((item) => (
              <li
                key={item}
                className="rounded-lg border border-slate-200/80 bg-slate-50/95 px-3 py-2.5 text-sm leading-snug text-slate-700"
              >
                {item}
              </li>
            ))}
          </ul>
        </Card>

        <Card className="rounded-xl p-4 lg:col-span-2">
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">Hesap güvenliği</h2>
          <p className="mt-1 text-xs font-medium text-slate-600">
            E-posta doğrulama ve oturum ayarları tek hesapta yönetilir.
          </p>
          <div className="mt-3 flex items-start gap-3 rounded-lg border border-slate-200/80 bg-gradient-to-b from-slate-50 to-white p-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <KeyRound className="h-5 w-5" aria-hidden />
            </span>
            <p className="text-sm leading-snug text-slate-700">
              Şifre değişikliği ve doğrulama kodu işlemleri için güvenlik ekranına gidin.
            </p>
          </div>
          <Link
            href="/dashboard/security"
            className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
          >
            Güvenlik ekranı
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Card>
      </div>

      <SectionShortcutGrid
        sectionKey={DASHBOARD_HOME_SECTION_KEY}
        heading="Hızlı işlemler"
        description="Sık kullandığınız ekranlara buradan erişin; düzeni widget ayarlarından düzenleyebilirsiniz."
        candidates={homeShortcutCandidates}
        className="rounded-2xl"
      />
    </div>
  );
}
