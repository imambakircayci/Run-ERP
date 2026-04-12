'use client';

import { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, Layers3, ReceiptText } from 'lucide-react';
import Input from '@/components/ui/Input';
import type {
  AuthorizationCatalogResponse,
  PermissionCatalogItem,
  PermissionPackageItemPayload,
} from '@/types';
import { getAssignablePermissionGroups } from '@/features/authorization/permissionRegistry';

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
  /** Native <details> bazen ilk boyamada açık kalıyor; açık/kapalı React ile sabitlenir. */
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
    'w-full appearance-none rounded-2xl border border-border bg-white px-4 py-3 text-sm font-semibold text-text-heading shadow-[0_10px_24px_rgba(15,23,42,0.06)] outline-none transition focus:border-primary/35 focus:ring-2 focus:ring-primary/10 disabled:cursor-not-allowed disabled:bg-slate-100 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';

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
        className={`rounded-[1.25rem] border p-4 transition ${
          included
            ? 'border-primary/18 bg-white shadow-[0_14px_28px_rgba(8,31,72,0.05)]'
            : 'border-slate-200 bg-slate-50/70'
        }`}
      >
        <label className="mb-4 flex cursor-pointer items-start gap-3 rounded-xl border border-dashed border-slate-200 bg-white/60 px-3 py-2.5 transition hover:border-primary/25 hover:bg-primary-soft/20">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 rounded border-border text-primary"
            checked={included}
            disabled={disabled}
            onChange={(e) => togglePermissionInPackage(permission, e.target.checked)}
          />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-text-heading">Bu kalemi pakete dahil et</span>
            <span className="mt-0.5 block text-xs text-text-muted">
              İşaretlediğinizde birim fiyat ve varsayılan seçim alanları açılır; tek tek seçebilirsiniz.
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
              {permission.description || 'Bu kalem paket kapsamında fiyatlandırılır.'}
            </span>
          </div>

          <div className="grid gap-3 lg:min-w-[420px] lg:grid-cols-[1fr_0.9fr]">
            <div className={`rounded-[1.1rem] border p-3 ${included ? 'border-primary/10 bg-gradient-to-br from-white to-slate-50/90' : 'border-slate-200 bg-slate-100/90'}`}>
              <div className="mb-2 flex items-start justify-between gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                    Birim fiyat
                  </label>
                  <p className="mt-1 text-xs text-text-muted">Bu işlem için yıllık bedel</p>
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

            <div className={`rounded-[1.1rem] border p-3 ${included ? 'border-slate-200 bg-white/90' : 'border-slate-200 bg-slate-100/90'}`}>
              <div className="mb-2">
                <label className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                  Varsayılan seçim
                </label>
                <p className="mt-1 text-xs text-text-muted">Başvuruda hazır seçili gelsin mi?</p>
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
    const isOpen = permissionSectionOpen[stateKey] ?? true;

    return (
      <details
        className={`rounded-[1.15rem] border border-slate-200/90 bg-white/80 shadow-sm ${isOpen ? '[&>summary_.chevron-block]:rotate-180' : ''}`}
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
    <div className="space-y-6">
      <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-[1.5rem] border border-border bg-white p-5 shadow-sm">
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

          <div className="mt-4 grid gap-4 md:grid-cols-1">
            <label className="flex items-end gap-3 rounded-xl border border-border bg-white px-4 py-3 text-sm font-medium text-text-heading shadow-sm">
              <input
                type="checkbox"
                checked={value.isActive}
                disabled={disabled}
                onChange={(e) => onChange({ ...value, isActive: e.target.checked })}
                className="h-4 w-4 rounded border-border"
              />
              Paket aktif
            </label>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-[1.5rem] border border-primary/12 bg-primary-soft/30 p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">Paket özeti</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
              <div className="rounded-2xl border border-white/70 bg-white/80 p-4">
                <div className="flex items-center gap-2 text-primary">
                  <Layers3 className="h-4 w-4" />
                  <span className="text-xs font-semibold uppercase tracking-[0.16em]">Toplam kalem</span>
                </div>
                <p className="mt-2 text-2xl font-semibold text-text-heading">{selectedItems.length}</p>
              </div>
              <div className="rounded-2xl border border-white/70 bg-white/80 p-4">
                <div className="flex items-center gap-2 text-emerald-700">
                  <ReceiptText className="h-4 w-4" />
                  <span className="text-xs font-semibold uppercase tracking-[0.16em]">Toplam fiyat</span>
                </div>
                <p className="mt-2 text-2xl font-semibold text-text-heading">{itemsTotalPrice.toFixed(2)}</p>
              </div>
              <div className="rounded-2xl border border-white/70 bg-white/80 p-4">
                <div className="flex items-center gap-2 text-amber-700">
                  <CheckCircle2 className="h-4 w-4" />
                  <span className="text-xs font-semibold uppercase tracking-[0.16em]">Varsayılan seçili</span>
                </div>
                <p className="mt-2 text-2xl font-semibold text-text-heading">{defaultSelectedCount}</p>
              </div>
            </div>
            <p className="mt-4 text-sm text-text-body">
              Seçili permission toplamı:{' '}
              <span className="font-semibold text-text-heading">
                {itemsTotalPrice.toFixed(2)} {value.currency}
              </span>
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-[1.4rem] border border-border bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-text-heading">Paket kalemleri</h2>
        <p className="mt-1 text-sm text-text-body">
          Modül seçtikten sonra her satırda <strong className="text-text-heading">Bu kalemi pakete dahil et</strong>{' '}
          kutusunu işaretleyerek tek tek ekleyebilir veya üstte <strong className="text-text-heading">Modülü pakete ekle</strong>{' '}
          ile tümünü birden ekleyebilirsiniz. Dahil olmayan kalemlerde tutar girilmez.
        </p>

        {!groups.length ? (
          <div className="mt-5 rounded-2xl border border-dashed border-border px-4 py-10 text-center text-sm text-text-muted">
            Paket kalemi göstermek için önce yetki kataloğu yüklenmelidir.
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="flex flex-wrap gap-2">
              {groups.map((group) => {
                const groupEnabled = isGroupEnabled(group);
                const allKeys = getGroupPermissions(group).map((p) => p.key);
                const selectedInGroup = allKeys.filter((k) => value.items.some((i) => i.permission_key === k)).length;

                return (
                  <div
                    key={group.group}
                    className={`flex flex-wrap items-center gap-2 rounded-2xl border px-3 py-2 transition ${
                      resolvedActiveGroup === group.group
                        ? 'border-primary/20 bg-primary-soft/40'
                        : 'border-border bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveGroup(group.group)}
                      className="text-sm font-semibold text-text-heading"
                    >
                      {group.group}
                    </button>
                    <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200/80">
                      {selectedInGroup}/{allKeys.length}
                    </span>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleGroup(group, !groupEnabled)}
                      className={
                        groupEnabled
                          ? 'rounded-full bg-primary px-2.5 py-1 text-[11px] font-semibold text-white'
                          : 'rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600'
                      }
                    >
                      {groupEnabled ? 'Tümü pakette' : 'Tümünü ekle'}
                    </button>
                  </div>
                );
              })}
            </div>

            {activeGroupData && (
              <div className="rounded-[1.35rem] border border-slate-200 bg-slate-50/70 p-4 space-y-5">
                <div className="flex flex-col gap-4 rounded-[1.2rem] border border-slate-200 bg-white/85 p-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-text-heading">{activeGroupData.group}</h3>
                    <p className="mt-1 text-sm text-text-body">
                      Aşağıdan tek tek kalem işaretleyebilir veya tüm modülü tek seferde ekleyip sonra düzenleyebilirsiniz.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleGroup(activeGroupData, !isGroupEnabled(activeGroupData))}
                    className={
                      isGroupEnabled(activeGroupData)
                        ? 'inline-flex items-center rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white shadow-[0_12px_25px_rgba(0,102,204,0.22)]'
                        : 'inline-flex items-center rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-text-heading'
                    }
                  >
                    {isGroupEnabled(activeGroupData) ? 'Tüm kalemleri paketten çıkar' : 'Tüm kalemleri pakete ekle'}
                  </button>
                </div>

                {renderPermissionSection('Ekranlar', activeGroupData.screens, 'screens')}
                {renderPermissionSection('Sekmeler', activeGroupData.tabs, 'tabs')}
                {renderPermissionSection('İşlemler', activeGroupData.actions, 'actions')}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
