'use client';

import { useState, useEffect, useMemo, useCallback, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

import { ArrowLeft, Dices, Loader2, Plus, Trash2 } from 'lucide-react';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';

import { activateBom, createBom } from '@/features/bom/services/bomApi';
import type { MaterialNumberCategory } from '@/features/materials/materialNumberCategory';
import { createMaterial, getNextMaterialNumber, listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type { APIResponse, MaterialResponse, UnitOfMeasureResponse } from '@/types';
import type { AxiosError } from 'axios';
import { BranchScopeFields } from '@/components/branch/BranchScopeFields';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { MaterialsWorkspaceBody, MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import { cn } from '@/utils/cn';

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

type Line = {
  key: string;
  component_material_id: string;
  quantity: string;
  unit_price: string;
  unit_of_measure_id: string;
};

function numFromApi(v: string | null | undefined): string {
  if (v == null || v === '') return '0';
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : '0';
}

export default function PackageMaterialWizard() {
  const router = useRouter();
  const canAccess = true;

  const [bundleKind, setBundleKind] = useState<'STATIC' | 'DYNAMIC'>('STATIC');
  const [materialNumber, setMaterialNumber] = useState('');
  const [manualNumber, setManualNumber] = useState(false);
  const [nextBusy, setNextBusy] = useState(false);
  const [name, setName] = useState('');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [currency, setCurrency] = useState('TRY');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [salesPrice, setSalesPrice] = useState('0');
  const [vatRate, setVatRate] = useState('20');
  const [headerPriceManual, setHeaderPriceManual] = useState(false);

  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [catalog, setCatalog] = useState<MaterialResponse[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [createConfirmOpen, setCreateConfirmOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [allBranchesPkg, setAllBranchesPkg] = useState(false);
  const [branchIdsPkg, setBranchIdsPkg] = useState<string[]>([]);
  const [branchCatalog, setBranchCatalog] = useState<AccountingBranch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);

  const categoryForNumber = useMemo((): MaterialNumberCategory | null => {
    if (bundleKind === 'STATIC') return 'static_package';
    if (bundleKind === 'DYNAMIC') return 'dynamic_package';
    return null;
  }, [bundleKind]);

  const componentOptions = useMemo(
    () => catalog.filter((m) => !m.bundle_type && m.is_active),
    [catalog],
  );

  const lineSum = useMemo(() => {
    return lines.reduce((acc, l) => {
      const q = Number(l.quantity) || 0;
      const p = Number(l.unit_price) || 0;
      return acc + q * p;
    }, 0);
  }, [lines]);

  useEffect(() => {
    if (headerPriceManual) return;
    const s = lineSum.toFixed(2);
    setPurchasePrice(s);
    setSalesPrice(s);
  }, [lineSum, headerPriceManual]);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [u, mats, branches] = await Promise.all([
        listUnitsOfMeasure(),
        listMaterials({ limit: 500 }),
        listBranches().catch(() => []),
      ]);
      setUnits(u);
      setCatalog(mats);
      setBranchCatalog(branches.filter((x) => x.is_active));
      setBaseUnitId((prev) => prev || u[0]?.id || '');
    } catch {
      setUnits([]);
      setCatalog([]);
      setBranchCatalog([]);
    } finally {
      setLoadingRefs(false);
      setBranchesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (branchesLoading || branchCatalog.length === 0 || allBranchesPkg) return;
    setBranchIdsPkg((prev) => {
      if (prev.length > 0) return prev;
      const def = branchCatalog.find((x) => x.is_default) || branchCatalog[0];
      return def ? [def.id] : [];
    });
  }, [branchesLoading, branchCatalog, allBranchesPkg]);

  useEffect(() => {
    if (!categoryForNumber || manualNumber) return;
    let c = false;
    void (async () => {
      try {
        const n = await getNextMaterialNumber(categoryForNumber);
        if (!c) setMaterialNumber(n);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      c = true;
    };
  }, [categoryForNumber, manualNumber]);

  async function refreshNumber() {
    if (!categoryForNumber) return;
    setNextBusy(true);
    try {
      const n = await getNextMaterialNumber(categoryForNumber);
      setMaterialNumber(n);
    } finally {
      setNextBusy(false);
    }
  }

  function addLine() {
    setLines((prev) => [
      ...prev,
      {
        key: `l-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        component_material_id: '',
        quantity: '1',
        unit_price: '0',
        unit_of_measure_id: baseUnitId || '',
      },
    ]);
  }

  function removeLine(key: string) {
    setLines((prev) => prev.filter((x) => x.key !== key));
  }

  function updateLine(key: string, patch: Partial<Line>) {
    setLines((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        if (patch.component_material_id) {
          const m = catalog.find((x) => x.id === patch.component_material_id);
          if (m) {
            const uid = m.stock_unit_of_measure_id || m.base_unit_of_measure_id;
            next.unit_of_measure_id = uid;
            next.unit_price = numFromApi(m.purchase_price);
          }
        }
        return next;
      }),
    );
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSuccess('');
    if (!materialNumber.trim() || !name.trim()) {
      setFormError('Malzeme numarası ve ad zorunludur.');
      return;
    }
    if (!baseUnitId) {
      setFormError('Temel ölçü birimi seçin.');
      return;
    }
    if (!allBranchesPkg && branchIdsPkg.length === 0) {
      setFormError('Şube kapsamı: en az bir şube seçin veya «Tüm şubeler»i işaretleyin.');
      return;
    }
    if (lines.length === 0) {
      setFormError('En az bir bileşen satırı ekleyin.');
      return;
    }
    for (const l of lines) {
      if (!l.component_material_id || !l.unit_of_measure_id) {
        setFormError('Her satırda bileşen malzeme ve birim seçili olmalı.');
        return;
      }
      if ((Number(l.quantity) || 0) <= 0) {
        setFormError('Bileşen miktarı pozitif olmalıdır.');
        return;
      }
    }

    setCreateConfirmOpen(true);
  }

  async function performCreate() {
    setCreateConfirmOpen(false);
    setSubmitting(true);
    try {
      const stockOn = bundleKind === 'STATIC';
      const created = await createMaterial({
        material_number: materialNumber.trim(),
        name: name.trim(),
        material_type: 'finished_good',
        procurement_type: 'production',
        base_unit_of_measure_id: baseUnitId,
        purchase_unit_of_measure_id: baseUnitId,
        sales_unit_of_measure_id: baseUnitId,
        stock_unit_of_measure_id: baseUnitId,
        purchase_price: Number(purchasePrice) || 0,
        sales_price: Number(salesPrice) || 0,
        currency: currency.trim().toUpperCase() || 'TRY',
        vat_rate: Number(vatRate) || 0,
        special_consumption_tax_rate: 0,
        stock_management_enabled: stockOn,
        batch_tracking_enabled: false,
        serial_tracking_enabled: false,
        allow_negative_stock: false,
        min_stock_level: 0,
        max_stock_level: 0,
        critical_stock_level: 0,
        is_active: true,
        bundle_type: bundleKind,
        all_branches: allBranchesPkg,
        branch_ids: allBranchesPkg ? [] : branchIdsPkg,
      });

      const bomPayload = {
        material_id: created.id,
        bom_code: `${created.material_number}-R1`.slice(0, 40),
        name: `${name.trim()} — Reçete`,
        description: null as string | null,
        version: 1,
        base_quantity: '1',
        base_unit_id: baseUnitId,
        lines: lines.map((l, i) => ({
          line_number: i + 1,
          component_material_id: l.component_material_id,
          quantity: l.quantity,
          unit_of_measure_id: l.unit_of_measure_id,
          scrap_rate: '0',
          is_critical: false,
          note: null,
        })),
      };

      const bom = await createBom(bomPayload);
      await activateBom(bom.id);

      setSuccess('Paket malzemesi ve BOM oluşturuldu (aktif).');
      router.replace(`/dashboard/materials/duzenle/${created.id}?tab=bom`);
    } catch (err) {
      const ax = err as AxiosError<APIResponse>;
      setFormError(ax.response?.data?.message ?? 'Kayıt tamamlanamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!canAccess) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Paket oluşturmak için malzeme ve BOM oluşturma yetkileri gerekir.
      </div>
    );
  }

  return (
    <MaterialsWorkspaceShell>
      <MaterialsWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
        <div className="w-full min-w-0 max-w-full space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard/materials/paketler"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-text-heading">Yeni paket / set malzeme</h1>
          <p className="mt-1 text-sm text-text-body">
            Numara öneki: <strong>SP-</strong> statik (rafa üretim), <strong>DP-</strong> dinamik. Fiyatlar bileşen
            satırlarından toplanır; üst alış/satış fiyatını istediğiniz gibi değiştirebilirsiniz.
          </p>
        </div>
      </div>

      <div
        className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-sm text-amber-950"
        role="status"
      >
        <strong className="font-semibold">Paket tipi:</strong> Kayıt öncesi doğru paket tipini seçtiğinizden emin olun
        (varsayılan <span className="font-medium">Rafa üretim — statik paket</span>). Dinamik paket stoğu tutulmaz;
        yanlış seçim sonradan malzeme kartından düzeltilebilir ancak numara öneki farklıdır.
      </div>

      {(formError || success) && (
        <div
          className={cn(
            'rounded-xl px-4 py-3 text-sm',
            formError ? 'bg-error/8 border border-error/20 text-error' : 'bg-primary/8 border border-primary/20 text-primary',
          )}
          role="alert"
        >
          {formError || success}
        </div>
      )}

      <form onSubmit={onSubmit} className="space-y-6">
        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-text-heading">1. Paket tipi</h2>
          <div className="space-y-1.5 max-w-md">
            <label className="block text-sm font-semibold text-slate-800" htmlFor="pkg-kind">
              Paket tipi seçimi
            </label>
            <select
              id="pkg-kind"
              className={selectClass}
              value={bundleKind}
              onChange={(e) => setBundleKind(e.target.value as 'STATIC' | 'DYNAMIC')}
              disabled={loadingRefs}
            >
              <option value="STATIC">Rafa üretim — statik paket (SP-)</option>
              <option value="DYNAMIC">Dinamik paket (DP-)</option>
            </select>
            <p className="text-xs text-text-muted">
              Statik: stok tutulur, montajla üretilir. Dinamik: paket stoğu tutulmaz; satışta bileşenler düşer.
            </p>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-text-heading">2. Şube kapsamı</h2>
          <BranchScopeFields
            branches={branchCatalog}
            loading={branchesLoading}
            allBranches={allBranchesPkg}
            selectedBranchIds={branchIdsPkg}
            onAllBranchesChange={(v) => {
              setAllBranchesPkg(v);
              if (v) setBranchIdsPkg([]);
            }}
            onToggleBranch={(id) => {
              setAllBranchesPkg(false);
              setBranchIdsPkg((prev) => {
                const s = new Set(prev);
                if (s.has(id)) s.delete(id);
                else s.add(id);
                return [...s];
              });
            }}
            disabled={loadingRefs}
          />
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-text-heading">3. Kart bilgileri</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <span className="block text-sm font-semibold text-slate-800">Malzeme numarası</span>
              <div className="flex flex-wrap gap-2">
                {!manualNumber ? (
                  <Button type="button" variant="secondary" size="sm" onClick={() => setManualNumber(true)}>
                    Harici numara ver
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setManualNumber(false);
                      void refreshNumber();
                    }}
                    disabled={nextBusy}
                  >
                    Otomatik sıra
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void refreshNumber()}
                  disabled={nextBusy}
                >
                  {nextBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Dices className="h-4 w-4" />}
                  <span className="ml-1">Sıradaki</span>
                </Button>
              </div>
              <input
                className="block w-full h-11 px-3 rounded-xl border border-border bg-white text-sm disabled:opacity-60"
                value={materialNumber}
                onChange={(e) => setMaterialNumber(e.target.value)}
                required
                maxLength={40}
                disabled={!manualNumber}
                title={manualNumber ? '' : 'Otomatik numara kullanılıyor; harici kod için «Harici numara ver» seçin.'}
              />
              <p className="text-xs text-text-muted">
                {manualNumber
                  ? 'Harici kod girebilirsiniz (benzersiz olmalı).'
                  : 'Numara SP- veya DP- ile otomatik üretilir.'}
              </p>
            </div>
            <Input label="Paket adı" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-slate-800">Temel / stok birimi</label>
              <select
                className={selectClass}
                value={baseUnitId}
                onChange={(e) => setBaseUnitId(e.target.value)}
                disabled={loadingRefs}
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label="Para birimi"
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              maxLength={3}
            />
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-slate-800">KDV % (satış)</label>
              <input
                className={selectClass}
                type="number"
                value={vatRate}
                onChange={(e) => setVatRate(e.target.value)}
              />
            </div>
            <Input
              label="Üst malzeme alış fiyatı (net)"
              type="number"
              step="0.01"
              value={purchasePrice}
              onChange={(e) => {
                setHeaderPriceManual(true);
                setPurchasePrice(e.target.value);
              }}
            />
            <Input
              label="Üst malzeme satış fiyatı (net)"
              type="number"
              step="0.01"
              value={salesPrice}
              onChange={(e) => {
                setHeaderPriceManual(true);
                setSalesPrice(e.target.value);
              }}
            />
            <div className="sm:col-span-2 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
              <span className="text-text-muted">
                Bileşen satır toplamı (alış):{' '}
                <strong className="tabular-nums text-text-heading">{lineSum.toFixed(2)}</strong> {currency}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setHeaderPriceManual(false);
                  const s = lineSum.toFixed(2);
                  setPurchasePrice(s);
                  setSalesPrice(s);
                }}
              >
                Fiyatları toplama eşitle
              </Button>
            </div>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-text-heading">4. Bileşenler (BOM)</h2>
            <Button type="button" variant="secondary" size="sm" className="gap-1" onClick={addLine}>
              <Plus className="h-4 w-4" />
              Satır
            </Button>
          </div>
          <p className="text-xs text-text-muted">
            Paket olmayan malzemeler listelenir. Birim fiyat bileşenin alış fiyatından gelir; satırda revize edebilirsiniz.
          </p>
          {lines.length === 0 ? (
            <p className="text-sm text-text-muted">Henüz satır yok.</p>
          ) : (
            <div className="space-y-4">
              {lines.map((line, idx) => (
                <div key={line.key} className="rounded-xl border border-border p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-text-muted">Satır {idx + 1}</span>
                    <button
                      type="button"
                      className="text-error text-sm font-medium inline-flex items-center gap-1"
                      onClick={() => removeLine(line.key)}
                    >
                      <Trash2 className="h-4 w-4" />
                      Sil
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-5 space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700">Bileşen</label>
                      <select
                        className={selectClass}
                        value={line.component_material_id}
                        onChange={(e) => updateLine(line.key, { component_material_id: e.target.value })}
                        disabled={loadingRefs}
                      >
                        <option value="">— Seçin —</option>
                        {componentOptions.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.material_number} — {m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700">Miktar</label>
                      <input
                        className={selectClass}
                        type="number"
                        step="0.0001"
                        min="0"
                        value={line.quantity}
                        onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700">Birim fiyat (net)</label>
                      <input
                        className={selectClass}
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.unit_price}
                        onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-3 space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700">Ölçü birimi</label>
                      <select
                        className={selectClass}
                        value={line.unit_of_measure_id}
                        onChange={(e) => updateLine(line.key, { unit_of_measure_id: e.target.value })}
                        disabled={loadingRefs}
                      >
                        <option value="">—</option>
                        {units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.code}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="flex justify-end">
          <Button type="submit" disabled={submitting || loadingRefs}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Paketi ve BOM’u oluştur'}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={createConfirmOpen}
        title="Paket oluşturma onayı"
        description="Malzeme kartı ve aktif BOM kaydı oluşturulacak. Onaylıyor musunuz?"
        confirmLabel="Evet, oluştur"
        onClose={() => !submitting && setCreateConfirmOpen(false)}
        onConfirm={() => void performCreate()}
        loading={submitting}
      />
        </div>
      </MaterialsWorkspaceBody>
    </MaterialsWorkspaceShell>
  );
}
