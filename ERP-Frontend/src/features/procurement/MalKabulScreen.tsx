'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  listBranches,
  type AccountingBranch,
} from '@/features/finance/services/accountingSetupApi';
import Link from 'next/link';
import {
  ArrowLeft,
  Banknote,
  Building2,
  Check,
  CircleAlert,
  Download,
  FileText,
  History,
  List,
  Loader2,
  PenLine,
  Plus,
  RefreshCw,
  ScanLine,
  Trash2,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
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
  createAndPostPurchaseReceipt,
  listPurchaseReceipts,
  postPurchaseReceipt,
  type PurchaseReceiptHeaderResponse,
  type PurchaseReceiptLineResponse,
} from '@/features/procurement/services/procurementApi';
import { getTenantStockSettings } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';

const selectClass =
  'block w-full h-9 rounded-lg border border-border bg-muted/30 px-2.5 text-sm text-text-heading focus:outline-none focus:ring-2 focus:ring-primary/15 focus:border-primary disabled:opacity-60';

const tdInputClass =
  'h-8 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-right text-sm text-text-heading tabular-nums outline-none focus:border-primary focus:bg-card focus:ring-2 focus:ring-primary/10';

const tdSelectClass =
  'h-8 w-full min-w-0 rounded-md border border-border bg-muted/20 px-2 text-left text-sm text-text-heading outline-none focus:border-primary focus:bg-card focus:ring-2 focus:ring-primary/10';

const fieldLabelClass = 'mb-1 block text-[11px] font-bold uppercase tracking-wide text-text-muted';

export type MalKabulEntryContext = 'materials' | 'procurement';

type LineDraft = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  vat_rate_percent: string;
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

function emptyLine(): LineDraft {
  return {
    key: crypto.randomUUID(),
    material_id: '',
    unit_of_measure_id: '',
    quantity: '1',
    unit_price: '0',
    vat_rate_percent: '0',
    additional_tax_rate_percent: '0',
    purchase_order_line_id: '',
  };
}

function receiptTotalsFromLines(lines: PurchaseReceiptLineResponse[] | undefined): {
  net: number;
  vat: number;
  extra: number;
  gross: number;
} {
  let net = 0;
  let vat = 0;
  let extra = 0;
  for (const line of lines ?? []) {
    const qty = Number(line.quantity) || 0;
    const price = Number(line.unit_price) || 0;
    const vatPct = Number(line.vat_rate_percent) || 0;
    const extPct = Number(line.additional_tax_rate_percent) || 0;
    const n = qty * price;
    net += n;
    vat += n * (vatPct / 100);
    extra += n * (extPct / 100);
  }
  return { net, vat, extra, gross: net + vat + extra };
}

function partnerLabel(partnerId: string | null, suppliers: PartnerResponse[]): string {
  if (!partnerId) return '—';
  const p = suppliers.find((x) => x.id === partnerId);
  if (!p) return partnerId.slice(0, 8);
  return `${p.code} — ${p.legal_name || p.search_name || p.id}`;
}

function downloadCsv(filename: string, rows: string[][]) {
  const bom = '\uFEFF';
  const body = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
  const blob = new Blob([bom + body], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export type MalKabulScreenProps = {
  entryContext: MalKabulEntryContext;
  initialMaterialId?: string | null;
};

export default function MalKabulScreen({ entryContext, initialMaterialId }: MalKabulScreenProps) {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([PROCUREMENT_RECEIPT_VIEW]);
  const canCreate = hasAllPermissions([PROCUREMENT_RECEIPT_CREATE]);
  const canPost = hasAllPermissions([PROCUREMENT_RECEIPT_POST, STOCK_POST]);
  const canDirectPost = canCreate && canPost;

  const defaultMode: ReceiptMode = entryContext === 'procurement' ? 'sas' : 'free';
  const [receiptMode, setReceiptMode] = useState<ReceiptMode>(defaultMode);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [notesLocal, setNotesLocal] = useState('');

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
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);

  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [postConfirmOpen, setPostConfirmOpen] = useState(false);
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

  const validLineCount = useMemo(
    () => lines.filter((l) => l.material_id && l.unit_of_measure_id).length,
    [lines],
  );

  const totalQty = useMemo(() => {
    let q = 0;
    for (const line of lines) {
      if (!line.material_id || !line.unit_of_measure_id) continue;
      q += Number(line.quantity) || 0;
    }
    return q;
  }, [lines]);

  const filteredReceipts = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return receipts;
    return receipts.filter((r) => {
      const doc = (r.document_no ?? '').toLowerCase();
      const sup = partnerLabel(r.partner_id, suppliers).toLowerCase();
      return doc.includes(q) || sup.includes(q) || r.id.toLowerCase().includes(q);
    });
  }, [receipts, historyQuery, suppliers]);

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
    setLines((prev) => [...prev, emptyLine()]);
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

  function buildPayloadLines() {
    return lines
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
  }

  function validatePayloadLines(
    payloadLines: ReturnType<typeof buildPayloadLines>,
  ): string | null {
    if (!payloadLines.length) {
      return 'En az bir geçerli satır (malzeme ve birim) girin.';
    }
    for (const pl of payloadLines) {
      if (!Number.isFinite(pl.quantity) || pl.quantity <= 0) {
        return 'Miktarlar pozitif sayı olmalıdır.';
      }
      if (!Number.isFinite(pl.unit_price) || pl.unit_price < 0) {
        return 'Birim fiyat geçersiz.';
      }
      if (
        !Number.isFinite(pl.vat_rate_percent) ||
        pl.vat_rate_percent < 0 ||
        pl.vat_rate_percent > 100 ||
        !Number.isFinite(pl.additional_tax_rate_percent) ||
        pl.additional_tax_rate_percent < 0 ||
        pl.additional_tax_rate_percent > 100
      ) {
        return 'Vergi oranları 0 ile 100 arasında olmalıdır.';
      }
    }
    return null;
  }

  const requestDirectPost = () => {
    setFormError('');
    setSuccess('');
    if (!canDirectPost) return;
    const payloadLines = buildPayloadLines();
    const err = validatePayloadLines(payloadLines);
    if (err) {
      setFormError(err);
      return;
    }
    setPostConfirmOpen(true);
  };

  const runCreateAndPost = async () => {
    setPostConfirmOpen(false);
    if (!canDirectPost) return;
    const payloadLines = buildPayloadLines();
    if (validatePayloadLines(payloadLines)) return;

    setSubmitting(true);
    try {
      const created = await createAndPostPurchaseReceipt({
        partner_id: partnerId || null,
        receipt_date: receiptDate,
        currency_code: currency,
        document_no: documentNo.trim() || null,
        ...(multiWh && receiptWarehouseId ? { warehouse_id: receiptWarehouseId } : {}),
        lines: payloadLines,
      });
      const ref = created.document_no?.trim() || created.id.slice(0, 8);
      setSuccess(`Belge stoka işlendi — ${ref}`);
      setLines([emptyLine()]);
      setPartnerId('');
      setDocumentNo('');
      setNotesLocal('');
      setReceiptDate(todayIsoDate());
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

  const exportCsv = () => {
    const header = ['Belge no', 'Tarih', 'Tedarikçi', 'Net', 'KDV', 'ÖTV', 'Toplam', 'Durum', 'PB'];
    const rows: string[][] = [header];
    for (const r of filteredReceipts) {
      const t = receiptTotalsFromLines(r.lines);
      rows.push([
        r.document_no ?? r.id.slice(0, 8),
        r.receipt_date,
        partnerLabel(r.partner_id, suppliers),
        fmtMoney(t.net),
        fmtMoney(t.vat),
        fmtMoney(t.extra),
        fmtMoney(t.gross),
        r.status,
        r.currency_code,
      ]);
    }
    downloadCsv(`mal-kabul-${todayIsoDate()}.csv`, rows);
  };

  const modeToggleBtn = (mode: ReceiptMode, label: string) => (
    <button
      key={mode}
      type="button"
      onClick={() => setReceiptMode(mode)}
      className={cn(
        'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
        receiptMode === mode
          ? 'bg-card text-primary shadow-sm'
          : 'text-text-body hover:text-text-heading',
      )}
    >
      {label}
    </button>
  );

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfayı görüntülemek için &quot;Mal kabul belgelerini görüntüle&quot; yetkisi gerekir.
      </div>
    );
  }

  return (
    <div className="min-h-0 bg-background">
      <header className="sticky top-0 z-40 flex h-14 flex-wrap items-center gap-3 border-b border-border bg-card px-4 shadow-sm sm:h-14 sm:flex-nowrap">
        <Link
          href={backHref}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-text-body transition-colors hover:bg-primary-soft hover:text-primary"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0 shrink">
          <h1 className="truncate text-[15px] font-bold text-text-heading">Mal Kabul</h1>
          <p className="truncate text-xs text-text-muted">Stok 101 · MAP güncelleme</p>
        </div>
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold',
            submitting
              ? 'bg-primary-soft text-primary'
              : 'bg-muted text-text-muted',
          )}
        >
          {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
          {submitting ? 'İşleniyor' : 'Hazır'}
        </span>
        <div className="hidden flex-1 sm:block" />
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <div className="flex rounded-lg bg-muted/80 p-0.5">
            {modeToggleBtn('free', 'Serbest giriş')}
            {modeToggleBtn('sas', 'SAS bağlantılı')}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1 text-text-body"
            onClick={() => {
              setHistoryOpen((v) => {
                const next = !v;
                if (next) {
                  setTimeout(
                    () =>
                      document.getElementById('mal-kabul-history')?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'nearest',
                      }),
                    50,
                  );
                }
                return next;
              });
            }}
          >
            <History className="h-4 w-4" />
            Geçmiş
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1 text-text-body"
            onClick={() => {
              void loadRefs();
              void loadReceipts();
            }}
            disabled={loadingRefs || listLoading}
          >
            <RefreshCw className={cn('h-4 w-4', (loadingRefs || listLoading) && 'animate-spin')} />
            Yenile
          </Button>
          <Button type="button" variant="secondary" size="sm" className="gap-1" onClick={exportCsv} disabled={!receipts.length}>
            <Download className="h-4 w-4" />
            Dışa aktar
          </Button>
        </div>
      </header>

      <div className="mx-auto max-w-[1400px] px-4 pb-10 pt-4 sm:px-5">
        {(formError || success) && (
          <div
            className={cn(
              'mb-4 rounded-lg border px-4 py-3 text-sm',
              formError
                ? 'border-error/25 bg-error/8 text-error'
                : 'border-primary/25 bg-primary-soft/50 text-primary',
            )}
            role="alert"
          >
            {formError || success}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-[1fr_300px] lg:items-start">
          <div className="flex flex-col gap-4">
            {canCreate && (
              <>
                <Card className="overflow-hidden rounded-[10px] border border-border p-0 shadow-sm">
                  <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-bold text-text-heading">Belge bilgileri</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-right">
                      <span className="text-[11px] text-text-muted">Belge no</span>
                      <span className="rounded-md bg-primary-soft px-2 py-0.5 font-mono text-xs font-bold text-primary">
                        —
                      </span>
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label className={fieldLabelClass}>Tedarikçi</label>
                        <select
                          className={selectClass}
                          value={partnerId}
                          onChange={(e) => setPartnerId(e.target.value)}
                          disabled={loadingRefs}
                        >
                          <option value="">— Seçin (opsiyonel) —</option>
                          {suppliers.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.code} — {p.legal_name || p.search_name || p.id}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={fieldLabelClass}>Tarih</label>
                        <input
                          type="date"
                          className={selectClass}
                          value={receiptDate}
                          onChange={(e) => setReceiptDate(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className={fieldLabelClass}>Para birimi</label>
                        <input
                          className={selectClass}
                          value={currency}
                          onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                          maxLength={3}
                          placeholder="TRY"
                        />
                      </div>
                      <div>
                        <label className={fieldLabelClass}>Ref. belge no</label>
                        <input
                          className={selectClass}
                          value={documentNo}
                          onChange={(e) => setDocumentNo(e.target.value)}
                          maxLength={64}
                          placeholder="Fatura / irsaliye no"
                        />
                        <p className="mt-1 text-[11px] text-text-muted">İrsaliye veya tedarikçi fatura numarası</p>
                      </div>
                    </div>
                  </div>
                </Card>

                <Card className="overflow-hidden rounded-[10px] border border-primary/20 bg-primary-soft/20 p-0 shadow-sm">
                  <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
                      <Building2 className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-bold text-text-heading">Şube ve giriş deposu</p>
                    </div>
                    <Link
                      href="/dashboard/materials/depolar"
                      className="shrink-0 text-[11px] font-bold text-primary underline-offset-2 hover:underline"
                    >
                      Depo ayarları →
                    </Link>
                  </div>
                  <div className="p-4">
                    <div className="mb-3 flex gap-2 rounded-lg border border-primary/20 bg-card/80 px-3 py-2 text-xs text-primary">
                      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                      <p>
                        Önce şubeyi seçin; depo listesi otomatik filtrelenir. Malzeme şube kapsamı dışındaysa satır
                        eklenmez.
                      </p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {loadingRefs ? (
                        <p className="text-xs text-text-muted">Şube ve depolar yükleniyor…</p>
                      ) : warehouses.length === 0 ? (
                        <p className="text-xs text-amber-800">Depo listesi alınamadı.</p>
                      ) : (
                        <>
                          <div>
                            <label className={fieldLabelClass}>Şube</label>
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
                                    {b.is_default ? ' ★' : ''}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>
                          {warehousesForBranch.length === 0 ? (
                            <p className="text-xs text-amber-800 sm:col-span-2">Bu şubede tanımlı depo yok.</p>
                          ) : multiWh ? (
                            <div>
                              <label className={fieldLabelClass}>Giriş deposu</label>
                              <select
                                className={selectClass}
                                value={receiptWarehouseId}
                                onChange={(e) => setReceiptWarehouseId(e.target.value)}
                                disabled={loadingRefs}
                              >
                                {warehousesForBranch.map((w) => (
                                  <option key={w.id} value={w.id}>
                                    {w.code} — {w.name}
                                    {w.is_default ? ' ★' : ''}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <div>
                              <label className={fieldLabelClass}>Giriş deposu</label>
                              <select className={selectClass} value={receiptWarehouseId} disabled>
                                {warehousesForBranch.map((w) => (
                                  <option key={w.id} value={w.id}>
                                    {w.code} — {w.name}
                                    {w.is_default ? ' ★' : ''}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </Card>

                <Card className="overflow-hidden rounded-[10px] border border-border p-0 shadow-sm">
                  <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
                      <List className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-bold text-text-heading">Satırlar</p>
                      <p className="text-[11px] text-text-muted">
                        Birim fiyat net (vergisiz) · KDV / ÖTV otomatik dolar
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-muted/30 px-2.5 py-1.5 text-[11px] text-text-muted">
                        <ScanLine className="h-3.5 w-3.5 shrink-0" />
                        Barkod ile ekle
                      </div>
                      <Button type="button" variant="secondary" size="sm" className="gap-1" onClick={addLine}>
                        <Plus className="h-4 w-4" />
                        Satır ekle
                      </Button>
                    </div>
                  </div>
                  {receiptMode === 'sas' && (
                    <div className="border-b border-primary/15 bg-primary-soft/30 px-4 py-2 text-xs font-semibold text-primary">
                      SAS modu: Satın alma siparişi satırı (UUID) bilgisini ilgili satıra girin.
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-border text-left text-[10px] font-bold uppercase tracking-wide text-text-muted">
                          <th className="w-8 px-1 py-2 pl-2">#</th>
                          <th className="min-w-[200px] px-2 py-2">Malzeme</th>
                          <th className="w-20 px-2 py-2">Birim</th>
                          <th className="w-24 px-2 py-2 text-right">Miktar</th>
                          <th className="w-28 px-2 py-2 text-right">Birim fiyat</th>
                          <th className="w-20 px-2 py-2 text-right">KDV %</th>
                          <th className="w-20 px-2 py-2 text-right">ÖTV %</th>
                          <th className="min-w-[7.5rem] px-2 py-2">
                            {receiptMode === 'sas' ? 'SAS satır' : 'SAS (ops.)'}
                          </th>
                          <th className="w-28 px-2 py-2 text-right">Satır toplam</th>
                          <th className="w-10 px-1 py-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {lines.length === 0 ? (
                          <tr>
                            <td colSpan={10} className="px-4 py-8 text-center text-text-muted">
                              Henüz satır yok.
                            </td>
                          </tr>
                        ) : (
                          lines.map((line, idx) => {
                            const mat = line.material_id && line.unit_of_measure_id ? lineMoney(line) : null;
                            const invalid =
                              line.material_id &&
                              line.unit_of_measure_id &&
                              (Number(line.quantity) <= 0 || Number(line.unit_price) < 0);
                            return (
                              <tr
                                key={line.key}
                                className={cn(
                                  'border-b border-border/60 transition-colors hover:bg-muted/20',
                                  invalid && 'bg-error/5',
                                )}
                              >
                                <td className="px-1 py-1.5 pl-2 align-middle">
                                  <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-md bg-muted text-[11px] font-bold text-text-muted">
                                    {idx + 1}
                                  </span>
                                </td>
                                <td className="px-2 py-1.5 align-middle">
                                  <select
                                    className={tdSelectClass}
                                    value={line.material_id}
                                    onChange={(e) => updateLine(line.key, { material_id: e.target.value })}
                                    disabled={loadingRefs}
                                  >
                                    <option value="">— Seçin —</option>
                                    {materialsForReceipt.map((m) => (
                                      <option key={m.id} value={m.id}>
                                        {m.material_number} — {m.name}
                                        {m.bundle_type === 'STATIC' ? ' (paket)' : ''}
                                      </option>
                                    ))}
                                  </select>
                                  <p className="mt-0.5 text-[10px] text-text-muted">
                                    Dinamik paketler listede yok; bileşenler ayrı stoklanır.
                                  </p>
                                </td>
                                <td className="px-2 py-1.5 align-middle">
                                  <select
                                    className={tdSelectClass}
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
                                </td>
                                <td className="px-2 py-1.5 align-middle">
                                  <input
                                    type="number"
                                    step="0.0001"
                                    min="0"
                                    className={tdInputClass}
                                    value={line.quantity}
                                    onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                                  />
                                </td>
                                <td className="px-2 py-1.5 align-middle">
                                  <input
                                    type="number"
                                    step="0.0001"
                                    min="0"
                                    className={tdInputClass}
                                    value={line.unit_price}
                                    onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                                  />
                                </td>
                                <td className="px-2 py-1.5 align-middle">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    className={tdInputClass}
                                    value={line.vat_rate_percent}
                                    onChange={(e) => updateLine(line.key, { vat_rate_percent: e.target.value })}
                                  />
                                </td>
                                <td className="px-2 py-1.5 align-middle">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    className={tdInputClass}
                                    value={line.additional_tax_rate_percent}
                                    onChange={(e) =>
                                      updateLine(line.key, { additional_tax_rate_percent: e.target.value })
                                    }
                                  />
                                </td>
                                <td className="px-2 py-1.5 align-middle">
                                  <input
                                    type="text"
                                    className={cn(tdInputClass, 'text-left font-mono text-xs')}
                                    placeholder={
                                      receiptMode === 'sas' ? 'SAS satır UUID' : 'İsteğe bağlı SAS UUID'
                                    }
                                    value={line.purchase_order_line_id}
                                    onChange={(e) =>
                                      updateLine(line.key, { purchase_order_line_id: e.target.value })
                                    }
                                  />
                                </td>
                                <td className="px-2 py-1.5 text-right align-middle text-sm font-semibold tabular-nums text-text-heading">
                                  {mat ? `${fmtMoney(mat.gross)} ${currency}` : '—'}
                                </td>
                                <td className="px-1 py-1.5 align-middle text-center">
                                  <button
                                    type="button"
                                    title="Satırı sil"
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-error/10 hover:text-error disabled:opacity-40"
                                    onClick={() => removeLine(line.key)}
                                    disabled={lines.length <= 1}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2.5 text-xs">
                    <span className="text-text-muted">{lines.length} satır</span>
                    <div className="flex flex-wrap gap-4 text-text-body">
                      <span>
                        Net toplam:{' '}
                        <strong className="tabular-nums text-text-heading">{fmtMoney(draftTotals.net)}</strong>{' '}
                        {currency}
                      </span>
                      <span>
                        KDV:{' '}
                        <strong className="tabular-nums text-text-heading">{fmtMoney(draftTotals.vat)}</strong>{' '}
                        {currency}
                      </span>
                    </div>
                  </div>
                </Card>

                <Card className="overflow-hidden rounded-[10px] border border-border p-0 shadow-sm">
                  <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-warning/15 text-warning">
                      <PenLine className="h-4 w-4" />
                    </div>
                    <p className="text-[13px] font-bold text-text-heading">Notlar ve açıklama</p>
                  </div>
                  <div className="p-4">
                    <textarea
                      rows={3}
                      className="w-full resize-y rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm text-text-heading outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                      placeholder="İrsaliye notu, özel koşullar, teslim bilgileri…"
                      value={notesLocal}
                      onChange={(e) => setNotesLocal(e.target.value)}
                    />
                    <p className="mt-1 text-[11px] text-text-muted">
                      Notlar yalnızca bu ekranda tutulur; belgeye kaydedilmez.
                    </p>
                  </div>
                </Card>
              </>
            )}
          </div>

          <aside className="flex flex-col gap-4 lg:sticky lg:top-[4.5rem]">
            {canCreate && (
              <Card className="overflow-hidden rounded-[10px] border border-border p-0 shadow-sm">
                <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-success/15 text-success">
                    <Banknote className="h-4 w-4" />
                  </div>
                  <p className="flex-1 text-[13px] font-bold text-text-heading">Belge özeti</p>
                  <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-extrabold text-primary">
                    {currency}
                  </span>
                </div>
                <div className="space-y-0 px-4 py-3 text-[13px]">
                  <div className="flex justify-between border-b border-border/60 py-2">
                    <span className="text-text-body">Satır sayısı</span>
                    <span className="font-semibold tabular-nums text-text-heading">{validLineCount} satır</span>
                  </div>
                  <div className="flex justify-between border-b border-border/60 py-2">
                    <span className="text-text-body">Toplam miktar</span>
                    <span className="font-semibold tabular-nums text-text-heading">{fmtMoney(totalQty)}</span>
                  </div>
                  <div className="my-2 border-t-2 border-border" />
                  <div className="flex justify-between py-2">
                    <span className="text-text-body">Net tutar</span>
                    <span className="font-semibold tabular-nums text-text-heading">
                      {fmtMoney(draftTotals.net)} {currency}
                    </span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-text-body">KDV</span>
                    <span className="font-semibold tabular-nums text-text-heading">
                      {fmtMoney(draftTotals.vat)} {currency}
                    </span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-text-body">ÖTV / ek vergi</span>
                    <span className="font-semibold tabular-nums text-text-heading">
                      {fmtMoney(draftTotals.extra)} {currency}
                    </span>
                  </div>
                  <div className="my-2 border-t-2 border-border" />
                  <div className="flex justify-between py-2 text-[15px] font-extrabold text-primary">
                    <span className="text-text-heading">GENEL TOPLAM</span>
                    <span className="tabular-nums">
                      {fmtMoney(draftTotals.gross)} {currency}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-2 border-t border-border p-4">
                  {!canDirectPost && canCreate ? (
                    <p className="text-center text-xs text-text-muted">
                      Stoka işlemek için mal kabul post ve stok post yetkileri gerekir.
                    </p>
                  ) : null}
                  <Button
                    type="button"
                    className="w-full justify-center gap-2 py-2.5"
                    onClick={requestDirectPost}
                    disabled={submitting || loadingRefs || !canDirectPost}
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    Stoka işle
                  </Button>
                  <Link
                    href={backHref}
                    className="inline-flex w-full items-center justify-center rounded-lg py-2 text-sm font-medium text-text-muted transition-colors hover:bg-primary-soft/70 hover:text-text-heading"
                  >
                    İptal
                  </Link>
                </div>
              </Card>
            )}

            <Card className="rounded-[10px] border border-border p-0 shadow-sm">
              <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-warning/15 text-warning">
                  <CircleAlert className="h-4 w-4" />
                </div>
                <p className="text-[13px] font-bold text-text-heading">Bilgi</p>
              </div>
              <div className="space-y-2 px-4 py-3 text-xs text-text-body">
                <p className="flex gap-2">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary" />
                  <span>
                    <strong className="text-text-heading">Stoka işle:</strong> Belge oluşturulur ve geri alınamaz
                    şekilde stok 101 hareketi yazılır; MAP güncellenir.
                  </span>
                </p>
                <p className="flex gap-2">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-warning" />
                  <span>
                    Eski taslak belgeler listede &quot;Post et&quot; ile tamamlanabilir.
                  </span>
                </p>
                <p className="mt-1 text-[11px] text-text-muted">
                  {entryContext === 'materials'
                    ? 'Malzeme menüsünden: varsayılan serbest giriş; SAS için üstteki modu seçin.'
                    : 'Satınalma menüsünden: varsayılan SAS modu; siparişsiz giriş için serbest seçin.'}
                </p>
              </div>
            </Card>
          </aside>

          {historyOpen && (
            <div id="mal-kabul-history" className="lg:col-span-2">
              <Card className="overflow-hidden rounded-[10px] border border-border p-0 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
                      <History className="h-4 w-4" />
                    </div>
                    <p className="text-[13px] font-bold text-text-heading">Son mal kabul belgeleri</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="search"
                      placeholder="Belge, tedarikçi ara…"
                      className="h-8 w-full min-w-[160px] max-w-[220px] rounded-lg border border-border bg-muted/30 px-2.5 text-xs outline-none focus:border-primary sm:w-52"
                      value={historyQuery}
                      onChange={(e) => setHistoryQuery(e.target.value)}
                    />
                    <Button type="button" variant="ghost" size="sm" onClick={() => setHistoryOpen(false)}>
                      Kapat
                    </Button>
                  </div>
                </div>
                {listLoading ? (
                  <p className="p-6 text-sm text-text-muted">Yükleniyor…</p>
                ) : filteredReceipts.length === 0 ? (
                  <p className="p-6 text-sm text-text-muted">Kayıt yok.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <div className="min-w-[720px]">
                      <div className="grid grid-cols-[130px_1fr_80px_80px_80px_100px_120px] gap-2 border-b border-border bg-muted/30 px-4 py-2 text-[10px] font-bold uppercase tracking-wide text-text-muted">
                        <span>Belge no</span>
                        <span>Tedarikçi</span>
                        <span className="text-right">Net</span>
                        <span className="text-right">KDV</span>
                        <span className="text-right">Toplam</span>
                        <span>Durum</span>
                        <span className="text-right">İşlem</span>
                      </div>
                      {filteredReceipts.map((r) => {
                        const t = receiptTotalsFromLines(r.lines);
                        const docLabel = r.document_no?.trim() || r.id.slice(0, 8);
                        return (
                          <div
                            key={r.id}
                            className="grid grid-cols-[130px_1fr_80px_80px_80px_100px_120px] items-center gap-2 border-b border-border/60 px-4 py-2.5 text-[13px] hover:bg-muted/20"
                          >
                            <span className="font-mono text-xs font-bold text-primary">{docLabel}</span>
                            <span className="truncate text-text-body">{partnerLabel(r.partner_id, suppliers)}</span>
                            <span className="text-right font-semibold tabular-nums text-text-heading">
                              {fmtMoney(t.net)}
                            </span>
                            <span className="text-right tabular-nums text-text-muted">{fmtMoney(t.vat)}</span>
                            <span className="text-right font-semibold tabular-nums text-primary">{fmtMoney(t.gross)}</span>
                            <span>
                              {r.status === 'posted' ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-bold text-success">
                                  Post
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-bold text-warning">
                                  Taslak
                                </span>
                              )}
                            </span>
                            <div className="flex justify-end gap-1">
                              {r.status === 'draft' && canPost ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  className="h-8 px-2 text-xs"
                                  onClick={() => void onPost(r.id)}
                                  disabled={postingId === r.id}
                                >
                                  {postingId === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Post et'}
                                </Button>
                              ) : (
                                <span className="text-xs text-text-muted">—</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </Card>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={postConfirmOpen}
        title="Stoka işle"
        description="Bu işlem belgeyi oluşturur ve geri alınamaz şekilde stok 101 hareketi yazarak MAP günceller. Devam etmek istiyor musunuz?"
        confirmLabel="Stoka işle"
        tone="danger"
        onClose={() => !submitting && setPostConfirmOpen(false)}
        onConfirm={() => void runCreateAndPost()}
        loading={submitting}
      />
    </div>
  );
}
