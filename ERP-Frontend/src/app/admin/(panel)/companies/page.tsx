'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Landmark,
  Power,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import {
  getLicenseActivationRequests,
  getSystemAuthorizationCatalog,
  getTenantScreenOverrides,
  getTenants,
  getTenantUsersOverview,
  reviewLicenseActivationRequest,
  updateTenantStatus,
  updateTenantScreenOverrides,
} from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { describeLicenseActivationRequest } from '@/features/licenses/utils/licenseActivationRequestLabels';
import type {
  CompanyLicenseActivationGroup,
  LicenseActivationRequestResponse,
  PermissionRouteItem,
  TenantAdminListItem,
  TenantUsersOverviewResponse,
} from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

type CompanyFilter = 'active' | 'passive';
type DetailTab = 'license' | 'users' | 'payments' | 'past_licenses' | 'screens';
type ReviewState = {
  request: LicenseActivationRequestResponse;
  status: 'approved' | 'rejected';
} | null;
type ConfirmState = {
  title: string;
  description: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => Promise<void> | void;
};

type RouteTreeNode = {
  route: PermissionRouteItem;
  children: RouteTreeNode[];
};

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCurrency(amount: number, currency = 'TRY') {
  return amount.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + ` ${currency}`;
}

function requestStatusLabel(status: string) {
  if (status === 'approved') return 'Onaylandı';
  if (status === 'rejected') return 'Reddedildi';
  return 'Bekliyor';
}

/** Talep satırındaki paket seçimlerinden ve kalem satırlarından modül (grup) adları — sırayı koruyarak tekil. */
function moduleGroupsForLicenseRequest(request: LicenseActivationRequestResponse): string[] {
  const fromPackages = (request.selected_packages ?? []).flatMap((p) => p.selected_groups ?? []);
  const fromItems = (request.selected_items ?? []).map((i) => i.group).filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const g of [...fromPackages, ...fromItems]) {
    if (!seen.has(g)) {
      seen.add(g);
      out.push(g);
    }
  }
  return out;
}

function buildRouteTree(routes: PermissionRouteItem[]): RouteTreeNode[] {
  const sorted = [...routes].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'tr'));
  const byParent = new Map<string, PermissionRouteItem[]>();
  for (const route of sorted) {
    if (!route.parent_href) continue;
    const bucket = byParent.get(route.parent_href) ?? [];
    bucket.push(route);
    byParent.set(route.parent_href, bucket);
  }

  const rootRoutes = sorted.filter((route) => route.kind === 'screen');

  function createNode(route: PermissionRouteItem): RouteTreeNode {
    const directChildren = [
      ...(byParent.get(route.href) ?? []),
      ...sorted.filter(
        (entry) =>
          !entry.parent_href &&
          entry.section_root === route.href &&
          entry.href !== route.href &&
          entry.kind === 'tab',
      ),
    ];
    const uniqueChildren = [...new Map(directChildren.map((entry) => [entry.id, entry])).values()]
      .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'tr'));
    return {
      route,
      children: uniqueChildren.map(createNode),
    };
  }

  return rootRoutes.map(createNode);
}

export default function AdminCompaniesPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const systemKey = useAdminStore((s) => s.systemKey);
  const [tenants, setTenants] = useState<TenantAdminListItem[]>([]);
  const [groups, setGroups] = useState<CompanyLicenseActivationGroup[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('license');
  const [filter, setFilter] = useState<CompanyFilter>('active');
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [listRefreshing, setListRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [reviewState, setReviewState] = useState<ReviewState>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [usersOverviewByTenant, setUsersOverviewByTenant] = useState<Record<string, TenantUsersOverviewResponse | null>>({});
  const [usersLoadingId, setUsersLoadingId] = useState<string | null>(null);
  const [screenRoutes, setScreenRoutes] = useState<PermissionRouteItem[]>([]);
  const [screenOverridesByTenant, setScreenOverridesByTenant] = useState<Record<string, string[] | null>>({});
  const [screenDefaultByTenant, setScreenDefaultByTenant] = useState<Record<string, string[]>>({});
  const [screenUsesDefaultsByTenant, setScreenUsesDefaultsByTenant] = useState<Record<string, boolean>>({});
  const [screenOverridesDirty, setScreenOverridesDirty] = useState<Record<string, boolean>>({});
  const [screenExpandedByTenant, setScreenExpandedByTenant] = useState<Record<string, Record<string, boolean>>>({});
  const [screenLoadingId, setScreenLoadingId] = useState<string | null>(null);
  const [screenSavingId, setScreenSavingId] = useState<string | null>(null);

  const fetchData = useCallback(async (opts?: { background?: boolean }) => {
    if (!systemKey) return;
    const background = opts?.background === true;
    if (background) setListRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const [tenantRows, requestRows, systemCatalog] = await Promise.all([
        getTenants(systemKey),
        getLicenseActivationRequests(systemKey),
        getSystemAuthorizationCatalog(systemKey),
      ]);
      setTenants(tenantRows);
      setGroups(requestRows);
      setScreenRoutes(
        (systemCatalog.routes ?? [])
          .filter((route) => !route.match_prefix)
          .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'tr')),
      );
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Şirket lisans verileri yüklenemedi.'));
    } finally {
      if (background) setListRefreshing(false);
      else setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const visibleTenants = useMemo(() => {
    const query = searchTerm.trim().toLocaleLowerCase('tr');
    return tenants
      .filter((tenant) => (filter === 'active' ? tenant.is_active : !tenant.is_active))
      .filter((tenant) => {
        if (!query) return true;
        const haystacks = [
          tenant.name,
          tenant.registration_contact_name ?? '',
          tenant.registration_contact_email ?? '',
          tenant.registration_package_name ?? '',
          tenant.primary_user?.full_name ?? '',
          tenant.primary_user?.email ?? '',
        ];
        return haystacks.some((value) => value.toLocaleLowerCase('tr').includes(query));
      });
  }, [filter, searchTerm, tenants]);

  useEffect(() => {
    if (!selectedTenantId) return;
    if (!visibleTenants.some((tenant) => tenant.id === selectedTenantId)) {
      setSelectedTenantId(null);
    }
  }, [selectedTenantId, visibleTenants]);

  const selectedTenant = useMemo(
    () => tenants.find((tenant) => tenant.id === selectedTenantId) ?? null,
    [selectedTenantId, tenants],
  );

  const selectedGroup = useMemo(
    () => groups.find((group) => group.tenant_id === selectedTenantId) ?? null,
    [groups, selectedTenantId],
  );

  useEffect(() => {
    if (!systemKey || !selectedTenantId || detailTab !== 'users' || usersOverviewByTenant[selectedTenantId] !== undefined) {
      return;
    }
    let cancelled = false;
    setUsersLoadingId(selectedTenantId);
    void getTenantUsersOverview(systemKey, selectedTenantId)
      .then((data) => {
        if (!cancelled) {
          setUsersOverviewByTenant((prev) => ({ ...prev, [selectedTenantId]: data }));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUsersOverviewByTenant((prev) => ({ ...prev, [selectedTenantId]: null }));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setUsersLoadingId(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [detailTab, selectedTenantId, systemKey, usersOverviewByTenant]);

  useEffect(() => {
    if (!systemKey || !selectedTenantId || detailTab !== 'screens' || screenOverridesByTenant[selectedTenantId] !== undefined) {
      return;
    }
    let cancelled = false;
    setScreenLoadingId(selectedTenantId);
    void getTenantScreenOverrides(systemKey, selectedTenantId)
      .then((data) => {
        if (!cancelled) {
          const defaultIds = [...new Set(data.default_route_ids ?? [])];
          const effectiveIds = [...new Set(data.effective_route_ids ?? data.screen_override_route_ids ?? [])];
          setScreenOverridesByTenant((prev) => ({
            ...prev,
            [selectedTenantId]: effectiveIds,
          }));
          setScreenDefaultByTenant((prev) => ({ ...prev, [selectedTenantId]: defaultIds }));
          setScreenUsesDefaultsByTenant((prev) => ({ ...prev, [selectedTenantId]: Boolean(data.uses_package_defaults) }));
          setScreenOverridesDirty((prev) => ({ ...prev, [selectedTenantId]: false }));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setScreenOverridesByTenant((prev) => ({ ...prev, [selectedTenantId]: null }));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setScreenLoadingId(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [detailTab, selectedTenantId, screenOverridesByTenant, systemKey]);

  const syncDetailToUrl = useCallback(
    (tab: DetailTab, tenantId: string | null) => {
      const params = new URLSearchParams();
      if (tenantId) params.set('tenant', tenantId);
      params.set('tab', tab);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [router, pathname],
  );

  useEffect(() => {
    const tenantId = searchParams.get('tenant');
    const tab = searchParams.get('tab');
    if (tenantId) {
      const matchedTenant = tenants.find((tenant) => tenant.id === tenantId);
      if (matchedTenant) {
        setFilter(matchedTenant.is_active ? 'active' : 'passive');
      }
      setSelectedTenantId(tenantId);
    }
    if (tab === 'license' || tab === 'users' || tab === 'payments' || tab === 'past_licenses' || tab === 'screens') {
      setDetailTab(tab);
    }
  }, [searchParams, tenants]);

  async function handleReview() {
    if (!systemKey || !reviewState) return;
    setReviewLoading(true);
    setError('');
    try {
      await reviewLicenseActivationRequest(systemKey, reviewState.request.id, reviewState.status);
      setReviewState(null);
      await fetchData({ background: true });
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Ödeme talebi güncellenemedi.'));
    } finally {
      setReviewLoading(false);
    }
  }

  async function handleToggleTenant(tenant: TenantAdminListItem) {
    if (!systemKey) return;
    const nextStatus = !tenant.is_active;
    setConfirmState({
      title: nextStatus ? 'Şirket aktife alınsın mı?' : 'Şirket pasife alınsın mı?',
      description: nextStatus
        ? 'Bu şirket yeniden aktif olacak ve bağlı kullanıcılar tekrar giriş yapabilecektir.'
        : 'Bu şirket pasife alınacak ve bağlı tüm kullanıcıların erişimi kapanacaktır.',
      confirmLabel: nextStatus ? 'Aktife al' : 'Pasife al',
      tone: nextStatus ? 'primary' : 'danger',
      onConfirm: async () => {
        setActionLoading(tenant.id);
        setError('');
        try {
          await updateTenantStatus(systemKey, tenant.id, { is_active: nextStatus });
          await fetchData({ background: true });
          setUsersOverviewByTenant((prev) => {
            const next = { ...prev };
            delete next[tenant.id];
            return next;
          });
          setConfirmState(null);
        } catch (err) {
          setError(getAxiosErrorMessage(err, 'Şirket durumu güncellenemedi.'));
        } finally {
          setActionLoading(null);
        }
      },
    });
  }

  async function handleConfirmAction() {
    if (!confirmState) return;
    setConfirmLoading(true);
    try {
      await confirmState.onConfirm();
    } finally {
      setConfirmLoading(false);
    }
  }

  function collectNodeIds(node: RouteTreeNode): string[] {
    return [node.route.id, ...node.children.flatMap((child) => collectNodeIds(child))];
  }

  function isRouteExpanded(routeId: string, depth: number): boolean {
    if (!selectedTenantId) return depth === 0;
    const routeState = screenExpandedByTenant[selectedTenantId] ?? {};
    if (routeState[routeId] === undefined) {
      return depth === 0;
    }
    return routeState[routeId];
  }

  function toggleRouteExpanded(routeId: string, depth: number) {
    if (!selectedTenantId) return;
    setScreenExpandedByTenant((prev) => {
      const tenantState = { ...(prev[selectedTenantId] ?? {}) };
      const current = tenantState[routeId];
      tenantState[routeId] = current === undefined ? !(depth === 0) : !current;
      return { ...prev, [selectedTenantId]: tenantState };
    });
  }

  function toggleScreenOverride(node: RouteTreeNode) {
    if (!selectedTenantId) return;
    const current = screenOverridesByTenant[selectedTenantId];
    if (!Array.isArray(current)) return;
    const idsToToggle = collectNodeIds(node);
    const currentSet = new Set(current);
    const shouldSelect = !currentSet.has(node.route.id);
    if (shouldSelect) {
      for (const id of idsToToggle) currentSet.add(id);
    } else {
      for (const id of idsToToggle) currentSet.delete(id);
    }
    const next = [...currentSet];
    setScreenOverridesByTenant((prev) => ({ ...prev, [selectedTenantId]: next }));
    setScreenOverridesDirty((prev) => ({ ...prev, [selectedTenantId]: true }));
  }

  async function handleSaveScreenOverrides() {
    if (!systemKey || !selectedTenantId) return;
    const selectedRouteIds = screenOverridesByTenant[selectedTenantId];
    if (!Array.isArray(selectedRouteIds)) return;

    setScreenSavingId(selectedTenantId);
    setError('');
    try {
      const response = await updateTenantScreenOverrides(systemKey, selectedTenantId, selectedRouteIds);
      const configuredIds = [...new Set(response.screen_override_route_ids ?? [])];
      const defaultIds = [...new Set(response.default_route_ids ?? [])];
      const effectiveIds = [...new Set(response.effective_route_ids ?? configuredIds)];
      setScreenOverridesByTenant((prev) => ({ ...prev, [selectedTenantId]: effectiveIds }));
      setScreenDefaultByTenant((prev) => ({ ...prev, [selectedTenantId]: defaultIds }));
      setScreenUsesDefaultsByTenant((prev) => ({ ...prev, [selectedTenantId]: Boolean(response.uses_package_defaults) }));
      setScreenOverridesDirty((prev) => ({ ...prev, [selectedTenantId]: false }));
      setTenants((prev) =>
        prev.map((tenant) =>
          tenant.id === selectedTenantId
            ? { ...tenant, screen_override_route_ids: configuredIds }
            : tenant,
        ),
      );
      localStorage.setItem('runerp-permissions-updated', String(Date.now()));
      await fetchData({ background: true });
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Ekran override ayarları güncellenemedi.'));
    } finally {
      setScreenSavingId(null);
    }
  }

  async function handleResetScreenOverridesToPackage() {
    if (!systemKey || !selectedTenantId) return;
    setScreenSavingId(selectedTenantId);
    setError('');
    try {
      const response = await updateTenantScreenOverrides(systemKey, selectedTenantId, []);
      const defaultIds = [...new Set(response.default_route_ids ?? [])];
      setScreenOverridesByTenant((prev) => ({ ...prev, [selectedTenantId]: defaultIds }));
      setScreenDefaultByTenant((prev) => ({ ...prev, [selectedTenantId]: defaultIds }));
      setScreenUsesDefaultsByTenant((prev) => ({ ...prev, [selectedTenantId]: true }));
      setScreenOverridesDirty((prev) => ({ ...prev, [selectedTenantId]: false }));
      setTenants((prev) =>
        prev.map((tenant) =>
          tenant.id === selectedTenantId
            ? { ...tenant, screen_override_route_ids: [] }
            : tenant,
        ),
      );
      localStorage.setItem('runerp-permissions-updated', String(Date.now()));
      await fetchData({ background: true });
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Paket varsayılanlarına dönülemedi.'));
    } finally {
      setScreenSavingId(null);
    }
  }

  const selectedUsersOverview = selectedTenantId ? usersOverviewByTenant[selectedTenantId] : null;
  const selectedScreenOverrides = selectedTenantId ? screenOverridesByTenant[selectedTenantId] : null;
  const selectedScreenDefaultRouteIds = selectedTenantId ? (screenDefaultByTenant[selectedTenantId] ?? []) : [];
  const selectedScreenUsesPackageDefaults = selectedTenantId
    ? Boolean(screenUsesDefaultsByTenant[selectedTenantId])
    : true;
  const selectedScreenOverridesDirty = selectedTenantId
    ? Boolean(screenOverridesDirty[selectedTenantId])
    : false;
  const screenRouteTree = useMemo(() => buildRouteTree(screenRoutes), [screenRoutes]);

  function renderRouteNode(node: RouteTreeNode, depth = 0) {
    const expanded = isRouteExpanded(node.route.id, depth);
    return (
      <div key={node.route.id} className={depth === 0 ? 'rounded-2xl border border-slate-200 bg-white p-3' : 'rounded-xl border border-slate-100 p-2.5'}>
        <div className="flex items-start gap-2">
          {node.children.length > 0 ? (
            <button
              type="button"
              onClick={() => toggleRouteExpanded(node.route.id, depth)}
              className="mt-0.5 rounded p-1 text-text-muted hover:bg-slate-100 hover:text-text-heading"
              aria-label={expanded ? 'Alt başlıkları gizle' : 'Alt başlıkları göster'}
            >
              {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          ) : (
            <span className="w-6" />
          )}
          <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
            checked={Array.isArray(selectedScreenOverrides) && selectedScreenOverrides.includes(node.route.id)}
            onChange={() => toggleScreenOverride(node)}
          />
          <div className="min-w-0">
            <p className={depth === 0 ? 'text-sm font-semibold text-text-heading' : 'text-sm font-medium text-text-heading'}>
              {node.route.label}
            </p>
            <p className="mt-0.5 text-xs text-text-muted">{node.route.href}</p>
          </div>
        </label>
        </div>
        {node.children.length > 0 && expanded && (
          <div className="mt-3 space-y-2 border-l border-slate-200 pl-4">
            {node.children.map((child) => renderRouteNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="max-w-7xl space-y-8">
        <div className="page-banner rounded-[1.75rem] p-6 text-white">
          <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
                <Sparkles className="h-3.5 w-3.5" />
                Lisans yönetimi
              </span>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Şirketler</h1>
                <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/92">
                  Şirketleri soldan seçin; sağ tarafta lisans geçmişi, kullanıcılar ve ödeme geçmişi sekmeleriyle tüm lisans akışlarını yönetin.
                </p>
              </div>
            </div>
            <Button variant="secondary" onClick={() => void fetchData({ background: true })} disabled={loading || listRefreshing}>
              <RefreshCw className={`h-4 w-4 ${loading || listRefreshing ? 'animate-spin' : ''}`} />
              Yenile
            </Button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          <Card className="rounded-[1.35rem]">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">Aktif şirket</p>
            <p className="mt-2 text-2xl font-semibold text-text-heading">
              {tenants.filter((tenant) => tenant.is_active).length}
            </p>
          </Card>
          <Card className="rounded-[1.35rem]">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">Pasif şirket</p>
            <p className="mt-2 text-2xl font-semibold text-text-heading">
              {tenants.filter((tenant) => !tenant.is_active).length}
            </p>
          </Card>
          <Card className="rounded-[1.35rem]">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">Bekleyen ödeme</p>
            <p className="mt-2 text-2xl font-semibold text-text-heading">
              {groups.reduce(
                (sum, group) => sum + group.requests.filter((request) => request.status === 'pending').length,
                0,
              )}
            </p>
          </Card>
          <Card className="rounded-[1.35rem]">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">Toplam kullanıcı hakkı</p>
            <p className="mt-2 text-2xl font-semibold text-text-heading">
              {tenants.reduce((sum, tenant) => sum + tenant.requested_user_count, 0)}
            </p>
          </Card>
        </div>

        {error && (
          <div className="flex items-start gap-3 rounded-lg border border-error/20 bg-error/8 px-4 py-3" role="alert">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-error" />
            <div>
              <p className="text-sm font-medium text-error">Veri yüklenirken hata oluştu</p>
              <p className="mt-0.5 text-xs text-error/80">{error}</p>
            </div>
          </div>
        )}

        <div className="grid gap-6 xl:grid-cols-[0.36fr_0.64fr]">
          <Card className="rounded-[1.6rem]">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'active' as const, label: 'Aktif', count: tenants.filter((tenant) => tenant.is_active).length },
                { id: 'passive' as const, label: 'Pasif', count: tenants.filter((tenant) => !tenant.is_active).length },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={
                    filter === tab.id
                      ? 'rounded-xl border border-primary/20 bg-primary-soft px-4 py-2 text-sm font-semibold text-primary'
                      : 'rounded-xl border border-border bg-white px-4 py-2 text-sm font-medium text-text-body'
                  }
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>

            <div className="mt-4">
              <Input
                label="Müşteri ara"
                placeholder="Şirket adı, yetkili veya e-posta ile ara"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>

            <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-sm">
              <span className="text-text-body">Listelenen şirket</span>
              <span className="font-semibold text-text-heading">{visibleTenants.length}</span>
            </div>

            <div className="mt-5 max-h-[70vh] space-y-3 overflow-y-auto pr-1">
              {loading && tenants.length === 0 ? (
                <p className="py-4 text-center text-sm text-text-muted">Yükleniyor...</p>
              ) : visibleTenants.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-text-muted">
                  {searchTerm.trim()
                    ? 'Arama kriterine uygun şirket bulunamadı.'
                    : filter === 'active'
                      ? 'Aktif şirket yok.'
                      : 'Pasif şirket yok.'}
                </div>
              ) : (
                visibleTenants.map((tenant) => {
                  const selected = selectedTenantId === tenant.id;
                  const pendingCount = groups
                    .find((group) => group.tenant_id === tenant.id)
                    ?.requests.filter((request) => request.status === 'pending').length ?? 0;
                  return (
                    <button
                      key={tenant.id}
                      type="button"
                      onClick={() => {
                        setSelectedTenantId(tenant.id);
                        syncDetailToUrl(detailTab, tenant.id);
                      }}
                      className={cn(
                        'w-full rounded-2xl border p-4 text-left transition-all',
                        selected
                          ? 'border-primary/30 bg-primary-soft/35 shadow-[0_12px_30px_rgba(0,102,204,0.14)]'
                          : 'border-slate-200 bg-white hover:border-primary/15 hover:bg-slate-50',
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                          <Building2 className="h-5 w-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate font-semibold text-text-heading">{tenant.name}</p>
                            <span className={cn(
                              'rounded-full px-2.5 py-0.5 text-xs font-medium',
                              tenant.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700',
                            )}>
                              {tenant.is_active ? 'Aktif' : 'Pasif'}
                            </span>
                            {pendingCount > 0 && (
                              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                                {pendingCount} bekleyen ödeme
                              </span>
                            )}
                          </div>
                          <p className="mt-1 truncate text-sm text-text-body">
                            {tenant.registration_contact_name || 'Kayıt iletişimi yok'}
                            {tenant.registration_contact_email ? ` · ${tenant.registration_contact_email}` : ''}
                          </p>
                          <p className="mt-2 text-xs text-text-muted">
                            Kullanıcı hakkı: {tenant.requested_user_count}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </Card>

          <div className="space-y-6">
            {!selectedTenant ? (
              <Card className="rounded-[1.6rem]">
                <div className="py-10 text-center">
                  <p className="text-base font-semibold text-text-heading">Henüz şirket seçilmedi</p>
                  <p className="mt-2 text-sm text-text-muted">
                    Soldaki listeden bir müşteri seçin. Seçim yapılmadan herhangi bir şirket bilgisi burada gösterilmez.
                  </p>
                </div>
              </Card>
            ) : (
              <>
                <Card className="rounded-[1.6rem]">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-2xl font-semibold text-text-heading">{selectedTenant.name}</h2>
                        <span className={cn(
                          'rounded-full px-3 py-1 text-xs font-semibold',
                          selectedTenant.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700',
                        )}>
                          {selectedTenant.is_active ? 'Aktif' : 'Pasif'}
                        </span>
                      </div>
                      <p className="text-sm text-text-body">
                        {selectedTenant.registration_contact_name || 'Kayıt iletişimi yok'}
                        {selectedTenant.registration_contact_email ? ` · ${selectedTenant.registration_contact_email}` : ''}
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant={selectedTenant.is_active ? 'ghost' : 'secondary'}
                      size="sm"
                      loading={actionLoading === selectedTenant.id}
                      onClick={() => void handleToggleTenant(selectedTenant)}
                    >
                      <Power className="h-4 w-4" />
                      {selectedTenant.is_active ? 'Pasife al' : 'Aktife al'}
                    </Button>
                  </div>

                  <div className="mt-5 grid gap-3 md:grid-cols-4">
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Paket</p>
                      <p className="mt-2 text-base font-semibold text-text-heading">
                        {selectedTenant.license_package_name ?? selectedTenant.registration_package_name ?? '—'}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Kullanıcı hakkı</p>
                      <p className="mt-2 text-base font-semibold text-text-heading">{selectedTenant.requested_user_count}</p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Aktif kullanıcı</p>
                      <p className="mt-2 text-base font-semibold text-text-heading">{selectedTenant.active_user_count}</p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Bekleyen ödeme</p>
                      <p className="mt-2 text-base font-semibold text-text-heading">
                        {selectedGroup?.requests.filter((request) => request.status === 'pending').length ?? 0}
                      </p>
                    </div>
                  </div>
                </Card>

                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'license' as const, label: 'Aktif lisans' },
                    { id: 'past_licenses' as const, label: 'Geçmiş lisanslar' },
                    { id: 'users' as const, label: 'Kullanıcılar' },
                    { id: 'screens' as const, label: 'Ekran yönetimi' },
                    { id: 'payments' as const, label: 'Ödeme geçmişi' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setDetailTab(tab.id);
                        syncDetailToUrl(tab.id, selectedTenantId);
                      }}
                      className={
                        detailTab === tab.id
                          ? 'rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white shadow-[0_12px_26px_rgba(0,102,204,0.28)]'
                          : 'rounded-full border border-border bg-white px-4 py-2 text-sm font-medium text-text-body hover:bg-primary-soft'
                      }
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {detailTab === 'license' && (
                  <Card className="rounded-[1.6rem] space-y-5">
                    <div>
                      <p className="text-lg font-semibold text-text-heading">Aktif lisans bilgileri</p>
                      <p className="mt-1 text-sm text-text-muted">
                        Güncel lisans dönemi ve kullanıcı özetini burada görürsünüz. Geçmiş dönem ve talepler için{' '}
                        <span className="font-medium text-text-heading">Geçmiş lisanslar</span> sekmesine geçin.
                      </p>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Lisans baslangici</p>
                        <p className="mt-2 text-base font-semibold text-text-heading">{formatDateTime(selectedTenant.license_start_at)}</p>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Lisans bitisi</p>
                        <p className="mt-2 text-base font-semibold text-text-heading">{formatDateTime(selectedTenant.license_end_at)}</p>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Toplam kullanıcı</p>
                        <p className="mt-2 text-base font-semibold text-text-heading">{selectedTenant.total_user_count}</p>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Pasif kullanıcı</p>
                        <p className="mt-2 text-base font-semibold text-text-heading">{selectedTenant.passive_user_count}</p>
                      </div>
                    </div>
                  </Card>
                )}

                {detailTab === 'past_licenses' && (
                  <Card className="rounded-[1.6rem] space-y-4">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <p className="text-lg font-semibold text-text-heading">Geçmiş lisanslar</p>
                        <p className="mt-1 text-sm text-text-muted">
                          Onaylanmış veya reddedilmiş tüm lisans talepleri tabloda listelenir; çok kayıt olduğunda alan kaydırılır.
                        </p>
                      </div>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                        {(selectedGroup?.requests ?? []).length} kayıt
                      </span>
                    </div>

                    {(selectedGroup?.requests ?? []).length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-text-muted">
                        Bu şirket için geçmiş lisans kaydı bulunamadı.
                      </div>
                    ) : (
                      <div className="max-h-[min(520px,70vh)] overflow-auto rounded-xl border border-slate-200">
                        <table className="w-full min-w-[1040px] text-left text-sm">
                          <thead className="sticky top-0 z-[1] border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                            <tr>
                              <th className="whitespace-nowrap px-3 py-2.5">Paket</th>
                              <th className="min-w-[200px] px-3 py-2.5">Modüller</th>
                              <th className="whitespace-nowrap px-3 py-2.5">Kullanıcı</th>
                              <th className="whitespace-nowrap px-3 py-2.5">Tutar</th>
                              <th className="whitespace-nowrap px-3 py-2.5">Durum</th>
                              <th className="whitespace-nowrap px-3 py-2.5">Dönem başı</th>
                              <th className="whitespace-nowrap px-3 py-2.5">Dönem sonu</th>
                              <th className="whitespace-nowrap px-3 py-2.5">Talep</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-text-body">
                            {selectedGroup?.requests.map((request) => {
                              const mods = moduleGroupsForLicenseRequest(request);
                              return (
                              <tr key={request.id} className="bg-white hover:bg-slate-50/80">
                                <td className="px-3 py-2.5 align-top font-medium text-text-heading">{request.package_name}</td>
                                <td className="max-w-[min(320px,40vw)] px-3 py-2.5 align-top">
                                  {!mods.length ? (
                                    <span className="text-text-muted">—</span>
                                  ) : (
                                    <div className="flex flex-wrap gap-1" title={mods.join(', ')}>
                                      {mods.map((g) => (
                                        <span
                                          key={g}
                                          className="inline-block max-w-full truncate rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700"
                                        >
                                          {g}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 align-top">{request.seat_count}</td>
                                <td className="px-3 py-2.5 align-top tabular-nums">{formatCurrency(request.total_amount, request.currency)}</td>
                                <td className="px-3 py-2.5 align-top">
                                  <span
                                    className={cn(
                                      'inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold',
                                      request.status === 'approved'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : request.status === 'rejected'
                                          ? 'bg-rose-100 text-rose-800'
                                          : 'bg-amber-100 text-amber-800',
                                    )}
                                  >
                                    {requestStatusLabel(request.status)}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 align-top text-xs">{formatDateTime(request.starts_at)}</td>
                                <td className="px-3 py-2.5 align-top text-xs">{formatDateTime(request.ends_at)}</td>
                                <td className="px-3 py-2.5 align-top text-xs text-text-muted">{formatDateTime(request.created_at)}</td>
                              </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>
                )}

                {detailTab === 'users' && (
                  <Card className="rounded-[1.6rem]">
                    <div>
                      <p className="text-lg font-semibold text-text-heading">Kullanıcı listesi</p>
                      <p className="mt-1 text-sm text-text-muted">Şirket altındaki kullanıcıların rol, modül ve lisans durumlarını buradan izleyin.</p>
                    </div>

                    <div className="mt-5">
                      {usersLoadingId === selectedTenant.id ? (
                        <p className="text-sm text-text-muted">Yükleniyor...</p>
                      ) : selectedUsersOverview ? (
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[760px] text-left text-sm">
                            <thead>
                              <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                                <th className="pb-2 pr-3">Ad</th>
                                <th className="pb-2 pr-3">E-posta</th>
                                <th className="pb-2 pr-3">Durum</th>
                                <th className="pb-2 pr-3">Rol</th>
                                <th className="pb-2 pr-3">Paketler</th>
                                <th className="pb-2 pr-3">Modüller</th>
                                <th className="pb-2">Lisans</th>
                              </tr>
                            </thead>
                            <tbody className="text-text-body">
                              {selectedUsersOverview.users.map((item) => (
                                <tr key={item.user_id} className="border-b border-border/80 last:border-0">
                                  <td className="py-2.5 pr-3 align-top font-medium text-text-heading">{item.full_name || '—'}</td>
                                  <td className="py-2.5 pr-3 align-top break-all">{item.email}</td>
                                  <td className="py-2.5 pr-3 align-top">{item.is_active ? 'Aktif' : 'Pasif'}</td>
                                  <td className="py-2.5 pr-3 align-top">
                                    {item.is_primary_admin ? (
                                      <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">
                                        İlk yönetici
                                      </span>
                                    ) : (
                                      'Kullanıcı'
                                    )}
                                  </td>
                                  <td className="py-2.5 pr-3 align-top text-xs">{item.packages_text}</td>
                                  <td className="py-2.5 pr-3 align-top text-xs text-text-muted">{item.modules_text}</td>
                                  <td className="py-2.5 align-top text-xs">{item.license_status_text}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="text-sm text-text-muted">Kullanıcı listesi yüklenemedi.</p>
                      )}
                    </div>
                  </Card>
                )}

                {detailTab === 'screens' && (
                  <Card className="rounded-[1.6rem] space-y-4">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <p className="text-lg font-semibold text-text-heading">Ekran yönetimi</p>
                        <p className="mt-1 text-sm text-text-muted">
                          Paketten gelen varsayılanlar başlangıç seçimi olarak gelir. İstersen alt başlıklarla birlikte manuel düzenleyip kaydedebilirsin.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => void handleResetScreenOverridesToPackage()}
                          disabled={screenSavingId === selectedTenant.id || selectedScreenUsesPackageDefaults}
                        >
                          Pakete dön
                        </Button>
                        <Button
                          type="button"
                          onClick={() => void handleSaveScreenOverrides()}
                          disabled={!selectedScreenOverridesDirty || !Array.isArray(selectedScreenOverrides)}
                          loading={screenSavingId === selectedTenant.id}
                        >
                          Kaydet
                        </Button>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-text-muted">
                      {selectedScreenUsesPackageDefaults
                        ? `Şu an paket varsayılanları kullanılıyor (${selectedScreenDefaultRouteIds.length} rota).`
                        : 'Manuel override aktif. Gerekirse "Pakete dön" ile varsayılanlara dönebilirsin.'}
                    </div>

                    {screenLoadingId === selectedTenant.id ? (
                      <p className="text-sm text-text-muted">Ekran listesi yükleniyor...</p>
                    ) : !Array.isArray(selectedScreenOverrides) ? (
                      <p className="text-sm text-text-muted">Ekran ayarları yüklenemedi.</p>
                    ) : screenRouteTree.length === 0 ? (
                      <p className="text-sm text-text-muted">Sistem ekran kataloğu bulunamadı.</p>
                    ) : (
                      <div className="space-y-3">
                        {screenRouteTree.map((branch) => renderRouteNode(branch))}
                      </div>
                    )}
                  </Card>
                )}

                {detailTab === 'payments' && (
                  <Card className="rounded-[1.6rem] space-y-4">
                    <div>
                      <p className="text-lg font-semibold text-text-heading">Ödeme geçmişi</p>
                      <p className="mt-1 text-sm text-text-muted">
                        Tüm ödeme onayları için{' '}
                        <Link href="/admin/companies/approvals" className="font-semibold text-primary hover:underline">
                          Ödeme onayı
                        </Link>{' '}
                        sayfasını kullanın. Burada yalnızca bu şirketin kayıtları tabloda listelenir; çok satırda dikey kaydırma kullanılır.
                      </p>
                    </div>

                    {(selectedGroup?.requests ?? []).length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-text-muted">
                        Bu şirket için ödeme kaydı bulunamadı.
                      </div>
                    ) : (
                      <div className="max-h-[min(520px,70vh)] overflow-auto rounded-xl border border-slate-200">
                        <table className="w-full min-w-[1080px] text-left text-sm">
                          <thead className="sticky top-0 z-[1] border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                            <tr>
                              <th className="whitespace-nowrap px-3 py-2.5">Paket</th>
                              <th className="min-w-[10rem] px-3 py-2.5">İşlem türü</th>
                              <th className="whitespace-nowrap px-3 py-2.5">Kullanıcı</th>
                              <th className="whitespace-nowrap px-3 py-2.5">Tutar</th>
                              <th className="whitespace-nowrap px-3 py-2.5">Ödeme</th>
                              <th className="whitespace-nowrap px-3 py-2.5">Durum</th>
                              <th className="whitespace-nowrap px-3 py-2.5">Talep</th>
                              <th className="whitespace-nowrap px-3 py-2.5 text-right">İşlem</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-text-body">
                            {selectedGroup?.requests.map((request) => {
                              const op = describeLicenseActivationRequest(request);
                              return (
                              <tr key={request.id} className="bg-white align-top hover:bg-slate-50/80">
                                <td className="px-3 py-2.5">
                                  <p className="font-medium text-text-heading">{request.package_name}</p>
                                  {request.admin_notes ? (
                                    <p className="mt-1 text-xs text-text-muted">
                                      <span className="font-semibold text-text-heading">Not:</span> {request.admin_notes}
                                    </p>
                                  ) : null}
                                </td>
                                <td className="max-w-[14rem] px-3 py-2.5">
                                  <p className="text-xs font-semibold text-primary">{op.title}</p>
                                  <p className="mt-0.5 text-[11px] leading-snug text-text-muted">{op.periodLine}</p>
                                </td>
                                <td className="px-3 py-2.5 tabular-nums">{request.seat_count}</td>
                                <td className="px-3 py-2.5 tabular-nums">{formatCurrency(request.total_amount, request.currency)}</td>
                                <td className="px-3 py-2.5">
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold',
                                      request.payment_method === 'bank' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800',
                                    )}
                                  >
                                    {request.payment_method === 'bank' ? <Landmark className="h-3.5 w-3.5" /> : <CreditCard className="h-3.5 w-3.5" />}
                                    {request.payment_method === 'bank' ? 'Nakit / IBAN' : 'Kredi kartı'}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5">
                                  <span
                                    className={cn(
                                      'inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold',
                                      request.status === 'approved'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : request.status === 'rejected'
                                          ? 'bg-rose-100 text-rose-800'
                                          : 'bg-amber-100 text-amber-800',
                                    )}
                                  >
                                    {requestStatusLabel(request.status)}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-xs text-text-muted">{formatDateTime(request.created_at)}</td>
                                <td className="px-3 py-2.5 text-right">
                                  {request.status === 'pending' ? (
                                    <div className="flex flex-wrap justify-end gap-2">
                                      <Button size="sm" onClick={() => setReviewState({ request, status: 'approved' })}>
                                        Onayla
                                      </Button>
                                      <Button size="sm" variant="ghost" onClick={() => setReviewState({ request, status: 'rejected' })}>
                                        Reddet
                                      </Button>
                                    </div>
                                  ) : (
                                    <span className="text-xs text-text-muted">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? 'Onayla'}
        tone={confirmState?.tone ?? 'primary'}
        loading={confirmLoading}
        onClose={() => setConfirmState(null)}
        onConfirm={() => void handleConfirmAction()}
      />

      <ConfirmDialog
        open={Boolean(reviewState)}
        title={reviewState?.status === 'approved' ? 'Ödeme onaylansın mı?' : 'Ödeme reddedilsin mi?'}
        description={
          reviewState
            ? reviewState.status === 'approved'
              ? (() => {
                  const op = describeLicenseActivationRequest(reviewState.request);
                  return `${op.title}. ${op.periodLine} Onay sonrası lisans kaydı güncellenir.`;
                })()
              : 'Talep reddedilecek. Müşteri yöneticisi yeni bir ödeme talebi oluşturabilir; lisans ancak onay sonrası başlar.'
            : ''
        }
        confirmLabel={reviewState?.status === 'approved' ? 'Onayla' : 'Reddet'}
        tone={reviewState?.status === 'approved' ? 'primary' : 'danger'}
        loading={reviewLoading}
        onClose={() => setReviewState(null)}
        onConfirm={() => void handleReview()}
      />
    </>
  );
}
