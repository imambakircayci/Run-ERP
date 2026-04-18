/**
 * Yedek: Mal kabul ekranı — taslak kaydet + ayrı post akışı (direct-post öncesi).
 * Canlı ekran: MalKabulScreen.tsx
 */
'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  listBranches,
  type AccountingBranch,
} from '@/features/finance/services/accountingSetupApi';
import Link from 'next/link';
import { ArrowLeft, Loader2, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import {
  PROCUREMENT_RECEIPT_CREATE,
  PROCUREMENT_RECEIPT_POST,
  PROCUREMENT_RECEIPT_VIEW,
  STOCK_POST,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  createPurchaseReceipt,
  listPurchaseReceipts,
  postPurchaseReceipt,
  type PurchaseReceiptHeaderResponse,
} from '@/features/procurement/services/procurementApi';
import { getTenantStockSettings } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

export type MalKabulEntryContext = 'materials' | 'procurement';

type LineDraft = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  /** KDV % */
  vat_rate_percent: string;
  /** ÖTV vb. ek vergi % */
  additional_tax_rate_percent: string;
  purchase_order_line_id: string;
};

function lineMoney(line: LineDraft): { net: number; vat: number; extra: number; gross: number } {
  const qty = Number(line.quantity) || 0;
  const price = Number(line.unit_price) || 0;
  const vatPct = Number(line.vat_rate_percent) || 0;
  const extraPct = Number(line.additional_tax_rate_percent) || 0;
  const net = qty * price;
  const vat = net * (vatPct / 100);
  const extra = net * (extraPct / 100);
  return { net, vat, extra, gross: net + vat + extra };
}

function fmtMoney(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function taxRatesFromMaterial(mat: MaterialResponse | undefined): Pick<LineDraft, 'vat_rate_percent' | 'additional_tax_rate_percent'> {
  if (!mat) return { vat_rate_percent: '0', additional_tax_rate_percent: '0' };
  const vatSrc = mat.purchase_vat_rate ?? mat.vat_rate;
  const vat_rate_percent =
    vatSrc != null && String(vatSrc).trim() !== '' ? String(Number(vatSrc)) : '0';
  const addSrc = mat.special_consumption_tax_rate;
  const additional_tax_rate_percent =
    addSrc != null && String(addSrc).trim() !== '' ? String(Number(addSrc)) : '0';
  return { vat_rate_percent, additional_tax_rate_percent };
}

type ReceiptMode = 'free' | 'sas';

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export type MalKabulScreenProps = {
  entryContext: MalKabulEntryContext;
  /** Malzeme kartından `?materialId=` ile ön doldurma */
  initialMaterialId?: string | null;
};

export default function MalKabulScreenSnapshot({ entryContext, initialMaterialId }: MalKabulScreenProps) {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([PROCUREMENT_RECEIPT_VIEW]);
  const canCreate = hasAllPermissions([PROCUREMENT_RECEIPT_CREATE]);
  const canPost = hasAllPermissions([PROCUREMENT_RECEIPT_POST, STOCK_POST]);

  const defaultMode: ReceiptMode = entryContext === 'procurement' ? 'sas' : 'free';
  const [receiptMode, setReceiptMode] = useState<ReceiptMode>(defaultMode);

  const backHref = entryContext === 'materials' ? '/dashboard/materials' : '/dashboard/procurement';

  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [receipts, setReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [listLoading, setListLoading] = useState(true);

  const [partnerId, setPartnerId] = useState('');
  const [receiptDate, setReceiptDate] = useState(todayIsoDate);
  const [currency, setCurrency] = useState('TRY');
  const [documentNo, setDocumentNo] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([
    {
      key: crypto.randomUUID(),
      material_id: '',
      unit_of_measure_id: '',
      quantity: '1',
      unit_price: '0',
      vat_rate_percent: '0',
      additional_tax_rate_percent: '0',
      purchase_order_line_id: '',
    },
  ]);

  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [draftConfirmOpen, setDraftConfirmOpen] = useState(false);
  const [postingId, setPostingId] = useState<string | null>(null);

  const [multiWh, setMultiWh] = useState(false);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [receiptWarehouseId, setReceiptWarehouseId] = useState('');
  const [branchCatalog, setBranchCatalog] = useState<AccountingBranch[]>([]);
  const [receiptBranchId, setReceiptBranchId] = useState('');

  const materialsForReceipt = useMemo(
    () => materials.filter((m) => String(m.bundle_type ?? '').toUpperCase() !== 'DYNAMIC'),
    [materials],
  );

  const warehousesForBranch = useMemo(() => {
    if (!receiptBranchId) return warehouses;
    return warehouses.filter((w) => w.branch_id === receiptBranchId);
  }, [warehouses, receiptBranchId]);

  useEffect(() => {
    if (warehousesForBranch.length === 0) return;
    setReceiptWarehouseId((prev) => {
      if (prev && warehousesForBranch.some((w) => w.id === prev)) return prev;
      const def = warehousesForBranch.find((w) => w.is_default) ?? warehousesForBranch[0];
      return def?.id ?? '';
    });
  }, [receiptBranchId, warehousesForBranch]);

  const draftTotals = useMemo(() => {
    let net = 0;
    let vat = 0;
    let extra = 0;
    for (const line of lines) {
      if (!line.material_id || !line.unit_of_measure_id) continue;
      const m = lineMoney(line);
      net += m.net;
      vat += m.vat;
      extra += m.extra;
    }
    return { net, vat, extra, gross: net + vat + extra };
  }, [lines]);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    const [sRes, mRes, uRes] = await Promise.allSettled([
      getSuppliers(),
      listMaterials({ limit: 10000 }),
      listUnitsOfMeasure(),
    ]);
    setSuppliers(sRes.status === 'fulfilled' ? sRes.value : []);
    setMaterials(mRes.status === 'fulfilled' ? mRes.value : []);
    setUnits(uRes.status === 'fulfilled' ? uRes.value : []);
    try {
      const [settings, whs, brs] = await Promise.all([
        getTenantStockSettings(),
        listWarehouses(true),
        listBranches().catch(() => [] as AccountingBranch[]),
      ]);
      setMultiWh(settings.stock_multi_warehouse_enabled);
      const sortedWh = [...whs].sort((a, b) => {
        if (a.is_default === b.is_default) return a.code.localeCompare(b.code, 'tr');
        return a.is_default ? -1 : 1;
      });
      setWarehouses(sortedWh);
      const activeBranches = brs.filter((b) => b.is_active);
      setBranchCatalog(activeBranches);
      const defBranch = activeBranches.find((b) => b.is_default) ?? activeBranches[0];
      setReceiptBranchId((prev) =>
        prev && activeBranches.some((b) => b.id === prev) ? prev : defBranch?.id ?? '',
      );
      const branchIdForWh = defBranch?.id ?? '';
      const inBranch = branchIdForWh
        ? sortedWh.filter((w) => w.branch_id === branchIdForWh)
        : sortedWh;
      const def = inBranch.find((w) => w.is_default) ?? inBranch[0] ?? sortedWh.find((w) => w.is_default);
      setReceiptWarehouseId((prev) =>
        prev && sortedWh.some((w) => w.id === prev) ? prev : def?.id ?? sortedWh[0]?.id ?? '',
      );
    } catch {
      setMultiWh(false);
      setWarehouses([]);
      setBranchCatalog([]);
    } finally {
      setLoadingRefs(false);
    }
  }, []);

  const loadReceipts = useCallback(async () => {
    if (!canView) return;
    setListLoading(true);
    try {
      const rows = await listPurchaseReceipts({ limit: 50 });
      setReceipts(rows);
    } catch {
      setReceipts([]);
    } finally {
      setListLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    void loadReceipts();
  }, [loadReceipts]);

  useEffect(() => {
    if (!initialMaterialId || !materials.length) return;
    setLines((prev) => {
      const mat = materials.find((m) => m.id === initialMaterialId);
      if (!mat) return prev;
      const first = prev[0];
      if (!first) return prev;
      const tax = taxRatesFromMaterial(mat);
      return [
        {
          ...first,
          material_id: mat.id,
          unit_of_measure_id: mat.base_unit_of_measure_id,
          ...tax,
        },
        ...prev.slice(1),
      ];
    });
  }, [initialMaterialId, materials]);

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: crypto.randomUUID(),
        material_id: '',
        unit_of_measure_id: '',
        quantity: '1',
        unit_price: '0',
        vat_rate_percent: '0',
        additional_tax_rate_percent: '0',
        purchase_order_line_id: '',
      },
    ]);
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  };

  const updateLine = (key: string, patch: Partial<LineDraft>) => {
    let suggestedWarehouseId: string | undefined;
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.material_id != null && patch.material_id !== l.material_id) {
          const mat = materials.find((m) => m.id === patch.material_id);
          if (mat) {
            next.unit_of_measure_id = mat.base_unit_of_measure_id;
            Object.assign(next, taxRatesFromMaterial(mat));
            if (mat.default_warehouse_id) {
              suggestedWarehouseId = mat.default_warehouse_id;
            }
          }
        }
        return next;
      }),
    );
    if (suggestedWarehouseId) {
      const list = receiptBranchId ? warehouses.filter((w) => w.branch_id === receiptBranchId) : warehouses;
      if (list.some((w) => w.id === suggestedWarehouseId)) {
        setReceiptWarehouseId(suggestedWarehouseId);
      }
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSuccess('');
    if (!canCreate) return;
    const payloadLines = lines
      .filter((l) => l.material_id && l.unit_of_measure_id)
      .map((l) => ({
        material_id: l.material_id,
        unit_of_measure_id: l.unit_of_measure_id,
        quantity: Number(l.quantity),
        unit_price: Number(l.unit_price),
        vat_rate_percent: Number(l.vat_rate_percent),
        additional_tax_rate_percent: Number(l.additional_tax_rate_percent),
        purchase_order_line_id: l.purchase_order_line_id.trim() || null,
      }));
    if (!payloadLines.length) {
      setFormError('En az bir geçerli satır (malzeme ve birim) girin.');
      return;
    }
    for (const pl of payloadLines) {
      if (!Number.isFinite(pl.quantity) || pl.quantity <= 0) {
        setFormError('Miktarlar pozitif sayı olmalıdır.');
        return;
      }
      if (!Number.isFinite(pl.unit_price) || pl.unit_price < 0) {
        setFormError('Birim fiyat geçersiz.');
        return;
      }
      if (
        !Number.isFinite(pl.vat_rate_percent) ||
        pl.vat_rate_percent < 0 ||
        pl.vat_rate_percent > 100 ||
        !Number.isFinite(pl.additional_tax_rate_percent) ||
        pl.additional_tax_rate_percent < 0 ||
        pl.additional_tax_rate_percent > 100
      ) {
        setFormError('Vergi oranları 0 ile 100 arasında olmalıdır.');
        return;
      }
    }
    setDraftConfirmOpen(true);
  };

  const runDraftCreate = async () => {
    setDraftConfirmOpen(false);
    if (!canCreate) return;
    const payloadLines = lines
      .filter((l) => l.material_id && l.unit_of_measure_id)
      .map((l) => ({
        material_id: l.material_id,
        unit_of_measure_id: l.unit_of_measure_id,
        quantity: Number(l.quantity),
        unit_price: Number(l.unit_price),
        vat_rate_percent: Number(l.vat_rate_percent),
        additional_tax_rate_percent: Number(l.additional_tax_rate_percent),
        purchase_order_line_id: l.purchase_order_line_id.trim() || null,
      }));
    if (!payloadLines.length) return;

    setSubmitting(true);
    try {
      await createPurchaseReceipt({
        partner_id: partnerId || null,
        receipt_date: receiptDate,
        currency_code: currency,
        document_no: documentNo.trim() || null,
        ...(multiWh && receiptWarehouseId ? { warehouse_id: receiptWarehouseId } : {}),
        lines: payloadLines,
      });
      setSuccess('Taslak oluşturuldu.');
      await loadReceipts();
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
    }
  };

  const onPost = async (id: string) => {
    setFormError('');
    setSuccess('');
    if (!canPost) return;
    setPostingId(id);
    try {
      await postPurchaseReceipt(id);
      setSuccess('Belge post edildi (stok 101, MAP güncellendi).');
      await loadReceipts();
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setPostingId(null);
    }
  };

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfayı görüntülemek için &quot;Mal kabul belgelerini görüntüle&quot; yetkisi gerekir.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href={backHref}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-text-heading">Mal kabul</h1>
          <p className="mt-1 text-sm text-text-body">
            Serbest giriş veya SAS satırına bağlı teslim; taslak sonrası post ile stok 101 ve MAP güncellenir.
          </p>
        </div>
      </div>

      <Card className="rounded-2xl border-slate-200/90 p-4 sm:p-5">
        <p className="text-sm font-semibold text-text-heading mb-3">Giriş türü</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setReceiptMode('free')}
            className={cn(
              'rounded-full px-4 py-2 text-sm font-medium transition-colors',
              receiptMode === 'free'
                ? 'bg-primary text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
            )}
          >
            Serbest mal girişi
          </button>
          <button
            type="button"
            onClick={() => setReceiptMode('sas')}
            className={cn(
              'rounded-full px-4 py-2 text-sm font-medium transition-colors',
              receiptMode === 'sas'
                ? 'bg-primary text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
            )}
          >
            SAS satırına bağlı
          </button>
        </div>
        <p className="mt-2 text-xs text-text-muted">
          {entryContext === 'materials'
            ? 'Malzeme akışında varsayılan serbest giriştir; SAS ile bağlamak için yukarıdaki seçeneği kullanın.'
            : 'Satınalma akışında varsayılan SAS bağlantısıdır; siparişsiz giriş için serbest moda geçin.'}
        </p>
      </Card>

      {(formError || success) && (
        <div
          className={
            formError
              ? 'rounded-xl bg-error/8 border border-error/20 px-4 py-3 text-sm text-error'
              : 'rounded-xl bg-primary/8 border border-primary/20 px-4 py-3 text-sm text-primary'
          }
          role="alert"
        >
          {formError || success}
        </div>
      )}

      {canCreate && (
        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-text-heading">Yeni taslak</h2>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-slate-800">Tedarikçi (opsiyonel)</label>
                <select
                  className={selectClass}
                  value={partnerId}
                  onChange={(e) => setPartnerId(e.target.value)}
                  disabled={loadingRefs}
                >
                  <option value="">—</option>
                  {suppliers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.legal_name || p.search_name || p.id}
                    </option>
                  ))}
                </select>
              </div>
              <Input
                label="Tarih"
                type="date"
                value={receiptDate}
                onChange={(e) => setReceiptDate(e.target.value)}
                required
              />
              <Input
                label="Para birimi"
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                maxLength={3}
              />
              <Input
                label="Belge no (opsiyonel)"
                value={documentNo}
                onChange={(e) => setDocumentNo(e.target.value)}
                maxLength={64}
              />
            </div>

            <div className="space-y-3 rounded-xl border border-violet-200/80 bg-violet-50/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-sm font-semibold text-slate-800">Şube ve giriş deposu</label>
                <Link
                  href="/dashboard/materials/depolar"
                  className="text-xs font-semibold text-violet-800 underline-offset-2 hover:underline"
                >
                  Depo ayarları
                </Link>
              </div>
              <p className="text-xs text-text-muted">
                Önce şubeyi seçin; liste yalnızca o şubeye bağlı depoları gösterir.{' '}
                {multiWh
                  ? 'Çoklu depo açık: mal kabul hangi depoya stok yazacaksa seçin.'
                  : 'Tek depo modunda genelde merkez depo kullanılır; şube filtresi yine uygulanır.'}
              </p>
              {loadingRefs ? (
                <p className="text-xs text-text-muted">Şube ve depolar yükleniyor…</p>
              ) : warehouses.length === 0 ? (
                <p className="text-xs text-amber-800">Depo listesi alınamadı.</p>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">Şube</label>
                    <select
                      className={selectClass}
                      value={receiptBranchId}
                      onChange={(e) => setReceiptBranchId(e.target.value)}
                      disabled={loadingRefs || branchCatalog.length === 0}
                    >
                      {branchCatalog.length === 0 ? (
                        <option value="">Şube tanımı yok</option>
                      ) : (
                        branchCatalog.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.code} — {b.name}
                            {b.is_default ? ' (Merkez)' : ''}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  {warehousesForBranch.length === 0 ? (
                    <p className="text-xs text-amber-800">Bu şubede tanımlı depo yok.</p>
                  ) : multiWh ? (
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-700">Giriş deposu</label>
                      <select
                        className={selectClass}
                        value={receiptWarehouseId}
                        onChange={(e) => setReceiptWarehouseId(e.target.value)}
                        disabled={loadingRefs}
                      >
                        {warehousesForBranch.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.code} — {w.name}
                            {w.is_default ? ' (merkez)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-700">Giriş deposu</label>
                      <select className={selectClass} value={receiptWarehouseId} disabled>
                        {warehousesForBranch.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.code} — {w.name}
                            {w.is_default ? ' (merkez)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="text-sm font-semibold text-slate-800">Satırlar</span>
                  <p className="text-xs text-text-muted">
                    Birim fiyat <span className="font-medium text-slate-600">net</span> (vergisiz); KDV ve ek vergi
                    oranları belge için saklanır. Malzeme seçince karttaki alış KDV / ÖTV oranları otomatik dolar.
                  </p>
                </div>
                <Button type="button" variant="secondary" className="gap-1 shrink-0" onClick={addLine}>
                  <Plus className="h-4 w-4" />
                  Satır
                </Button>
              </div>
              {lines.map((line, lineIndex) => (
                <div
                  key={line.key}
                  className={cn(
                    'rounded-xl border p-4 space-y-4',
                    receiptMode === 'sas' && 'border-primary/25 bg-primary/[0.03]',
                    receiptMode === 'free' && 'border-border',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 pb-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                      Satır {lineIndex + 1}
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="gap-1"
                      onClick={() => removeLine(line.key)}
                      title="Satırı sil"
                      disabled={lines.length <= 1}
                    >
                      <Trash2 className="h-4 w-4" />
                      Sil
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
                    <div className="space-y-1.5 sm:col-span-2 lg:col-span-5">
                      <label className="block text-xs font-semibold text-slate-700">Malzeme</label>
                      <p className="text-[11px] text-text-muted">
                        Dinamik paket malzemeleri stoğu satır satır bileşenlerdedir; mal kabul listesinde gösterilmez.
                      </p>
                      <select
                        className={selectClass}
                        value={line.material_id}
                        onChange={(e) => updateLine(line.key, { material_id: e.target.value })}
                        disabled={loadingRefs}
                      >
                        <option value="">— Seçin —</option>
                        {materialsForReceipt.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.material_number} — {m.name}
                            {m.bundle_type === 'STATIC' ? ' (statik paket)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5 lg:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700">Birim</label>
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
                    <div className="lg:col-span-2">
                      <Input
                        label="Miktar"
                        type="number"
                        step="0.0001"
                        min="0"
                        value={line.quantity}
                        onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                      />
                    </div>
                    <div className="lg:col-span-3">
                      <Input
                        label="Birim fiyat (net)"
                        type="number"
                        step="0.0001"
                        min="0"
                        value={line.unit_price}
                        onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
                    <div className="lg:col-span-2">
                      <Input
                        label="KDV %"
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={line.vat_rate_percent}
                        onChange={(e) => updateLine(line.key, { vat_rate_percent: e.target.value })}
                      />
                    </div>
                    <div className="lg:col-span-2">
                      <Input
                        label="Ek vergi % (ÖTV vb.)"
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={line.additional_tax_rate_percent}
                        onChange={(e) => updateLine(line.key, { additional_tax_rate_percent: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-8">
                      <Input
                        label={
                          receiptMode === 'sas'
                            ? 'SAS satır UUID'
                            : 'SAS satır UUID (isteğe bağlı)'
                        }
                        value={line.purchase_order_line_id}
                        onChange={(e) => updateLine(line.key, { purchase_order_line_id: e.target.value })}
                      />
                    </div>
                  </div>

                  {line.material_id && line.unit_of_measure_id ? (
                    <div className="flex flex-wrap gap-3 rounded-lg border border-slate-200 bg-slate-50/90 px-3 py-2.5 text-xs text-slate-700">
                      {(() => {
                        const m = lineMoney(line);
                        return (
                          <>
                            <span>
                              Net: <strong className="tabular-nums">{fmtMoney(m.net)}</strong> {currency}
                            </span>
                            <span>
                              KDV: <strong className="tabular-nums">{fmtMoney(m.vat)}</strong>
                            </span>
                            <span>
                              Ek vergi: <strong className="tabular-nums">{fmtMoney(m.extra)}</strong>
                            </span>
                            <span className="font-semibold text-slate-900">
                              Vergiler dahil: <span className="tabular-nums">{fmtMoney(m.gross)}</span> {currency}
                            </span>
                          </>
                        );
                      })()}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            {lines.some((l) => l.material_id && l.unit_of_measure_id) && (
              <div className="rounded-xl border border-primary/20 bg-primary/[0.06] px-4 py-3 text-sm text-text-heading">
                <p className="font-semibold text-slate-900">Taslak toplamları (vergi dahil)</p>
                <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-700">
                  <span>
                    Net: <strong className="tabular-nums">{fmtMoney(draftTotals.net)}</strong> {currency}
                  </span>
                  <span>
                    KDV: <strong className="tabular-nums">{fmtMoney(draftTotals.vat)}</strong>
                  </span>
                  <span>
                    Ek vergi: <strong className="tabular-nums">{fmtMoney(draftTotals.extra)}</strong>
                  </span>
                  <span className="text-sm font-bold text-primary">
                    Genel toplam: <span className="tabular-nums">{fmtMoney(draftTotals.gross)}</span> {currency}
                  </span>
                </div>
              </div>
            )}

            <Button type="submit" disabled={submitting || loadingRefs}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Taslak kaydet'}
            </Button>
          </form>
        </Card>
      )}

      <Card className="rounded-2xl border-slate-200/90 p-6 space-y-3">
        <h2 className="text-lg font-semibold text-text-heading">Son belgeler</h2>
        {listLoading ? (
          <p className="text-sm text-text-muted">Yükleniyor…</p>
        ) : receipts.length === 0 ? (
          <p className="text-sm text-text-muted">Kayıt yok.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-text-muted">
                  <th className="py-2 pr-3">Tarih</th>
                  <th className="py-2 pr-3">Durum</th>
                  <th className="py-2 pr-3">PB</th>
                  <th className="py-2 pr-3">Depo</th>
                  <th className="py-2 pr-3">Satır</th>
                  <th className="py-2">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {receipts.map((r) => (
                  <tr key={r.id} className="border-b border-border/80">
                    <td className="py-2 pr-3 tabular-nums">{r.receipt_date}</td>
                    <td className="py-2 pr-3">{r.status}</td>
                    <td className="py-2 pr-3">{r.currency_code}</td>
                    <td className="py-2 pr-3 text-xs">
                      {r.warehouse_id
                        ? warehouses.find((w) => w.id === r.warehouse_id)?.code ?? r.warehouse_id.slice(0, 8)
                        : multiWh
                          ? '—'
                          : warehouses.find((w) => w.is_default)?.code ?? warehouses[0]?.code ?? '—'}
                    </td>
                    <td className="py-2 pr-3">{r.lines?.length ?? 0}</td>
                    <td className="py-2">
                      {r.status === 'draft' && canPost ? (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void onPost(r.id)}
                          disabled={postingId === r.id}
                        >
                          {postingId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Post'}
                        </Button>
                      ) : (
                        <span className="text-text-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={draftConfirmOpen}
        title="Mal kabul taslağı"
        description="Yeni mal kabul taslağı oluşturulacak. Onaylıyor musunuz?"
        confirmLabel="Taslak oluştur"
        onClose={() => !submitting && setDraftConfirmOpen(false)}
        onConfirm={() => void runDraftCreate()}
        loading={submitting}
      />
    </div>
  );
}
