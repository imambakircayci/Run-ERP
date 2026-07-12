'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Copy,
  Loader2,
  Package,
  Pencil,
  Power,
  PowerOff,
  Save,
} from 'lucide-react';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type { MaterialResponse, UnitOfMeasureResponse } from '@/types';
import { cn } from '@/utils/cn';

import { useSalesPackage } from '../hooks/useSalesPackage';
import { usePackageAutoName } from '../hooks/usePackageAutoName';
import { usePackageMutations } from '../hooks/usePackageMutations';
import type { SalesPackageCreatePayload, SalesPackageLineInput, SalesPackageStatus } from '../types';
import { PackageLinesTable, makeEmptyLine, type EditableLine } from './PackageLinesTable';
import { PackageNameField } from './PackageNameField';
import { PackageStatusBadge } from './PackageStatusBadge';

type Mode = 'view' | 'edit' | 'new';

const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP'];

const card = 'rounded-[14px] border border-border bg-white p-5 shadow-sm';
const cardTitle = 'mb-4 text-[13px] font-semibold text-text-heading';
const fieldLabel = 'text-[12px] font-semibold text-text-heading';
const fieldInput =
  'h-9 w-full rounded-lg border border-border bg-white px-3 text-sm text-text-heading outline-none focus:border-primary disabled:cursor-not-allowed disabled:border-border-soft disabled:bg-slate-50 disabled:text-text-muted';

function num(v: string): number | null {
  const s = v.trim();
  if (!s) return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function PackageDetailForm({
  packageId,
  initialMode,
}: {
  packageId: string | null;
  initialMode: Mode;
}) {
  const router = useRouter();
  const { data, loading, error: loadError, reload } = useSalesPackage(packageId);
  const mutations = usePackageMutations();
  const { preview, previewing } = usePackageAutoName();

  const [mode, setMode] = useState<Mode>(initialMode);
  const readOnly = mode === 'view';

  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);

  // Form state
  const [name, setName] = useState('');
  const [autoName, setAutoName] = useState(false);
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<SalesPackageStatus>('draft');
  const [currency, setCurrency] = useState('TRY');
  const [basePrice, setBasePrice] = useState('');
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [formError, setFormError] = useState('');

  // Referans verileri yükle
  useEffect(() => {
    void Promise.allSettled([listMaterials({ limit: 5000 }), listUnitsOfMeasure()]).then(
      ([mRes, uRes]) => {
        setMaterials(mRes.status === 'fulfilled' ? mRes.value : []);
        setUnits(uRes.status === 'fulfilled' ? uRes.value : []);
      },
    );
  }, []);

  // Detay verisi geldiğinde formu doldur
  useEffect(() => {
    if (!data) {
      if (packageId === null) {
        setLines([makeEmptyLine()]);
      }
      return;
    }
    setName(data.name);
    setAutoName(data.name_auto_generated);
    setDescription(data.description ?? '');
    setStatus(data.status);
    setCurrency(data.currency_code || 'TRY');
    setBasePrice(data.base_price ?? '');
    setValidFrom(data.valid_from ?? '');
    setValidTo(data.valid_to ?? '');
    setLines(
      data.lines.map((l) => ({
        key: l.id,
        material_id: l.material_id,
        quantity: l.quantity,
        uom_id: l.uom_id,
        unit_price: l.unit_price ?? '',
        discount_percent: l.discount_percent ?? '0',
        is_mandatory: l.is_mandatory,
      })),
    );
  }, [data, packageId]);

  // Otomatik isim canlı önizleme
  const lineSignature = useMemo(
    () => lines.map((l) => `${l.material_id}:${l.uom_id}`).join('|'),
    [lines],
  );
  useEffect(() => {
    if (!autoName || readOnly) return;
    const previewLines: SalesPackageLineInput[] = lines
      .filter((l) => l.material_id && l.uom_id)
      .map((l, i) => ({
        line_no: i + 1,
        material_id: l.material_id,
        quantity: num(l.quantity) ?? 1,
        uom_id: l.uom_id,
      }));
    let active = true;
    void preview(previewLines).then((nm) => {
      if (active && nm) setName(nm);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoName, lineSignature, readOnly]);

  const buildPayload = useCallback((): SalesPackageCreatePayload => {
    return {
      name: name.trim(),
      name_auto_generated: autoName,
      description: description.trim() || null,
      status,
      currency_code: currency,
      base_price: num(basePrice),
      valid_from: validFrom || null,
      valid_to: validTo || null,
      lines: lines
        .filter((l) => l.material_id && l.uom_id)
        .map((l, i) => ({
          line_no: i + 1,
          material_id: l.material_id,
          quantity: num(l.quantity) ?? 1,
          uom_id: l.uom_id,
          unit_price: num(l.unit_price),
          discount_percent: num(l.discount_percent) ?? 0,
          is_mandatory: l.is_mandatory,
        })),
    };
  }, [name, autoName, description, status, currency, basePrice, validFrom, validTo, lines]);

  function validate(): string | null {
    if (!autoName && !name.trim()) return 'Paket adı zorunludur.';
    if (lines.some((l) => l.material_id && !l.uom_id)) return 'Her malzeme satırı için birim seçin.';
    if (lines.filter((l) => l.material_id).length === 0) return 'En az bir malzeme satırı ekleyin.';
    return null;
  }

  async function handleSave(close: boolean) {
    const v = validate();
    if (v) {
      setFormError(v);
      return;
    }
    setFormError('');
    const payload = buildPayload();
    try {
      if (packageId) {
        await mutations.update(packageId, payload);
        if (close) {
          router.push('/dashboard/sales/packages');
        } else {
          setMode('edit');
          await reload();
        }
      } else {
        const created = await mutations.create(payload);
        if (close) {
          router.push('/dashboard/sales/packages');
        } else {
          router.push(`/dashboard/sales/packages/${created.id}?mode=edit`);
        }
      }
    } catch {
      /* hata mutations.error üzerinden gösterilir */
    }
  }

  async function handleClone() {
    if (!packageId) return;
    try {
      const cloned = await mutations.clone(packageId);
      router.push(`/dashboard/sales/packages/${cloned.id}?mode=edit`);
    } catch {
      /* noop */
    }
  }

  async function handleToggleStatus() {
    if (!packageId) return;
    try {
      if (status === 'active') {
        await mutations.remove(packageId);
      } else {
        await mutations.activate(packageId);
      }
      await reload();
    } catch {
      /* noop */
    }
  }

  const netTotal = useMemo(() => {
    return lines.reduce((acc, l) => {
      const qty = num(l.quantity) ?? 0;
      const up = num(l.unit_price) ?? 0;
      const disc = num(l.discount_percent) ?? 0;
      return acc + qty * up * (1 - disc / 100);
    }, 0);
  }, [lines]);

  if (loading) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-text-muted">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Yükleniyor…
      </div>
    );
  }

  if (loadError && packageId) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
        {loadError}{' '}
        <Link href="/dashboard/sales/packages" className="font-semibold underline">
          Listeye dön
        </Link>
      </div>
    );
  }

  const title = packageId ? data?.package_no ?? 'Paket' : 'Yeni paket';
  const anyBusy = mutations.busy;

  return (
    <div className="flex w-full max-w-none flex-col gap-4 px-1 pb-16">
      {/* Üst aksiyon çubuğu */}
      <div className="sticky top-0 z-30 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card/95 px-3 py-2.5 shadow-sm backdrop-blur">
        <Link
          href="/dashboard/sales/packages"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-text-body transition hover:bg-primary-soft hover:text-primary"
          aria-label="Listeye dön"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] text-text-muted">Satış / Paketler</div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="inline-flex items-center gap-1.5 text-base font-bold text-text-heading sm:text-lg">
              <Package className="h-4 w-4 text-primary" aria-hidden />
              {title}
            </h1>
            {data ? <PackageStatusBadge status={status} /> : null}
            {readOnly ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                Görüntüleme
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {packageId && readOnly ? (
            <button
              type="button"
              onClick={() => setMode('edit')}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-primary to-primary-hover px-3.5 text-xs font-medium text-white shadow-sm transition hover:brightness-105"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden /> Değiştir
            </button>
          ) : null}

          {packageId ? (
            <>
              <button
                type="button"
                onClick={() => void handleToggleStatus()}
                disabled={anyBusy}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 text-xs font-medium text-text-heading transition hover:bg-slate-50 disabled:opacity-50"
              >
                {status === 'active' ? (
                  <>
                    <PowerOff className="h-3.5 w-3.5" aria-hidden /> Pasifleştir
                  </>
                ) : (
                  <>
                    <Power className="h-3.5 w-3.5" aria-hidden /> Aktifleştir
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleClone()}
                disabled={anyBusy}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 text-xs font-medium text-text-heading transition hover:bg-slate-50 disabled:opacity-50"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden /> Kopyala
              </button>
            </>
          ) : null}

          {!readOnly ? (
            <>
              <button
                type="button"
                onClick={() => void handleSave(false)}
                disabled={anyBusy}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 text-xs font-medium text-text-heading transition hover:bg-slate-50 disabled:opacity-50"
              >
                {anyBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Kaydet
              </button>
              <button
                type="button"
                onClick={() => void handleSave(true)}
                disabled={anyBusy}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-primary to-primary-hover px-3.5 text-xs font-medium text-white shadow-sm transition hover:brightness-105 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" aria-hidden /> Kaydet ve Kapat
              </button>
            </>
          ) : null}
        </div>
      </div>

      {formError || mutations.error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {formError || mutations.error}
        </div>
      ) : null}

      {/* 1) Başlık bilgileri */}
      <div className={card}>
        <div className={cardTitle}>Başlık bilgileri</div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <span className={fieldLabel}>Paket No</span>
            <input
              value={data?.package_no ?? 'Kayıtta otomatik üretilecek'}
              disabled
              className={cn(fieldInput, 'font-mono')}
            />
          </div>
          <PackageNameField
            value={name}
            autoGenerated={autoName}
            readOnly={readOnly}
            previewing={previewing}
            onChange={setName}
            onAutoChange={setAutoName}
          />
        </div>
        <div className="mt-4 flex flex-col gap-1.5">
          <label className={fieldLabel} htmlFor="pkg-desc">
            Açıklama
          </label>
          <textarea
            id="pkg-desc"
            value={description}
            disabled={readOnly}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            className={cn(fieldInput, 'h-auto py-2')}
          />
        </div>
      </div>

      {/* 2) Fiyat ve geçerlilik */}
      <div className={card}>
        <div className={cardTitle}>Fiyat ve geçerlilik</div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1.5">
            <label className={fieldLabel} htmlFor="pkg-cur">
              Para birimi
            </label>
            <select
              id="pkg-cur"
              value={currency}
              disabled={readOnly}
              onChange={(e) => setCurrency(e.target.value)}
              className={cn(fieldInput, 'cursor-pointer')}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className={fieldLabel} htmlFor="pkg-price">
              Taban fiyat
            </label>
            <input
              id="pkg-price"
              inputMode="decimal"
              value={basePrice}
              disabled={readOnly}
              onChange={(e) => setBasePrice(e.target.value)}
              placeholder="Opsiyonel"
              className={cn(fieldInput, 'text-right tabular-nums')}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className={fieldLabel} htmlFor="pkg-vfrom">
              Geçerlilik başlangıç
            </label>
            <input
              id="pkg-vfrom"
              type="date"
              value={validFrom}
              disabled={readOnly}
              onChange={(e) => setValidFrom(e.target.value)}
              className={fieldInput}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className={fieldLabel} htmlFor="pkg-vto">
              Geçerlilik bitiş
            </label>
            <input
              id="pkg-vto"
              type="date"
              value={validTo}
              disabled={readOnly}
              onChange={(e) => setValidTo(e.target.value)}
              className={fieldInput}
            />
          </div>
        </div>
      </div>

      {/* 3) Paket satırları */}
      <div className={card}>
        <div className="mb-4 flex items-center justify-between">
          <div className={cn(cardTitle, 'mb-0')}>Paket satırları</div>
          <span className="font-mono text-[11px] text-text-muted">
            {lines.filter((l) => l.material_id).length} kalem · Net ≈ {netTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}
          </span>
        </div>
        <PackageLinesTable
          lines={lines}
          materials={materials}
          units={units}
          readOnly={readOnly}
          onChange={setLines}
        />
      </div>
    </div>
  );
}
