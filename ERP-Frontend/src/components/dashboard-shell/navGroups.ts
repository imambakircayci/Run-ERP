/**
 * Sidebar grup sınıflandırma — backend katalogda group bilgisi olmadığı için
 * href prefix'ine göre HTML mock'undaki gruplara map'ler.
 *
 * Tasarım: claude.ai/design "RUN ERP — Cari & Finans" (shell.jsx sidebar).
 *
 * Gruplar (mock'a göre):
 *   ANA SAYFA  · CARİ YÖNETİMİ · ÇEK YÖNETİMİ · FİNANS YÖNETİMİ ·
 *   YAPILANDIRMA · SATINALMA · SATIŞ · ÜRETİM · MALZEME & BOM · MUHASEBE · SİSTEM
 */

import type { AppRouteDefinition } from '@/features/authorization/navigationCatalog';

export type NavGroupKey =
  | 'home'
  | 'cari'
  | 'cek'
  | 'finans'
  | 'config'
  | 'satinalma'
  | 'satis'
  | 'uretim'
  | 'malzeme'
  | 'muhasebe'
  | 'sistem'
  | 'diger';

export type NavGroup = {
  key: NavGroupKey;
  label: string;
  order: number;
  items: AppRouteDefinition[];
};

const GROUP_DEFS: Record<NavGroupKey, { label: string; order: number }> = {
  home:      { label: 'Ana Sayfa',         order: 0 },
  cari:      { label: 'Cari Yönetimi',     order: 1 },
  cek:       { label: 'Çek Yönetimi',      order: 2 },
  finans:    { label: 'Finans Yönetimi',   order: 3 },
  config:    { label: 'Yapılandırma',      order: 4 },
  satinalma: { label: 'Satınalma',         order: 5 },
  satis:     { label: 'Satış',             order: 6 },
  uretim:    { label: 'Üretim',            order: 7 },
  malzeme:   { label: 'Malzeme & BOM',     order: 8 },
  muhasebe:  { label: 'Muhasebe',          order: 9 },
  sistem:    { label: 'Sistem',            order: 10 },
  diger:     { label: 'Diğer',             order: 99 },
};

export function classifyHref(href: string): NavGroupKey {
  if (href === '/dashboard') return 'home';
  if (href.startsWith('/dashboard/cari')) return 'cari';
  if (href.startsWith('/dashboard/cek')) return 'cek';
  if (href.startsWith('/dashboard/finance-management')) return 'finans';
  if (href === '/dashboard/accounting/subeler' || href.startsWith('/dashboard/accounting/subeler/')) return 'config';
  if (href.startsWith('/dashboard/procurement')) return 'satinalma';
  if (href.startsWith('/dashboard/sales')) return 'satis';
  if (href.startsWith('/dashboard/production')) return 'uretim';
  if (
    href.startsWith('/dashboard/materials') ||
    href.startsWith('/dashboard/bom') ||
    href.startsWith('/dashboard/stock')
  ) return 'malzeme';
  if (href.startsWith('/dashboard/accounting')) return 'muhasebe';
  if (href.startsWith('/dashboard/settings') || href.startsWith('/dashboard/security')) return 'sistem';
  return 'diger';
}

/** Sidebar item'larını gruplara böl + sırala. Boş gruplar atlanır. */
export function groupSidebarItems(items: AppRouteDefinition[]): NavGroup[] {
  const map = new Map<NavGroupKey, AppRouteDefinition[]>();
  for (const item of items) {
    const key = classifyHref(item.href);
    const arr = map.get(key) ?? [];
    arr.push(item);
    map.set(key, arr);
  }
  const groups: NavGroup[] = [];
  for (const [key, arr] of map.entries()) {
    if (arr.length === 0) continue;
    const def = GROUP_DEFS[key];
    groups.push({ key, label: def.label, order: def.order, items: arr });
  }
  groups.sort((a, b) => a.order - b.order);
  return groups;
}
