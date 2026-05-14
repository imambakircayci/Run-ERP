'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Boxes, LineChart, Plus } from 'lucide-react';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { useAuthStore } from '@/features/auth/store/authStore';
import { getMyTasks, saveMyTasks, type TaskItem, type TasksPayload } from '@/features/auth/services/userApi';
import { listBoms } from '@/features/bom/services/bomApi';
import DashboardHeroBar from '@/features/dashboard/components/DashboardHeroBar';
import DashboardKpiStrip from '@/features/dashboard/components/DashboardKpiStrip';
import DashboardNotes from '@/features/dashboard/components/DashboardNotes';
import DashboardTaskTracker from '@/features/dashboard/components/DashboardTaskTracker';
import DashboardTodayStrip from '@/features/dashboard/components/DashboardTodayStrip';
import { normalizeTask, normalizeTasksPayload, todayIsoString } from '@/features/dashboard/lib/taskLane';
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

function formatDateLong() {
  return new Intl.DateTimeFormat('tr-TR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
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

  const [tasksPayload, setTasksPayload] = useState<TasksPayload>({ tasks: [] });
  const [tasksReady, setTasksReady] = useState(false);
  const [tasksSaving, setTasksSaving] = useState(false);
  const [taskSearch, setTaskSearch] = useState('');
  const tasksDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persistTasks = useCallback((payload: TasksPayload) => {
    if (tasksDebounceRef.current) clearTimeout(tasksDebounceRef.current);
    tasksDebounceRef.current = setTimeout(async () => {
      setTasksSaving(true);
      try {
        await saveMyTasks(payload);
      } catch {
        // sessiz
      } finally {
        setTasksSaving(false);
      }
    }, 550);
  }, []);

  const updateTasks = useCallback(
    (next: TaskItem[]) => {
      const tIso = todayIsoString();
      const normalized: TasksPayload = {
        tasks: next.map((t) => normalizeTask(t, tIso)),
      };
      setTasksPayload(normalized);
      persistTasks(normalized);
    },
    [persistTasks],
  );

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setTasksReady(false);

    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const dateFrom = weekAgo.toISOString().slice(0, 10);
    const tIso = todayIsoString();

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
      rawTasks,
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
      safe(getMyTasks()),
    ]);

    setTasksPayload(normalizeTasksPayload(rawTasks ?? { tasks: [] }, tIso));
    setTasksReady(true);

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
    return () => {
      window.clearTimeout(timer);
      if (tasksDebounceRef.current) clearTimeout(tasksDebounceRef.current);
    };
  }, [loadDashboard]);

  const userInitial = useMemo(() => {
    const n = user?.full_name?.trim();
    if (!n) return 'K';
    const parts = n.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`;
    }
    return n.slice(0, 2);
  }, [user?.full_name]);

  const roleLabel =
    user?.is_superuser ? 'Yönetici' : user?.is_primary_admin ? 'Birincil yönetici' : undefined;

  const dateLabel = useMemo(() => {
    const tenant = snap.tenantSummary?.name;
    const core = formatDateLong();
    return tenant ? `${core} · ${tenant}` : core;
  }, [snap.tenantSummary?.name]);

  const openTasksCount = useMemo(
    () =>
      tasksPayload.tasks.filter((t) => t.lane === 'assigned' || t.lane === 'in_progress').length,
    [tasksPayload.tasks],
  );

  const delayedTasksCount = useMemo(
    () => tasksPayload.tasks.filter((t) => t.lane === 'delayed').length,
    [tasksPayload.tasks],
  );

  const alertCount = useMemo(
    () => delayedTasksCount + (snap.draftPurchaseReceipts ?? 0),
    [delayedTasksCount, snap.draftPurchaseReceipts],
  );

  const chartValues = useMemo(() => {
    const base = Math.max(8, snap.movementsLast7Days ?? 18);
    return [0.42, 0.55, 0.5, 0.72, 0.64, 0.86, 0.78].map((factor) => Math.round(base * factor));
  }, [snap.movementsLast7Days]);
  const chartPath = useMemo(() => {
    const max = Math.max(...chartValues, 1);
    return chartValues
      .map((value, index) => {
        const x = (index / Math.max(chartValues.length - 1, 1)) * 100;
        const y = 100 - (value / max) * 76 - 12;
        return `${index === 0 ? 'M' : 'L'} ${x} ${y}`;
      })
      .join(' ');
  }, [chartValues]);

  return (
    <div className="relative w-full max-w-none space-y-6 pb-28 sm:space-y-7 sm:pb-24">
      <DashboardHeroBar
        greetingName={user?.full_name}
        dateLabel={dateLabel}
        search={taskSearch}
        onSearchChange={setTaskSearch}
        alertCount={loading ? 0 : alertCount}
        userInitial={userInitial}
        roleLabel={roleLabel}
        onRefresh={() => void refreshDashboard()}
        refreshing={loading}
      />

      <DashboardTodayStrip
        loading={loading}
        draftReceipts={snap.draftPurchaseReceipts}
        openPurchaseOrders={snap.openPurchaseOrders}
        openTasks={openTasksCount}
        delayedTasks={delayedTasksCount}
      />

      <section className="grid gap-5 lg:grid-cols-[1.45fr_0.85fr]">
        <div className="rounded-[var(--radius-lg)] border border-border bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-text-muted">Haftalık akış</p>
              <h2 className="mt-1 font-display text-lg font-semibold text-text-heading">Operasyon hareketleri</h2>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] bg-primary-soft text-primary">
              <LineChart className="h-5 w-5" />
            </span>
          </div>
          <div className="h-56 rounded-[var(--radius-lg)] border border-border bg-slate-50 p-4">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full overflow-visible">
              <g className="text-slate-200">
                {[20, 40, 60, 80].map((y) => (
                  <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="currentColor" strokeDasharray="3 3" strokeWidth="0.4" />
                ))}
              </g>
              <path d={chartPath} fill="none" stroke="var(--brand-accent)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
            </svg>
          </div>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-border bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-text-muted">Stok özeti</p>
              <h2 className="mt-1 font-display text-lg font-semibold text-text-heading">Malzeme sağlığı</h2>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] bg-[var(--info-light)] text-info">
              <Boxes className="h-5 w-5" />
            </span>
          </div>
          <div className="space-y-4">
            {[
              { label: 'Dolu stok satırı', value: snap.stockLinesWithQty ?? 0, tone: 'bg-primary' },
              { label: 'Aktif reçete', value: snap.activeBoms ?? 0, tone: 'bg-emerald-500' },
              { label: 'Depo sayısı', value: snap.warehouseCount ?? 0, tone: 'bg-blue-500' },
            ].map((item) => {
              const width = `${Math.max(14, Math.min(100, item.value * 9))}%`;
              return (
                <div key={item.label}>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="font-medium text-text-body">{item.label}</span>
                    <span className="font-mono font-semibold text-text-heading">{loading ? '...' : item.value}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100">
                    <div className={`h-2 rounded-full ${item.tone}`} style={{ width }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-12">
          <DashboardKpiStrip
            loading={loading}
            activePartners={snap.partners?.active ?? null}
            materialsCount={snap.materialsCount}
            materialsCapped={snap.materialsCapped}
            stockLines={snap.stockLinesWithQty}
            activeBoms={snap.activeBoms}
          />
        </div>
        <div className="lg:col-span-12">
          <SectionShortcutGrid
            sectionKey={DASHBOARD_HOME_SECTION_KEY}
            heading="Hızlı işlemler"
            description="En sık kullandığınız sayfalar. Düzenlemek için sağ üstteki düğmeyi kullanın."
            candidates={homeShortcutCandidates}
            variant="showcase"
            className="rounded-2xl border-border shadow-[var(--shadow-soft)]"
          />
        </div>
      </div>

      <section aria-labelledby="dash-board-heading" className="space-y-4">
        <h2 id="dash-board-heading" className="sr-only">
          Görev panosu ve notlar
        </h2>
        <div className="space-y-5">
          <div className="min-w-0">
            <DashboardTaskTracker
              tasks={tasksPayload.tasks}
              loaded={tasksReady}
              saving={tasksSaving}
              onTasksChange={updateTasks}
              searchFilter={taskSearch}
              userInitial={userInitial}
            />
          </div>
          <div className="min-w-0">
            <DashboardNotes />
          </div>
        </div>
      </section>

      <Link
        href="/dashboard/procurement"
        className="ml-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        aria-label="Satınalma süreçleri — yeni talep veya sipariş için merkez sayfa"
        title="Satınalma süreçleri (talep, sipariş, mal kabul…)"
      >
        <Plus className="h-7 w-7" strokeWidth={2.25} aria-hidden />
      </Link>
    </div>
  );
}
