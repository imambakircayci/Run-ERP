'use client';

/**
 * RUN ERP sidebar — Geist dizayn (shell.jsx) birebir uyarlama.
 *
 * Tasarım: claude.ai/design "RUN ERP — Cari & Finans" handoff bundle.
 *
 * Yapı:
 *   - Brand (R logo + RUN ERP + alt başlık)
 *   - Scrollable nav: her sidebar item bir grup başlığı; altında o item'ın
 *     section_root'ı altındaki rotalar (match_prefix olmayanlar) listelenir.
 *   - Aktif item: sol vertical stripe + primary-soft bg
 *   - Footer: user kartı (avatar + ad + rol + logout)
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, LogOut, Star, X } from 'lucide-react';
import {
  mapCatalogRoute,
  type AppRouteDefinition,
} from '@/features/authorization/navigationCatalog';
import type { CatalogRouteItem } from '@/types';
import { classifyHref } from './navGroups';

export type RunErpSidebarUser = {
  full_name: string;
  email?: string;
  is_superuser?: boolean;
  is_primary_admin?: boolean;
};

type Props = {
  /** show_in_sidebar=true olan top-level rotalar (her biri bir sidebar grubu olur) */
  items: AppRouteDefinition[];
  /** Tüm katalog rotaları — children'ı çıkarmak için */
  allRoutes: CatalogRouteItem[];
  isActive: (href: string) => boolean;
  pathname: string;
  user: RunErpSidebarUser;
  onLogout: () => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
  tenantName?: string | null;
  /** Kullanıcının favori rota id'leri. */
  favoriteRouteIds: string[];
  /** Bir rotayı favoriye ekle/çıkar. */
  onToggleFavorite: (routeId: string) => void;
};

function userInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'K';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function userRoleLabel(user: RunErpSidebarUser): string {
  if (user.is_superuser) return 'Yönetici';
  if (user.is_primary_admin) return 'Birincil yönetici';
  return 'Kullanıcı';
}

/**
 * Sidebar'dan tamamen gizlenen rotalar. URL'ler erişilebilir kalır
 * (liste sayfalarındaki "Hızlı eylemler" panelinden açılırlar) ama
 * sol menüde ayrı bir satır olarak görünmezler.
 */
const HIDDEN_SIDEBAR_HREFS: ReadonlySet<string> = new Set<string>([
  // Stok süreç aksiyonları — liste sayfalarındaki "Hızlı eylemler" panelinden açılır
  '/dashboard/stock/hareket-yeni',
  '/dashboard/stock/sifirlama',
  '/dashboard/stock/transfer',
  '/dashboard/stock/depo-transfer',
  '/dashboard/materials/mal-kabul',
  // Stok ana sayfası — ayrı bir sidebar satırı olarak yer almasın
  '/dashboard/stock',
]);

/** Bir top-level item için section_root altındaki çocuk rotaları çıkar. */
function getChildrenForItem(
  item: AppRouteDefinition,
  allRoutes: CatalogRouteItem[],
): AppRouteDefinition[] {
  const children = allRoutes
    .filter(
      (r) =>
        r.section_root === item.href &&
        r.href !== item.href &&
        !r.match_prefix && // dinamik [id] rotaları sidebar'da gösterme
        !HIDDEN_SIDEBAR_HREFS.has(r.href) &&
        !r.hidden_in_sidebar, // erişilebilir ama menüde gizli rotalar (örn. oluşturma ekranları)
    )
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'tr'))
    .map(mapCatalogRoute);
  return children;
}

/* ------------------------- Alt-grup tanımları -------------------------
   Bazı sidebar grupları (örn. Finans Yönetimi) tek seviye yerine
   alt-gruplara bölünür. Burada `rootHref` ana grup, `subgroups` o grup
   içindeki alt-başlıklar ve hangi href prefix'lerini içerdikleri. */

type SubGroupDef = {
  label: string;
  /** Bu alt-gruba dahil edilecek href prefix'leri. */
  prefixes: string[];
};

/**
 * Her zaman açık (sabit) tutulan, kullanıcı katlayamadığı gruplar (section_root href).
 *
 * Şu an boş — tüm root grupları akordeon davranışına tabi: bir grup açılınca
 * diğerleri otomatik kapanır. Bir grubu daima açık (akordeon dışı) tutmak için
 * href'ini bu set'e ekleyin.
 */
const FIXED_OPEN_GROUPS = new Set<string>();

/** Grup başlığı override'ı: kök rota label'ından farklı bir başlık göstermek için. */
const GROUP_LABEL_OVERRIDE: Record<string, string> = {
  '/dashboard/sales': 'Satış Süreçleri',
};

const SUBGROUPS_BY_ROOT: Record<string, SubGroupDef[]> = {
  '/dashboard/finance-management': [
    { label: 'Kasa', prefixes: ['/dashboard/finance-management/kasa'] },
    { label: 'Banka', prefixes: ['/dashboard/finance-management/banka'] },
    { label: 'POS', prefixes: ['/dashboard/finance-management/pos'] },
    { label: 'Çek', prefixes: ['/dashboard/cek'] },
  ],
  '/dashboard/materials': [
    { label: 'Depo Yönetimi', prefixes: ['/dashboard/materials/depolar'] },
    { label: 'Gruplar ve Birimler', prefixes: ['/dashboard/materials/gruplar'] },
    // Malzeme listesi + Stok bakiyeleri + Hareket listesi artık alt-grup başlığı
    // olmadan, doğrudan MALZEMELER ana grubu altında düz satırlar olarak çıkar
    // (bu yüzden subgroup tanımına dahil edilmezler — topRoutes'a düşerler).
    //
    // Stok hareketi / sıfırlama / malzeme transferi / depolar arası transfer / mal kabul
    // aksiyonları sidebar'dan kaldırıldı; listelerdeki "Hızlı eylemler" panelinden açılır.
    //
    // Tek rota → düz satır olarak çizilir, etiketi rota label'ı ("Paketler ve Reçeteler").
    // Paket / reçete oluşturma aksiyonları artık listenin hızlı eylemler panelinde.
    { label: 'Paketler ve Reçeteler', prefixes: ['/dashboard/materials/paket-ve-recete'] },
  ],
};

type SidebarSubGroup = {
  /** Alt-grup başlığı (örn. "Kasa") */
  label: string;
  /** Stable key */
  key: string;
  /** Alt-gruptaki rotalar (sıralı) */
  routes: AppRouteDefinition[];
};

type SidebarGroup = {
  /** Group başlığı (uppercase) — top-level item'ın label'ı */
  label: string;
  /** Grup için stable key */
  key: string;
  /** Section root href (active highlight için) */
  rootHref: string;
  /** Alt-gruplara ayrılmamış doğrudan rotalar (root + virman/nakit-akış vb.) */
  topRoutes: AppRouteDefinition[];
  /** Varsa alt-gruplar (Kasa, Banka, POS, Çek) — yoksa [] */
  subgroups: SidebarSubGroup[];
};

function splitIntoSubgroups(
  rootHref: string,
  routes: AppRouteDefinition[],
): { topRoutes: AppRouteDefinition[]; subgroups: SidebarSubGroup[] } {
  const defs = SUBGROUPS_BY_ROOT[rootHref];
  if (!defs) return { topRoutes: routes, subgroups: [] };
  const topRoutes: AppRouteDefinition[] = [];
  const buckets: Record<string, AppRouteDefinition[]> = {};
  for (const def of defs) buckets[def.label] = [];
  outer: for (const r of routes) {
    for (const def of defs) {
      for (const p of def.prefixes) {
        if (r.href === p || r.href.startsWith(`${p}/`)) {
          buckets[def.label].push(r);
          continue outer;
        }
      }
    }
    topRoutes.push(r);
  }
  const subgroups: SidebarSubGroup[] = defs
    .map((def) => ({
      label: def.label,
      key: `${rootHref}::${def.label}`,
      routes: buckets[def.label],
    }))
    .filter((s) => s.routes.length > 0);
  return { topRoutes, subgroups };
}

export default function RunErpSidebar({
  items,
  allRoutes,
  isActive,
  pathname,
  user,
  onLogout,
  mobileOpen,
  onMobileClose,
  tenantName,
  favoriteRouteIds,
  onToggleFavorite,
}: Props) {
  const favoriteSet = useMemo(() => new Set(favoriteRouteIds), [favoriteRouteIds]);

  /** Her top-level item için bir grup oluştur. */
  const groups = useMemo<SidebarGroup[]>(() => {
    return items.map((item) => {
      const children = getChildrenForItem(item, allRoutes);
      // Satınalma, Malzeme ve e-Belge bölümlerinde kök satır gösterilmez: grup
      // yalnızca başlık + alt ekranlardan (alt-gruplardan) oluşur.
      const hideRootRow =
        (item.href === '/dashboard/procurement' ||
          item.href === '/dashboard/materials' ||
          item.href === '/dashboard/e-belge') &&
        children.length > 0;
      const routes = hideRootRow
        ? children
        : children.length > 0
          ? [item, ...children]
          : [item];
      const { topRoutes, subgroups } = splitIntoSubgroups(item.href, routes);
      return {
        label: GROUP_LABEL_OVERRIDE[item.href] ?? item.label,
        key: item.href,
        rootHref: item.href,
        topRoutes,
        subgroups,
      };
    });
  }, [items, allRoutes]);

  const allGroupRoutes = (g: SidebarGroup) => [
    ...g.topRoutes,
    ...g.subgroups.flatMap((s) => s.routes),
  ];

  const activeGroupKey = useMemo(() => {
    for (const g of groups) {
      if (allGroupRoutes(g).some((r) => isActive(r.href))) return g.key;
    }
    // Fallback: pathname'in href prefix'ine göre en yakın grubu seç
    for (const g of groups) {
      if (pathname === g.rootHref || pathname.startsWith(`${g.rootHref}/`)) return g.key;
    }
    void classifyHref; // navGroups helper'ı şu an kullanılmıyor ama dış API olarak duruyor
    return groups[0]?.key ?? '';
  }, [groups, isActive, pathname]);

  /**
   * Root grupları için akordeon: aynı anda en fazla bir grup açık olur
   * (FIXED_OPEN_GROUPS her zaman açık ve bu sayıya dahil değildir).
   *
   * - `undefined` → kullanıcı henüz dokunmadı; aktif rota hangi grupta ise
   *   o grup açık görünür.
   * - `null`      → kullanıcı açık olan grubu kapattı; hiçbir grup açık değil.
   * - `key`       → o key'li grup açık, diğer (non-fixed) gruplar kapalı.
   */
  const [openKey, setOpenKey] = useState<string | null | undefined>(undefined);

  /** Alt-grup (örn. Kasa, Banka, POS, Çek) toggle override'ları — bağımsız davranır. */
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});

  function isGroupOpen(key: string): boolean {
    if (FIXED_OPEN_GROUPS.has(key)) return true;
    if (openKey === undefined) return key === activeGroupKey;
    return openKey === key;
  }

  function toggleGroup(key: string) {
    if (FIXED_OPEN_GROUPS.has(key)) return;
    setOpenKey((prev) => {
      // İlk dokunuştan önce aktif rota hangi grupta ise o grup açık sayılır.
      const currentOpen = prev === undefined ? activeGroupKey : prev;
      // Açık gruba yeniden tıkla → kapat; başka gruba tıkla → o grubu aç,
      // diğerleri otomatik kapanır.
      return currentOpen === key ? null : key;
    });
  }

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/35 backdrop-blur-[2px] lg:hidden"
          onClick={onMobileClose}
          aria-hidden
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[248px] shrink-0 flex-col border-r border-border-soft px-3.5 py-4 transition-transform lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{
          background: 'linear-gradient(180deg, #ffffff, rgba(248,251,255,0.86))',
        }}
        aria-label="Ana menü"
      >
        {/* Brand */}
        <div className="flex items-center gap-2.5 px-1.5 pb-2 pt-1">
          <div
            className="grid h-[38px] w-[38px] place-items-center rounded-[10px] text-[13px] font-bold text-white"
            style={{
              background: 'linear-gradient(135deg,#002d62,#0066cc 70%,#00a8e8)',
              letterSpacing: '0.5px',
              boxShadow: '0 8px 22px rgba(0,102,204,0.30)',
            }}
          >
            R
          </div>
          <div className="min-w-0 flex-1 leading-[1.1]">
            <div className="text-[13.5px] font-bold tracking-[0.24em] text-[color:var(--ink)]">RUN ERP</div>
            <div className="text-[11px] text-[color:var(--ink-3)]">Kurumsal operasyon</div>
          </div>
          <button
            type="button"
            onClick={onMobileClose}
            className="-mr-1 p-1 text-[color:var(--ink-3)] lg:hidden"
            aria-label="Menüyü kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable nav */}
        <nav className="min-h-0 flex-1 overflow-y-auto pr-0.5">
          <div className="flex flex-col gap-1">
            {groups.map((group) => {
              const isOpen = isGroupOpen(group.key);
              const isFixed = FIXED_OPEN_GROUPS.has(group.key);
              const groupHasActive = allGroupRoutes(group).some((r) => isActive(r.href));
              const groupFavCount = allGroupRoutes(group).filter((r) => favoriteSet.has(r.id)).length;
              // Alt sayfası olmayan grup (örn. Genel Bakış, Şube Yönetimi): grup başlığı/ağacı
              // yerine doğrudan tek bir düz satır (obje) olarak gösterilir.
              const singleRoute =
                group.subgroups.length === 0 &&
                group.topRoutes.length === 1 &&
                group.topRoutes[0].href === group.rootHref
                  ? group.topRoutes[0]
                  : null;
              if (singleRoute) {
                return (
                  <NavRow
                    key={group.key}
                    route={singleRoute}
                    active={isActive(singleRoute.href)}
                    onClick={onMobileClose}
                    isFavorite={favoriteSet.has(singleRoute.id)}
                    onToggleFavorite={onToggleFavorite}
                  />
                );
              }
              return (
                <div key={group.key}>
                  {/* Grup başlığı */}
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.key)}
                    disabled={isFixed}
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.07em] transition ${
                      isFixed ? 'cursor-default' : 'hover:bg-[rgba(15,45,98,0.04)]'
                    }`}
                    style={{
                      color: groupHasActive ? 'var(--primary-strong)' : 'var(--ink-4)',
                    }}
                  >
                    <span className="flex-1">{group.label}</span>
                    <span
                      className="flex items-center gap-0.5 rounded-full px-1.5 py-px font-mono text-[9.5px]"
                      style={{
                        background: groupFavCount > 0 ? 'rgba(245,158,11,0.14)' : 'var(--neutral-soft, #f1f5f9)',
                        color: groupFavCount > 0 ? '#b45309' : 'var(--ink-4)',
                      }}
                      title={`${groupFavCount} favori uygulama`}
                    >
                      <Star
                        className="h-2.5 w-2.5"
                        strokeWidth={2}
                        fill={groupFavCount > 0 ? '#f59e0b' : 'none'}
                        style={{ color: groupFavCount > 0 ? '#f59e0b' : 'var(--ink-4)' }}
                      />
                      {groupFavCount > 0 ? groupFavCount : null}
                    </span>
                    {!isFixed && (
                      <ChevronDown
                        className="h-3 w-3 transition-transform"
                        style={{
                          transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
                          color: 'var(--ink-4)',
                        }}
                      />
                    )}
                  </button>

                  {/* Grup item'ları — root row (varsa) önce, alt-gruplar ortada, ek
                       bağımsız satırlar (Virman, Nakit akış vb.) en sonda. */}
                  {isOpen && (
                    <div className="mb-1.5 mt-0.5 flex flex-col gap-px">
                      {group.topRoutes
                        .filter((r) => r.href === group.rootHref)
                        .map((r) => (
                          <NavRow
                            key={r.href}
                            route={r}
                            active={isActive(r.href)}
                            onClick={onMobileClose}
                            isFavorite={favoriteSet.has(r.id)}
                            onToggleFavorite={onToggleFavorite}
                          />
                        ))}

                      {group.subgroups.map((sg) =>
                        sg.routes.length === 1 ? (
                          // Tek ekranlık alt grup (örn. Depo Yönetimi): açılır ağaç yerine düz satır.
                          <NavRow
                            key={sg.key}
                            route={sg.routes[0]}
                            active={isActive(sg.routes[0].href)}
                            onClick={onMobileClose}
                            isFavorite={favoriteSet.has(sg.routes[0].id)}
                            onToggleFavorite={onToggleFavorite}
                          />
                        ) : (
                          <SubGroup
                            key={sg.key}
                            subgroup={sg}
                            isActive={isActive}
                            onMobileClose={onMobileClose}
                            parentOverrides={overrides}
                            setParentOverrides={setOverrides}
                            favoriteSet={favoriteSet}
                            onToggleFavorite={onToggleFavorite}
                          />
                        ),
                      )}

                      {group.topRoutes
                        .filter((r) => r.href !== group.rootHref)
                        .map((r) => (
                          <NavRow
                            key={r.href}
                            route={r}
                            active={isActive(r.href)}
                            onClick={onMobileClose}
                            isFavorite={favoriteSet.has(r.id)}
                            onToggleFavorite={onToggleFavorite}
                          />
                        ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </nav>

        {/* dummy: end of nav */}
        {/* Footer user card */}
        <div className="mt-1 border-t border-border-soft pt-2.5">
          <div className="flex items-center gap-2.5 px-1.5 py-1.5">
            <div
              className="grid h-[30px] w-[30px] place-items-center rounded-full text-[12px] font-bold"
              style={{
                background: 'linear-gradient(135deg,#dbeafe,#bfdbfe)',
                color: 'var(--primary-strong)',
              }}
            >
              {userInitials(user.full_name)}
            </div>
            <div className="min-w-0 flex-1 leading-[1.15]">
              <div className="truncate text-[12.5px] font-semibold text-[color:var(--ink)]">{user.full_name}</div>
              <div className="truncate text-[11px] text-[color:var(--ink-3)]">
                {tenantName ? `${tenantName} · ${userRoleLabel(user)}` : userRoleLabel(user)}
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="grid h-7 w-7 place-items-center rounded-lg text-[color:var(--ink-3)] transition hover:bg-red-50 hover:text-[color:var(--error)]"
              aria-label="Çıkış yap"
              title="Çıkış yap"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

/* ============================ Sub-components ============================ */

function NavRow({
  route,
  active,
  onClick,
  indent,
  isFavorite,
  onToggleFavorite,
}: {
  route: AppRouteDefinition;
  active: boolean;
  onClick: () => void;
  indent?: boolean;
  isFavorite: boolean;
  onToggleFavorite: (routeId: string) => void;
}) {
  const Icon = route.icon;
  return (
    <div className="group/navrow relative">
      <Link
        href={route.href}
        onClick={onClick}
        className={`relative flex items-center gap-2.5 rounded-lg py-2 pr-8 text-[13px] transition ${
          active ? '' : 'group-hover/navrow:bg-[rgba(15,45,98,0.05)]'
        }`}
        style={{
          background: active ? 'var(--primary-soft)' : 'transparent',
          color: active ? 'var(--primary-strong)' : 'var(--ink-2)',
          fontWeight: active ? 600 : 500,
          paddingLeft: indent ? 22 : 10,
        }}
      >
        {active && (
          <span
            aria-hidden
            className="absolute -left-[14px] bottom-1.5 top-1.5 w-[3px] rounded-r"
            style={{ background: 'linear-gradient(180deg,var(--primary),var(--primary-glow))' }}
          />
        )}
        <Icon
          className="h-[15px] w-[15px] shrink-0"
          strokeWidth={1.75}
          style={{ color: active ? 'var(--primary)' : 'var(--ink-3)' }}
        />
        <span className="min-w-0 flex-1 truncate">{route.label}</span>
      </Link>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onToggleFavorite(route.id);
        }}
        className={`absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded transition hover:bg-[rgba(245,158,11,0.16)] ${
          isFavorite
            ? 'opacity-100'
            : 'opacity-0 focus-visible:opacity-100 group-hover/navrow:opacity-100'
        }`}
        aria-label={isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
        title={isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
      >
        <Star
          className="h-3.5 w-3.5"
          strokeWidth={2}
          fill={isFavorite ? '#f59e0b' : 'none'}
          style={{ color: isFavorite ? '#f59e0b' : 'var(--ink-4)' }}
        />
      </button>
    </div>
  );
}

function SubGroup({
  subgroup,
  isActive,
  onMobileClose,
  parentOverrides,
  setParentOverrides,
  favoriteSet,
  onToggleFavorite,
}: {
  subgroup: SidebarSubGroup;
  isActive: (href: string) => boolean;
  onMobileClose: () => void;
  parentOverrides: Record<string, boolean>;
  setParentOverrides: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  favoriteSet: Set<string>;
  onToggleFavorite: (routeId: string) => void;
}) {
  const hasActive = subgroup.routes.some((r) => isActive(r.href));
  const favCount = subgroup.routes.filter((r) => favoriteSet.has(r.id)).length;
  const isOpen = subgroup.key in parentOverrides ? parentOverrides[subgroup.key] : hasActive;
  const toggle = () =>
    setParentOverrides((prev) => ({ ...prev, [subgroup.key]: !isOpen }));

  return (
    <div className="mt-0.5">
      <button
        type="button"
        onClick={toggle}
        className="flex w-full items-center gap-1.5 rounded-md px-2.5 py-1 text-left text-[10.5px] font-semibold uppercase tracking-[0.06em] transition hover:bg-[rgba(15,45,98,0.04)]"
        style={{
          color: hasActive ? 'var(--primary-strong)' : 'var(--ink-3)',
        }}
      >
        <ChevronDown
          className="h-3 w-3 transition-transform"
          style={{
            transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
            color: 'var(--ink-4)',
          }}
        />
        <span className="flex-1">{subgroup.label}</span>
        <span
          className="flex items-center gap-0.5 rounded-full px-1.5 py-px font-mono text-[9.5px]"
          style={{
            background: favCount > 0 ? 'rgba(245,158,11,0.14)' : 'var(--neutral-soft, #f1f5f9)',
            color: favCount > 0 ? '#b45309' : 'var(--ink-4)',
          }}
          title={`${favCount} favori uygulama`}
        >
          <Star
            className="h-2.5 w-2.5"
            strokeWidth={2}
            fill={favCount > 0 ? '#f59e0b' : 'none'}
            style={{ color: favCount > 0 ? '#f59e0b' : 'var(--ink-4)' }}
          />
          {favCount > 0 ? favCount : null}
        </span>
      </button>
      {isOpen && (
        <div className="mt-px flex flex-col gap-px">
          {subgroup.routes.map((r) => (
            <NavRow
              key={r.href}
              route={r}
              active={isActive(r.href)}
              onClick={onMobileClose}
              indent
              isFavorite={favoriteSet.has(r.id)}
              onToggleFavorite={onToggleFavorite}
            />
          ))}
        </div>
      )}
    </div>
  );
}
