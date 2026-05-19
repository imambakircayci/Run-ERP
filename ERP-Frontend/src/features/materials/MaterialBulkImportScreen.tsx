'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, FileSpreadsheet, Loader2, Plus, Trash2, Upload } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { cn } from '@/utils/cn';
import { randomUUID } from '@/utils/randomUUID';
import { MaterialsWorkspaceBody, MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import type { AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { listBranches } from '@/features/finance/services/accountingSetupApi';
import {
  bulkCreateMaterials,
  createMaterialBulkImportJob,
  getMaterialBulkImportJob,
} from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { postMovement } from '@/features/stock/services/stockApi';
import type {
  MaterialBulkImportJobStatus,
  MaterialBulkImportMode,
  MaterialBulkImportResult,
  MaterialCreatePayload,
  UnitOfMeasureResponse,
  WarehouseResponse,
} from '@/types';
import { buildMaterialImportTemplateBlob, type BuildTemplateRefs } from '@/features/materials/bulkImport/buildTemplate';
import { parseMaterialImportFile } from '@/features/materials/bulkImport/parseTemplate';

const cardMockClass =
  'overflow-hidden rounded-[10px] border border-border bg-card shadow-[0_1px_4px_rgba(0,0,0,0.07)] ring-1 ring-black/[0.04]';
const cardHeaderRow = 'flex items-center gap-3 border-b border-border px-4 py-3';
const cardIconBox = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg';
const inputClass =
  'h-9 w-full min-w-0 rounded-md border border-border bg-slate-50/90 px-2 text-sm text-text-heading outline-none ring-primary/25 focus:border-primary focus:ring-2';
const selectClass =
  'h-9 w-full min-w-0 rounded-md border border-border bg-slate-50/90 px-2 text-sm text-text-heading outline-none ring-primary/25 focus:border-primary focus:ring-2';

const MAT_TYPES = ['raw_material', 'semi_finished', 'finished_good', 'trading_good', 'service'] as const;
const VAT_OPTS = [0, 1, 10, 20] as const;
/** Bu satırdan fazlası arka plan işine (Redis/ARQ) gider; altı senkron API (max 500). */
const BULK_JOB_THRESHOLD = 500;
const BULK_JOB_MAX = 20000;

type BulkRow = MaterialCreatePayload & {
  key: string;
  openingQuantity: number;
  /** Evet ise malzeme numarası = eski malzeme numarası; değilse sistem sıra numarası verir. */
  inheritLegacyNumber: boolean;
};

function resolveDefaultBranch(branches: AccountingBranch[]): AccountingBranch | null {
  const active = branches.filter((b) => b.is_active);
  return active.find((b) => b.is_default) ?? active[0] ?? null;
}

function resolveDefaultWarehouse(
  warehouses: WarehouseResponse[],
  defaultBranchId: string | null,
): WarehouseResponse | null {
  const active = warehouses.filter((w) => w.is_active);
  if (!active.length) return null;
  if (defaultBranchId) {
    const onBranchDefault = active.find((w) => w.branch_id === defaultBranchId && w.is_default);
    if (onBranchDefault) return onBranchDefault;
    const onBranch = active.find((w) => w.branch_id === defaultBranchId);
    if (onBranch) return onBranch;
  }
  const anyDefault = active.find((w) => w.is_default);
  if (anyDefault) return anyDefault;
  return active[0] ?? null;
}

function newRow(units: UnitOfMeasureResponse[]): BulkRow {
  return {
    key: randomUUID(),
    material_number: '',
    name: '',
    material_type: 'finished_good',
    procurement_type: 'purchase',
    base_unit_of_measure_id: units[0]?.id ?? '',
    branch_ids: [],
    all_branches: false,
    currency: 'TRY',
    vat_rate: 20,
    purchase_vat_rate: 20,
    sales_vat_rate: 20,
    is_active: true,
    stock_management_enabled: false,
    batch_tracking_enabled: false,
    serial_tracking_enabled: false,
    allow_negative_stock: false,
    purchase_price: 0,
    sales_price: 0,
    openingQuantity: 0,
    inheritLegacyNumber: false,
  };
}

/** Malzeme numarası alanı backend'de max 40 karakter. */
const MATERIAL_NUMBER_MAX = 40;

function validateRow(
  r: BulkRow,
  unitIds: Set<string>,
  defaultWarehouseId: string | null,
): string[] {
  const e: string[] = [];
  if (!r.name?.trim()) e.push('Ad');
  if (!r.base_unit_of_measure_id || !unitIds.has(r.base_unit_of_measure_id)) e.push('Birim');
  if (!MAT_TYPES.includes(r.material_type as (typeof MAT_TYPES)[number])) e.push('Tür');
  if (r.inheritLegacyNumber) {
    const legacy = (r.legacy_material_number ?? '').trim();
    if (!legacy) e.push('Eski no zorunlu ("Eski no → No" işaretli)');
    else if (legacy.length > MATERIAL_NUMBER_MAX) e.push(`Eski no ${MATERIAL_NUMBER_MAX} karakteri aşamaz`);
  }
  if (r.vat_rate != null && !VAT_OPTS.includes(r.vat_rate as (typeof VAT_OPTS)[number])) e.push('KDV');
  if (r.purchase_vat_rate != null && !VAT_OPTS.includes(r.purchase_vat_rate as (typeof VAT_OPTS)[number])) {
    e.push('Alış KDV');
  }
  if (r.sales_vat_rate != null && !VAT_OPTS.includes(r.sales_vat_rate as (typeof VAT_OPTS)[number])) {
    e.push('Satış KDV');
  }
  if (
    r.openingQuantity !== 0 &&
    r.material_type !== 'service' &&
    !defaultWarehouseId
  ) {
    e.push('Açılış stoğu için varsayılan depo yok');
  }
  if (r.openingQuantity < 0 && !r.allow_negative_stock) {
    e.push('Negatif açılış stoğu için "Negatif stoka izin" işaretli olmalı');
  }
  return e;
}

function stripKey(row: BulkRow): {
  payload: MaterialCreatePayload;
  openingQty: number;
  inheritLegacy: boolean;
} {
  const { key, openingQuantity, inheritLegacyNumber, ...rest } = row;
  void key;
  return { payload: rest, openingQty: openingQuantity, inheritLegacy: inheritLegacyNumber };
}

export default function MaterialBulkImportScreen() {
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [refsLoading, setRefsLoading] = useState(true);
  const [refsError, setRefsError] = useState<string | null>(null);

  const [rows, setRows] = useState<BulkRow[]>([]);
  const [parseErrors, setParseErrors] = useState<{ excelRow: number; messages: string[] }[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mode, setMode] = useState<MaterialBulkImportMode>('skip_errors');
  const [result, setResult] = useState<MaterialBulkImportResult | null>(null);
  const [movementErrors, setMovementErrors] = useState<{ row_index: number; message: string }[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<MaterialBulkImportJobStatus | null>(null);
  const [jobPolling, setJobPolling] = useState(false);

  const unitIds = useMemo(() => new Set(units.map((u) => u.id)), [units]);
  const defaultBranch = useMemo(() => resolveDefaultBranch(branches), [branches]);
  const defaultWarehouse = useMemo(
    () => resolveDefaultWarehouse(warehouses, defaultBranch?.id ?? null),
    [warehouses, defaultBranch],
  );
  const defaultWarehouseId = defaultWarehouse?.id ?? null;

  const maps = useMemo(() => {
    const unitsByCode = new Map<string, string>();
    for (const u of units) {
      if (u.code?.trim()) unitsByCode.set(u.code.trim().toUpperCase(), u.id);
    }
    return { unitsByCode };
  }, [units]);

  const templateRefs: BuildTemplateRefs = useMemo(
    () => ({
      units: units.map((u) => ({ code: u.code, name: u.name })),
    }),
    [units],
  );

  const loadRefs = useCallback(async () => {
    setRefsLoading(true);
    setRefsError(null);
    try {
      const [u, b, w] = await Promise.all([listUnitsOfMeasure(), listBranches(), listWarehouses(true)]);
      setUnits(u);
      setBranches(b);
      setWarehouses(w);
      setRows([newRow(u)]);
    } catch (err: unknown) {
      setRefsError(err instanceof Error ? err.message : 'Referans veriler yüklenemedi.');
    } finally {
      setRefsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (!jobId || !jobPolling) return undefined;
    let cancelled = false;
    const startedAt = Date.now();
    const poll = async () => {
      try {
        const st = await getMaterialBulkImportJob(jobId);
        if (cancelled) return;
        setJobStatus(st);
        if (st.status === 'completed' || st.status === 'failed') {
          setJobPolling(false);
          if (st.status === 'completed' && st.result) {
            setFormError(null);
            setResult(st.result);
            setSuccessMsg(`İş tamamlandı: ${st.result.success} başarılı, ${st.result.failed} başarısız.`);
          }
          if (st.status === 'failed') {
            setSuccessMsg(null);
            setFormError(st.error_message ?? 'İş başarısız.');
          }
          return;
        }
        // İş 30 sn içinde "pending"den çıkmadıysa worker kuyruğu tüketmiyor demektir.
        if (st.status === 'pending' && Date.now() - startedAt > 30_000) {
          setJobPolling(false);
          setSuccessMsg(null);
          setFormError(
            'Arka plan işi 30 sn içinde başlamadı: Redis ve ARQ worker süreci çalışmıyor olabilir. ' +
              `${BULK_JOB_THRESHOLD} satır ve altında gönderim senkron çalışır.`,
          );
        }
      } catch {
        if (!cancelled) setFormError('İş durumu alınamadı.');
      }
    };
    void poll();
    const iv = window.setInterval(() => void poll(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(iv);
    };
  }, [jobId, jobPolling]);

  const downloadTpl = async (withSample: boolean) => {
    try {
      const blob = await buildMaterialImportTemplateBlob(templateRefs, withSample);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10);
      a.download = withSample
        ? `malzeme_toplu_sablon_ornek_${stamp}.xlsx`
        : `malzeme_toplu_sablon_${stamp}.xlsx`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      setFormError('Şablon oluşturulamadı.');
    }
  };

  const onFile = async (file: File | null) => {
    if (!file) return;
    setFormError(null);
    setSuccessMsg(null);
    setResult(null);
    setMovementErrors([]);
    setJobId(null);
    setJobStatus(null);
    setJobPolling(false);
    try {
      const { rows: parsed, rowErrors } = await parseMaterialImportFile(file, maps);
      setParseErrors(rowErrors);
      if (parsed.length) {
        setRows(
          parsed.map((p) => ({
            key: randomUUID(),
            ...p.create,
            openingQuantity: p.openingQuantity,
            inheritLegacyNumber: p.inheritLegacyNumber,
          })),
        );
        setSuccessMsg(
          `${parsed.length} satır içe aktarıldı. ${rowErrors.length ? `${rowErrors.length} satır hatalı atlandı.` : ''}`,
        );
      } else if (!rowErrors.length) {
        setFormError('Dosyada veri satırı bulunamadı.');
      } else {
        setFormError('İçe aktarılacak geçerli satır yok.');
      }
    } catch {
      setFormError('Excel okunamadı.');
    }
  };

  const updateRow = (key: string, patch: Partial<BulkRow>) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        if (patch.material_type === 'service') {
          next.default_warehouse_id = null;
          next.openingQuantity = 0;
          next.stock_management_enabled = false;
        }
        const oq = patch.openingQuantity !== undefined ? patch.openingQuantity : next.openingQuantity;
        if (patch.openingQuantity !== undefined || patch.material_type !== undefined) {
          next.stock_management_enabled = oq !== 0 && next.material_type !== 'service';
        }
        return next;
      }),
    );
  };

  const removeRow = (key: string) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.key !== key)));
  };

  const validCount = useMemo(
    () => rows.filter((r) => validateRow(r, unitIds, defaultWarehouseId).length === 0).length,
    [rows, unitIds, defaultWarehouseId],
  );

  const submit = async () => {
    setFormError(null);
    setSuccessMsg(null);
    setResult(null);
    setMovementErrors([]);
    setJobId(null);
    setJobStatus(null);
    setJobPolling(false);

    const validRows = rows.filter((r) => validateRow(r, unitIds, defaultWarehouseId).length === 0);
    const prepared = validRows.map((r) => stripKey(r));
    if (!prepared.length) {
      setFormError('Gönderilecek geçerli satır yok. Tablodaki eksikleri düzeltin.');
      return;
    }
    if (prepared.length > BULK_JOB_MAX) {
      setFormError(`En fazla ${BULK_JOB_MAX} satır arka plan işine gönderilebilir.`);
      return;
    }

    for (const p of prepared) {
      p.payload.all_branches = false;
      p.payload.branch_ids = [];
      if (p.payload.material_type !== 'service' && defaultWarehouseId) {
        p.payload.default_warehouse_id = defaultWarehouseId;
      } else {
        p.payload.default_warehouse_id = null;
      }
    }

    const useBackgroundJob = prepared.length > BULK_JOB_THRESHOLD;

    if (useBackgroundJob) {
      setSubmitting(true);
      try {
        const items = validRows.map((r) => {
          const { key, openingQuantity, inheritLegacyNumber, ...rest } = r;
          void key;
          const item: Record<string, unknown> = {
            ...rest,
            material_number: inheritLegacyNumber ? (r.legacy_material_number ?? '').trim() : '',
          };
          if (openingQuantity !== 0 && r.material_type !== 'service') {
            item.opening_quantity = openingQuantity;
          }
          return item;
        });
        const created = await createMaterialBulkImportJob({ mode, items });
        setJobId(created.job_id);
        setJobPolling(true);
        setSuccessMsg(
          'İş kuyruğa alındı (arka plan). Durum aşağıda güncellenir; açılış stoğu ve numara ataması sunucuda yapılır.',
        );
      } catch (err: unknown) {
        const base = err instanceof Error ? err.message : 'İş oluşturulamadı.';
        setFormError(
          `${base} — ${BULK_JOB_THRESHOLD}+ satır arka plan işine gider; Redis ve ARQ worker çalışmıyorsa ` +
            `bu yol kullanılamaz. ${BULK_JOB_THRESHOLD} satır ve altını senkron gönderin.`,
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Numara: "Eski no → No" işaretliyse eski numara; değilse boş bırakılır, sunucu sırayla atar.
    for (const p of prepared) {
      p.payload.material_number = p.inheritLegacy
        ? (p.payload.legacy_material_number ?? '').trim()
        : '';
    }

    setSubmitting(true);
    try {
      const res = await bulkCreateMaterials({
        items: prepared.map((p) => p.payload),
        mode,
      });
      setResult(res);

      const movErrs: { row_index: number; message: string }[] = [];
      for (const it of res.items) {
        if (!it.ok || !it.material_id) continue;
        const prep = prepared[it.row_index];
        const qty = prep?.openingQty ?? 0;
        const matType = prep?.payload.material_type;
        if (qty === 0 || matType === 'service' || !defaultWarehouseId) continue;

        try {
          await postMovement({
            movement_type: qty > 0 ? '561' : '562',
            material_id: it.material_id,
            quantity: String(Math.abs(qty)),
            unit_of_measure_id: prep!.payload.base_unit_of_measure_id,
            warehouse_id: defaultWarehouseId,
            note: 'Toplu içe aktarma — açılış stoğu',
          });
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Stok hareketi başarısız';
          movErrs.push({ row_index: it.row_index, message: msg });
        }
      }
      setMovementErrors(movErrs);

      let msg = `Tamamlandı: ${res.success} başarılı, ${res.failed} başarısız.`;
      if (movErrs.length) {
        msg += ` ${movErrs.length} satırda açılış stoğu (561/562) yazılamadı.`;
      }
      setSuccessMsg(msg);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Kayıt başarısız.');
    } finally {
      setSubmitting(false);
    }
  };

  const exportResultCsv = () => {
    if (!result) return;
    const header = 'row_index,ok,material_id,material_number,error\n';
    const body = result.items
      .map(
        (it) =>
          `${it.row_index},${it.ok},${it.material_id ?? ''},${(it.material_number ?? '').replace(/,/g, ' ')},${(it.error ?? '').replace(/,/g, ' ')}`,
      )
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'malzeme_toplu_sonuc.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <MaterialsWorkspaceShell className="bg-background">
      <MaterialsWorkspaceBody className="overflow-y-auto px-0 py-0">
        <div className="flex min-h-0 flex-1 flex-col">
      <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur">
        <div className="flex w-full min-w-0 items-center gap-3 px-0 py-3 sm:px-1">
          <Link
            href="/dashboard/materials"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-text-muted hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold text-text-heading">Toplu malzeme aktarımı</h1>
            <p className="truncate text-xs text-text-muted">Tek sayfa Excel · Türkçe başlıklar · otomatik malzeme no</p>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={() => void loadRefs()} disabled={refsLoading}>
            {refsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Yenile
          </Button>
        </div>
      </header>

      <div className="w-full min-w-0 flex-1 px-0 py-6 sm:px-1">
        {(formError || successMsg) && (
          <div
            className={cn(
              'mb-4 rounded-lg border px-4 py-3 text-sm',
              formError ? 'border-error/25 bg-error/8 text-error' : 'border-primary/25 bg-primary-soft/40 text-primary',
            )}
            role="alert"
          >
            {formError || successMsg}
          </div>
        )}
        {refsError && (
          <div className="mb-4 rounded-lg border border-error/25 bg-error/8 px-4 py-3 text-sm text-error">{refsError}</div>
        )}

        <div className="flex flex-col gap-4">
          <Card className={cn(cardMockClass, 'p-0')}>
            <div className={cardHeaderRow}>
              <div className={cn(cardIconBox, 'bg-primary-soft text-primary')}>
                <FileSpreadsheet className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-text-heading">Şablon ve Excel içe aktarma</p>
                <p className="text-xs text-text-muted">
                  <strong className="text-text-heading">Malzemeler</strong> sayfası: 1. satır açıklama, 2. satır başlık, 3+
                  satır veri. Malzeme numarası kayıtta sırayla atanır; &quot;Eski no malzeme no olsun&quot; Evet
                  olan satırlarda eski malzeme numarası kullanılır. Şube ve depo sistemdeki varsayılanlarla
                  gelir (eski çok sayfalı İngilizce şablonlar desteklenmez — bu sayfadan indirin).{' '}
                  <strong>{BULK_JOB_THRESHOLD + 1}+</strong> satırda kayıt arka plan işine alınır (Redis kuyruk + worker);
                  {BULK_JOB_THRESHOLD} ve altı senkron API ile gönderilir.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 border-b border-border px-4 py-3">
              <Button type="button" size="sm" variant="secondary" className="gap-1" onClick={() => void downloadTpl(false)}>
                <Download className="h-4 w-4" />
                Şablon indir
              </Button>
              <Button type="button" size="sm" className="gap-1" onClick={() => void downloadTpl(true)}>
                <Download className="h-4 w-4" />
                Örnek verili şablon
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border bg-[#f8fafd] px-3 py-2 text-xs font-semibold text-text-heading hover:bg-slate-50">
                <Upload className="h-4 w-4" />
                .xlsx yükle
                <input
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    void onFile(f);
                  }}
                />
              </label>
            </div>
            <div className="px-4 py-3 text-xs text-text-muted">
              Birim: {units.length} · Varsayılan şube: {defaultBranch ? `${defaultBranch.code}` : '—'} · Varsayılan depo:{' '}
              {defaultWarehouse ? `${defaultWarehouse.code}` : '—'}
            </div>
          </Card>

          {(jobId || jobStatus) && (
            <Card className={cn(cardMockClass, 'p-4')}>
              <p className="text-sm font-bold text-text-heading">Arka plan işi</p>
              <p className="mt-1 text-xs text-text-muted">
                {jobId ? `İş no: ${jobId}` : null}
                {jobStatus
                  ? ` · Durum: ${jobStatus.status} · İlerleme: ${jobStatus.progress_current}/${jobStatus.progress_total}`
                  : null}
              </p>
              {jobStatus?.error_message ? (
                <p className="mt-2 text-xs text-error">{jobStatus.error_message}</p>
              ) : null}
            </Card>
          )}

          {parseErrors.length > 0 && (
            <Card className={cn(cardMockClass, 'p-4')}>
              <p className="text-sm font-bold text-amber-800">Excel satır hataları (atlandı)</p>
              <ul className="mt-2 max-h-40 list-inside list-disc overflow-y-auto text-xs text-amber-900">
                {parseErrors.map((pe) => (
                  <li key={pe.excelRow}>
                    Satır {pe.excelRow}: {pe.messages.join('; ')}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className={cn(cardMockClass, 'p-0')}>
            <div className={cn(cardHeaderRow, 'justify-between')}>
              <div className="flex items-center gap-3">
                <div className={cn(cardIconBox, 'bg-sky-100 text-sky-800')}>
                  <FileSpreadsheet className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-bold text-text-heading">Satırlar ({rows.length})</p>
                  <p className="text-xs text-text-muted">Geçerli: {validCount}</p>
                </div>
              </div>
              <Button type="button" size="sm" variant="secondary" className="gap-1" onClick={() => setRows((p) => [...p, newRow(units)])}>
                <Plus className="h-4 w-4" />
                Satır ekle
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-slate-50/60 text-[10px] font-bold uppercase tracking-wide text-text-muted">
                    <th className="px-2 py-2">#</th>
                    <th className="min-w-[160px] px-2 py-2">Ad</th>
                    <th className="min-w-[120px] px-2 py-2">Eski No</th>
                    <th className="min-w-[120px] px-2 py-2">Tür</th>
                    <th className="min-w-[88px] px-2 py-2">Birim</th>
                    <th className="px-2 py-2">Alış</th>
                    <th className="px-2 py-2">Satış</th>
                    <th className="px-2 py-2">KDV%</th>
                    <th className="min-w-[88px] px-2 py-2">Marka</th>
                    <th className="px-2 py-2">Açılış</th>
                    <th className="px-2 py-2">−Stok</th>
                    <th className="px-2 py-2" title="Eski malzeme numarasını malzeme numarası olarak kullan">
                      Eski no→No
                    </th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const errs = validateRow(r, unitIds, defaultWarehouseId);
                    return (
                      <tr key={r.key} className={cn('border-b border-slate-100', errs.length ? 'bg-red-50/50' : '')}>
                        <td className="px-2 py-1.5 align-middle text-text-muted">{i + 1}</td>
                        <td className="px-2 py-1.5 align-middle">
                          <input className={inputClass} value={r.name} onChange={(e) => updateRow(r.key, { name: e.target.value })} />
                        </td>
                        <td className="px-2 py-1.5 align-middle">
                          <input
                            className={inputClass}
                            value={r.legacy_material_number ?? ''}
                            placeholder={r.inheritLegacyNumber ? 'zorunlu' : 'opsiyonel'}
                            onChange={(e) => updateRow(r.key, { legacy_material_number: e.target.value || null })}
                          />
                        </td>
                        <td className="px-2 py-1.5 align-middle">
                          <select
                            className={selectClass}
                            value={r.material_type}
                            onChange={(e) => updateRow(r.key, { material_type: e.target.value })}
                          >
                            {MAT_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {materialTypeLabel(t)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1.5 align-middle">
                          <select
                            className={selectClass}
                            value={r.base_unit_of_measure_id}
                            onChange={(e) => updateRow(r.key, { base_unit_of_measure_id: e.target.value })}
                          >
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
                            className={inputClass}
                            value={r.purchase_price ?? 0}
                            onChange={(e) => updateRow(r.key, { purchase_price: Number(e.target.value) })}
                          />
                        </td>
                        <td className="px-2 py-1.5 align-middle">
                          <input
                            type="number"
                            className={inputClass}
                            value={r.sales_price ?? 0}
                            onChange={(e) => updateRow(r.key, { sales_price: Number(e.target.value) })}
                          />
                        </td>
                        <td className="px-2 py-1.5 align-middle">
                          <select
                            className={selectClass}
                            value={String(r.vat_rate ?? 20)}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              updateRow(r.key, { vat_rate: v, purchase_vat_rate: v, sales_vat_rate: v });
                            }}
                          >
                            {VAT_OPTS.map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1.5 align-middle">
                          <input
                            className={inputClass}
                            value={r.brand ?? ''}
                            onChange={(e) => updateRow(r.key, { brand: e.target.value || null })}
                          />
                        </td>
                        <td className="px-2 py-1.5 align-middle">
                          <input
                            type="number"
                            step="any"
                            className={inputClass}
                            disabled={r.material_type === 'service'}
                            value={r.openingQuantity}
                            onChange={(e) => updateRow(r.key, { openingQuantity: Number(e.target.value) || 0 })}
                          />
                        </td>
                        <td className="px-2 py-1.5 align-middle text-center">
                          <input
                            type="checkbox"
                            checked={r.allow_negative_stock ?? false}
                            onChange={(e) => updateRow(r.key, { allow_negative_stock: e.target.checked })}
                          />
                        </td>
                        <td className="px-2 py-1.5 align-middle text-center">
                          <input
                            type="checkbox"
                            title="Eski malzeme numarasını malzeme numarası olarak kullan"
                            checked={r.inheritLegacyNumber}
                            onChange={(e) => updateRow(r.key, { inheritLegacyNumber: e.target.checked })}
                          />
                        </td>
                        <td className="px-2 py-1.5 align-middle">
                          <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => removeRow(r.key)}>
                            <Trash2 className="h-4 w-4 text-error" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rows.some((r) => validateRow(r, unitIds, defaultWarehouseId).length) && (
              <p className="border-t border-border px-4 py-2 text-xs text-error">
                Kırmızı satırlarda eksik veya geçersiz alan var; gönderilmezler.
              </p>
            )}
          </Card>

          <Card className={cn(cardMockClass, 'p-4')}>
            <p className="text-sm font-bold text-text-heading">Gönderim</p>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-2 text-xs">
                <label className="flex items-center gap-2">
                  <input type="radio" name="bulkMode" checked={mode === 'skip_errors'} onChange={() => setMode('skip_errors')} />
                  Hatalı satırları atla (skip_errors)
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="bulkMode" checked={mode === 'all_or_nothing'} onChange={() => setMode('all_or_nothing')} />
                  Hepsi geçerli olmalı (all_or_nothing)
                </label>
                <p className="mt-1 border-t border-border pt-2 text-text-muted">
                  Malzeme numarası kayıtta sırayla atanır. &quot;Eski no→No&quot; işaretli satırlarda
                  malzeme numarası eski malzeme numarası olur.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {result && (
                  <Button type="button" variant="secondary" size="sm" onClick={exportResultCsv}>
                    Sonuç CSV
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  className="gap-2"
                  onClick={() => void submit()}
                  disabled={submitting || refsLoading}
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Toplu kaydet
                </Button>
              </div>
            </div>
          </Card>

          {movementErrors.length > 0 && (
            <Card className={cn(cardMockClass, 'p-4')}>
              <p className="text-sm font-bold text-amber-900">Açılış stoğu (561/562) uyarıları</p>
              <ul className="mt-2 max-h-32 list-inside list-disc overflow-y-auto text-xs text-amber-950">
                {movementErrors.map((m) => (
                  <li key={m.row_index}>
                    Satır #{m.row_index + 1}: {m.message}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {result && (
            <Card className={cn(cardMockClass, 'p-4')}>
              <p className="text-sm font-bold text-text-heading">Sunucu sonucu</p>
              <p className="mt-1 text-xs text-text-muted">
                Toplam {result.total} · Başarılı {result.success} · Başarısız {result.failed}
              </p>
              <div className="mt-2 max-h-64 overflow-y-auto rounded-md border border-border bg-slate-50/50 p-2 font-mono text-[11px]">
                {result.items.map((it) => (
                  <div key={it.row_index} className={cn('py-0.5', it.ok ? 'text-emerald-800' : 'text-red-700')}>
                    #{it.row_index + 1} {it.ok ? `OK ${it.material_number}` : it.error}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
        </div>
      </MaterialsWorkspaceBody>
    </MaterialsWorkspaceShell>
  );
}
