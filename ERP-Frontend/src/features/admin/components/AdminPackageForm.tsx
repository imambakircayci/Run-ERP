'use client';

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  LayoutGrid,
  Layers3,
  ListChecks,
  ReceiptText,
} from 'lucide-react';
import Input from '@/components/ui/Input';
import type {
  AuthorizationCatalogResponse,
  PermissionCatalogItem,
  PermissionPackageItemPayload,
} from '@/types';
import { getAssignablePermissionGroups } from '@/features/authorization/permissionRegistry';
import { cn } from '@/utils/cn';

export type AdminPackageFormState = {
  name: string;
  description: string;
  currency: string;
  durationMonths: number;
  basePrice: number;
  isActive: boolean;
  items: PermissionPackageItemPayload[];
};

type AdminPackageFormProps = {
  value: AdminPackageFormState;
  catalog: AuthorizationCatalogResponse | null;
  onChange: (next: AdminPackageFormState) => void;
  disabled?: boolean;
};

export default function AdminPackageForm({
  value,
  catalog,
  onChange,
  disabled = false,
}: AdminPackageFormProps) {
  const groups = useMemo(
    () => getAssignablePermissionGroups(catalog?.permissions),
    [catalog?.permissions],
  );
  const [activeGroup, setActiveGroup] = useState<string | null>(null);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  /** Ekranlar / Sekmeler / İşlemler — açık/kapalı React ile sabitlenir (varsayılan kapalı). */
  const [permissionSectionOpen, setPermissionSectionOpen] = useState<Record<string, boolean>>({});

  const selectedItems = useMemo(() => value.items, [value.items]);
  const resolvedActiveGroup = useMemo(() => {
    if (activeGroup && groups.some((group) => group.group === activeGroup)) {
      return activeGroup;
    }
    return groups[0]?.group ?? null;
  }, [activeGroup, groups]);
  const activeGroupData = groups.find((group) => group.group === resolvedActiveGroup) ?? groups[0] ?? null;
  const defaultSelectedCount = selectedItems.filter((item) => item.is_default_selected).length;

  const itemsTotalPrice = selectedItems.reduce((sum, item) => sum + Number(item.unit_price || 0), 0);
  const numberInputClassName =
    'w-full appearance-none rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm font-semibold tabular-nums text-text-heading shadow-[0_2px_8px_rgba(15,23,42,0.04)] outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/15 disabled:cursor-not-allowed disabled:bg-slate-100 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';

  function getGroupPermissions(group: {
    screens: PermissionCatalogItem[];
    tabs: PermissionCatalogItem[];
    actions: PermissionCatalogItem[];
  }) {
    return [...group.screens, ...group.tabs, ...group.actions];
  }

  function isGroupEnabled(group: {
    screens: PermissionCatalogItem[];
    tabs: PermissionCatalogItem[];
    actions: PermissionCatalogItem[];
  }) {
    const permissionKeys = getGroupPermissions(group).map((item) => item.key);
    if (!permissionKeys.length) {
      return false;
    }
    return permissionKeys.every((permissionKey) =>
      value.items.some((item) => item.permission_key === permissionKey),
    );
  }

  function isPermissionInPackage(permissionKey: string) {
    return value.items.some((item) => item.permission_key === permissionKey);
  }

  function togglePermissionInPackage(permission: PermissionCatalogItem, include: boolean) {
    if (!include) {
      onChange({
        ...value,
        items: value.items.filter((item) => item.permission_key !== permission.key),
      });
      setPriceDrafts((prev) => {
        const next = { ...prev };
        delete next[permission.key];
        return next;
      });
      return;
    }
    if (value.items.some((item) => item.permission_key === permission.key)) {
      return;
    }
    onChange({
      ...value,
      items: [
        ...value.items,
        {
          permission_key: permission.key,
          unit_price: 0,
          is_default_selected: false,
        },
      ],
    });
  }

  function toggleGroup(group: {
    screens: PermissionCatalogItem[];
    tabs: PermissionCatalogItem[];
    actions: PermissionCatalogItem[];
  }, checked: boolean) {
    const permissions = getGroupPermissions(group);
    const permissionKeys = new Set(permissions.map((item) => item.key));
    if (!checked) {
      onChange({
        ...value,
        items: value.items.filter((item) => !permissionKeys.has(item.permission_key)),
      });
      return;
    }

    const nextItems = [...value.items];
    for (const permission of permissions) {
      if (!nextItems.some((item) => item.permission_key === permission.key)) {
        nextItems.push({
          permission_key: permission.key,
          unit_price: 0,
          is_default_selected: false,
        });
      }
    }
    onChange({ ...value, items: nextItems });
  }

  function updateItem(permissionKey: string, patch: Partial<PermissionPackageItemPayload>) {
    const existing = value.items.find((item) => item.permission_key === permissionKey);
    const base: PermissionPackageItemPayload = existing ?? {
      permission_key: permissionKey,
      unit_price: 0,
      is_default_selected: false,
    };
    const nextItem = { ...base, ...patch };
    const nextItems = value.items.some((item) => item.permission_key === permissionKey)
      ? value.items.map((item) => (item.permission_key === permissionKey ? nextItem : item))
      : [...value.items, nextItem];
    onChange({ ...value, items: nextItems });
  }

  function normalizePriceInput(rawValue: string) {
    const normalizedDecimal = rawValue.replace(',', '.');
    let cleaned = '';
    let hasDot = false;
    for (const char of normalizedDecimal) {
      if (char >= '0' && char <= '9') {
        cleaned += char;
        continue;
      }
      if (char === '.' && !hasDot) {
        cleaned += char;
        hasDot = true;
      }
    }
    if (!cleaned) {
      return '';
    }
    if (cleaned.startsWith('.')) {
      cleaned = `0${cleaned}`;
    }
    const [integerPart, decimalPart] = cleaned.split('.');
    const safeIntegerPart = integerPart.replace(/^0+(?=\d)/, '') || '0';
    return decimalPart !== undefined ? `${safeIntegerPart}.${decimalPart}` : safeIntegerPart;
  }

  function getPriceInputValue(permissionKey: string, unitPrice: number) {
    return priceDrafts[permissionKey] ?? String(unitPrice || 0);
  }

  function handlePriceChange(permissionKey: string, rawValue: string) {
    setPriceDrafts((prev) => ({
      ...prev,
      [permissionKey]: normalizePriceInput(rawValue),
    }));
  }

  function commitPrice(permissionKey: string) {
    const draftValue = priceDrafts[permissionKey];
    if (draftValue === undefined) {
      return;
    }
    const normalizedValue = normalizePriceInput(draftValue);
    updateItem(permissionKey, {
      unit_price: Number(normalizedValue || 0),
    });
    setPriceDrafts((prev) => {
      const next = { ...prev };
      delete next[permissionKey];
      return next;
    });
  }

  function renderPermissionCard(permission: PermissionCatalogItem) {
    const included = isPermissionInPackage(permission.key);
    const selected = value.items.find((item) => item.permission_key === permission.key) ?? {
      permission_key: permission.key,
      unit_price: 0,
      is_default_selected: false,
    };

    return (
      <div
        key={permission.key}
        className={cn(
          'rounded-2xl border p-4 transition-all duration-200',
          included
            ? 'border-primary/20 bg-white shadow-[0_8px_30px_-12px_rgba(27,108,242,0.2)] ring-1 ring-primary/10'
            : 'border-slate-200/90 bg-slate-50/60 hover:border-slate-300/90',
        )}
      >
        <label className="mb-3 flex cursor-pointer items-start gap-3 rounded-xl border border-dashed border-slate-200/90 bg-white/70 px-3 py-2 transition hover:border-primary/30 hover:bg-primary-soft/25">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/30"
            checked={included}
            disabled={disabled}
            onChange={(e) => togglePermissionInPackage(permission, e.target.checked)}
          />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-text-heading">Pakete dahil et</span>
            <span className="mt-0.5 block text-xs text-text-muted">
              Seçildiğinde birim bedel ve varsayılan durum uygulanır.
            </span>
          </span>
        </label>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-text-heading">{permission.label}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-600">
                {permission.kind === 'screen'
                  ? 'Ekran'
                  : permission.kind === 'tab'
                    ? 'Sekme'
                    : 'İşlem'}
              </span>
            </span>
            <span className="mt-1 block text-xs text-text-muted">
              {permission.description || 'Bu hizmet paket bedeline dahil edilir.'}
            </span>
          </div>

          <div className="grid gap-3 lg:min-w-[420px] lg:grid-cols-[1fr_0.9fr]">
            <div
              className={cn(
                'rounded-xl border p-3',
                included
                  ? 'border-primary/15 bg-gradient-to-br from-white to-primary-soft/20'
                  : 'border-slate-200 bg-slate-100/90',
              )}
            >
              <div className="mb-2 flex items-start justify-between gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                    Birim fiyat
                  </label>
                  <p className="mt-1 text-xs text-text-muted">Lisans dönemi için birim bedel</p>
                </div>
                <span className="rounded-full border border-primary/10 bg-primary-soft px-2.5 py-1 text-[11px] font-semibold text-primary">
                  {value.currency}
                </span>
              </div>
              <div className="relative">
                <input
                  type="text"
                  inputMode="decimal"
                  value={getPriceInputValue(permission.key, selected.unit_price)}
                  disabled={disabled || !included}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => handlePriceChange(permission.key, e.target.value)}
                  onBlur={() => commitPrice(permission.key)}
                  className={`${numberInputClassName} pr-14`}
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold uppercase tracking-[0.12em] text-text-muted">
                  {value.currency}
                </span>
              </div>
            </div>

            <div
              className={cn(
                'rounded-xl border p-3',
                included ? 'border-slate-200/90 bg-white shadow-sm' : 'border-slate-200 bg-slate-100/90',
              )}
            >
              <div className="mb-2">
                <label className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                  Varsayılan seçim
                </label>
                <p className="mt-1 text-xs text-text-muted">Kayıtta önceden seçili olsun mu?</p>
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100/90 p-1">
                <button
                  type="button"
                  disabled={disabled || !included}
                  onClick={() => updateItem(permission.key, { is_default_selected: false })}
                  className={
                    !selected.is_default_selected
                      ? 'rounded-[0.95rem] bg-white px-3 py-2.5 text-sm font-semibold text-text-heading shadow-sm'
                      : 'rounded-[0.95rem] px-3 py-2.5 text-sm font-medium text-text-muted'
                  }
                >
                  Kapalı
                </button>
                <button
                  type="button"
                  disabled={disabled || !included}
                  onClick={() => updateItem(permission.key, { is_default_selected: true })}
                  className={
                    selected.is_default_selected
                      ? 'rounded-[0.95rem] bg-primary px-3 py-2.5 text-sm font-semibold text-white shadow-[0_12px_25px_rgba(0,102,204,0.22)]'
                      : 'rounded-[0.95rem] px-3 py-2.5 text-sm font-medium text-text-muted'
                  }
                >
                  Açık
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  function renderPermissionSection(
    title: string,
    items: PermissionCatalogItem[],
    sectionId: 'screens' | 'tabs' | 'actions',
  ) {
    if (!items.length) return null;

    const stateKey = `${resolvedActiveGroup ?? ''}::${sectionId}`;
    const isOpen = permissionSectionOpen[stateKey] ?? false;

    return (
      <details
        className={cn(
          'rounded-2xl border border-slate-200/80 bg-white/90 shadow-sm ring-1 ring-slate-100/80',
          isOpen ? '[&>summary_.chevron-block]:rotate-180' : '',
        )}
        open={isOpen}
        onToggle={(e) => {
          const el = e.currentTarget;
          setPermissionSectionOpen((prev) => ({ ...prev, [stateKey]: el.open }));
        }}
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-text-heading marker:content-none [&::-webkit-details-marker]:hidden hover:bg-slate-50/80">
          <span>{title}</span>
          <span className="flex items-center gap-2">
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
              {items.length} adet
            </span>
            <ChevronDown className="chevron-block h-4 w-4 shrink-0 text-text-muted transition-transform duration-200" />
          </span>
        </summary>
        <div className="space-y-3 border-t border-slate-200 p-4 pt-3">
          {items.map((item) => (
            <div key={item.key}>{renderPermissionCard(item)}</div>
          ))}
        </div>
      </details>
    );
  }

  return (
    <div className="space-y-8 p-1 sm:p-2">
      <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-gradient-to-b from-white to-slate-50/40 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.9)] ring-1 ring-slate-100 sm:p-6">
          <div className="mb-4 flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <LayoutGrid className="h-4 w-4" aria-hidden />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-text-muted">Temel bilgiler</p>
              <p className="text-sm font-semibold text-text-heading">Paket tanımı</p>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Input
              label="Paket adı"
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              placeholder="Örn. Başlangıç, Standart, Kurumsal"
              disabled={disabled}
            />
            <Input
              label="Para birimi"
              value={value.currency}
              onChange={(e) => onChange({ ...value, currency: e.target.value.toUpperCase().slice(0, 3) })}
              placeholder="TRY"
              disabled={disabled}
            />
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-800">Lisans süresi (ay)</label>
              <input
                type="number"
                min={1}
                max={60}
                value={value.durationMonths}
                disabled={disabled}
                onChange={(e) => onChange({ ...value, durationMonths: Number(e.target.value || 12) })}
                className={numberInputClassName}
              />
            </div>
          </div>

          <div className="mt-4">
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-3 text-sm font-medium text-text-heading shadow-sm transition hover:border-primary/20">
              <input
                type="checkbox"
                checked={value.isActive}
                disabled={disabled}
                onChange={(e) => onChange({ ...value, isActive: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/25"
              />
              <span>Paketi müşteri tekliflerinde göster</span>
            </label>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary-soft/40 via-white to-indigo-50/30 p-5 shadow-sm ring-1 ring-primary/10 sm:p-6">
          <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-primary/10 blur-2xl" aria-hidden />
          <p className="relative text-[11px] font-semibold uppercase tracking-[0.2em] text-primary/90">Canlı özet</p>
          <div className="relative mt-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
            <div className="rounded-xl border border-white/80 bg-white/85 p-3.5 shadow-sm backdrop-blur-sm">
              <div className="flex items-center gap-2 text-primary">
                <Layers3 className="h-4 w-4 shrink-0" />
                <span className="text-[10px] font-bold uppercase tracking-[0.12em]">Seçilen kalem</span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-text-heading">
                {selectedItems.length}
              </p>
            </div>
            <div className="rounded-xl border border-white/80 bg-white/85 p-3.5 shadow-sm backdrop-blur-sm">
              <div className="flex items-center gap-2 text-emerald-700">
                <ReceiptText className="h-4 w-4 shrink-0" />
                <span className="text-[10px] font-bold uppercase tracking-[0.12em]">Tutar</span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-text-heading">
                {itemsTotalPrice.toFixed(2)}
              </p>
            </div>
            <div className="rounded-xl border border-white/80 bg-white/85 p-3.5 shadow-sm backdrop-blur-sm">
              <div className="flex items-center gap-2 text-amber-700">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span className="text-[10px] font-bold uppercase tracking-[0.12em]">Varsayılan</span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-text-heading">
                {defaultSelectedCount}
              </p>
            </div>
          </div>
          <p className="relative mt-4 border-t border-primary/10 pt-3 text-sm text-text-body">
            Seçilen kalemlerin toplam birim bedeli:{' '}
            <span className="font-bold text-text-heading">
              {itemsTotalPrice.toFixed(2)} {value.currency}
            </span>
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm ring-1 ring-slate-100">
        <div className="border-b border-slate-100 p-5 sm:p-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-md">
              <ListChecks className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-text-heading">Paket kalemleri</h2>
              <p className="mt-1 text-sm text-text-body">
                Aşağıdan modül seçin; her modülün altında{' '}
                <strong className="text-text-heading">Ekranlar</strong>, <strong className="text-text-heading">Sekmeler</strong>{' '}
                ve <strong className="text-text-heading">İşlemler</strong> bölümlerini açarak kalem ekleyebilir veya{' '}
                <strong className="text-text-heading">Tümünü ekle</strong> ile modülü toplu ekleyebilirsiniz.
              </p>
            </div>
          </div>
        </div>

        {!groups.length ? (
          <div className="px-5 pb-6 sm:px-6">
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-12 text-center text-sm text-text-muted">
              Modül tanımları yüklenemedi. Sayfayı yenileyip tekrar deneyin; sorun sürerse sistem yöneticinize bildirin.
            </div>
          </div>
        ) : (
          <div className="space-y-5 p-5 sm:p-6 sm:pt-5">
            <div>
              <p className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">Modüller</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {groups.map((group) => {
                const groupEnabled = isGroupEnabled(group);
                const allKeys = getGroupPermissions(group).map((p) => p.key);
                const selectedInGroup = allKeys.filter((k) => value.items.some((i) => i.permission_key === k)).length;
                const pct = allKeys.length ? Math.round((selectedInGroup / allKeys.length) * 100) : 0;
                const isActive = resolvedActiveGroup === group.group;

                return (
                  <div
                    key={group.group}
                    className={cn(
                      'flex min-w-0 flex-col gap-2 rounded-2xl border px-3 py-2.5 transition-all',
                      isActive
                        ? 'border-primary/35 bg-white shadow-[0_12px_32px_-16px_rgba(27,108,242,0.35)] ring-2 ring-primary/15'
                        : 'border-slate-200/90 bg-slate-50/50 hover:border-slate-300',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveGroup(group.group)}
                        className="min-w-0 text-left text-sm font-bold leading-snug text-text-heading"
                      >
                        {group.group}
                      </button>
                      <span
                        className={cn(
                          'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums',
                          groupEnabled ? 'bg-primary text-white' : 'bg-slate-200/90 text-slate-700',
                        )}
                      >
                        {selectedInGroup}/{allKeys.length}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-primary to-sky-500 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleGroup(group, !groupEnabled)}
                      className={cn(
                        'w-full rounded-lg py-1.5 text-[11px] font-bold transition',
                        groupEnabled
                          ? 'bg-primary/10 text-primary hover:bg-primary/15'
                          : 'bg-white text-text-heading ring-1 ring-slate-200 hover:bg-slate-50',
                      )}
                    >
                      {groupEnabled ? 'Tümü pakette' : 'Tümünü ekle'}
                    </button>
                  </div>
                );
              })}
              </div>
            </div>

            {activeGroupData && (
              <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-b from-slate-50/80 to-white p-4 shadow-inner ring-1 ring-slate-100 sm:p-5">
                <div className="flex flex-col gap-4 rounded-xl border border-white bg-white/90 p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-base font-bold text-text-heading">{activeGroupData.group}</h3>
                    <p className="mt-1 text-sm text-text-body">
                      Tek tek seçebilir veya tüm modülü ekleyip sonra düzenleyebilirsiniz.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleGroup(activeGroupData, !isGroupEnabled(activeGroupData))}
                    className={cn(
                      'inline-flex shrink-0 items-center justify-center rounded-xl px-5 py-2.5 text-sm font-bold transition',
                      isGroupEnabled(activeGroupData)
                        ? 'bg-slate-900 text-white shadow-lg hover:bg-slate-800'
                        : 'bg-primary text-white shadow-[0_12px_28px_rgba(0,102,204,0.28)] hover:brightness-105',
                    )}
                  >
                    {isGroupEnabled(activeGroupData) ? 'Modülü kaldır' : 'Modülün tamamını ekle'}
                  </button>
                </div>

                <div className="mt-5 space-y-4">
                  {renderPermissionSection('Ekranlar', activeGroupData.screens, 'screens')}
                  {renderPermissionSection('Sekmeler', activeGroupData.tabs, 'tabs')}
                  {renderPermissionSection('İşlemler', activeGroupData.actions, 'actions')}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
