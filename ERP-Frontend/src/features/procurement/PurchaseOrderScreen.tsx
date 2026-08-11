'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  ClipboardList,
  FileText,
  Link2,
  ListChecks,
  Loader2,
  Plus,
  Send,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import {
  PROCUREMENT_SIPARIS_LISTE_HREF,
  PROCUREMENT_SIPARIS_YENI_HREF,
  procurementSiparisYeniHrefWithFreshQuery,
  PROCUREMENT_TALEP_LISTE_HREF,
} from '@/features/procurement/procurementUi';
import {
  createPurchaseOrder,
  deletePurchaseOrder,
  getPurchaseOrder,
  getPurchaseRequisition,
  listPurchaseOrders,
  listPurchaseRequisitions,
  type PurchaseOrderHeaderResponse,
  type PurchaseOrderLinkedRequisitionRef,
  type PurchaseRequisitionHeaderResponse,
  type PurchaseRequisitionLineResponse,
} from '@/features/procurement/services/procurementApi';
import { purchaseOrderDeletable } from '@/features/procurement/purchaseOrderDeletable';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { ProcurementDocumentSuccessDialog } from '@/features/procurement/ProcurementDocumentSuccessDialog';
import { SupplierVoucherBalancePanel } from '@/features/procurement/SupplierVoucherBalancePanel';
import {
  ProcurementMultiBelgePickModalShell,
  ProcurementMultiBelgePickTrigger,
  ProcurementMultiPickToggleRow,
} from '@/features/procurement/ProcurementMultiBelgePickField';
import { ProcurementSearchableSelect, type ProcurementSelectOption } from '@/features/procurement/ProcurementSearchableSelect';
import {
  formatCurrencyLikeInputTr,
  formatDecimal,
  formatMoneyDisplayTr,
  isProcurementMaterialSelectable,
  isServiceMaterial,
  lineTotal,
  materialMatchesProcurementBranchOnly,
  materialMatchesProcurementCurrency,
  materialMatchesProcurementLocation,
  onLoneZeroDigitKeyDown,
  parseNum,
  procurementLineLocationError,
  sanitizeTrDecimalInput,
  selectAllIfNumericZero,
  todayIsoDate,
} from '@/features/procurement/purchaseRequisitionFormUtils';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import { randomUUID } from '@/utils/randomUUID';

type OrderLineDraft = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  ordered_quantity: string;
  unit_price: string;
  purchase_requisition_line_id: string | null;
  warehouse_id: string;
  /** Talep satırı talep miktarı (gösterim) */
  requisition_qty: number | null;
  /** Bu talep satırı için diğer siparişlerin toplamı */
  already_ordered: number | null;
  /** Talep satırındaki birim fiyat (referans tutar tavanı için) */
  requisition_unit_price: number | null;
  /** Talep satırı teslimat deposu (sipariş deposu ile karşılaştırma) */
  requisition_warehouse_id: string;
  /** Bu talep satırı için önceki siparişlerde toplam (miktar × birim fiyat) */
  already_ordered_amount: number | null;
};

/** SAS kalemleri satır şeridi — mal kabul SAS uyarılarıyla aynı görsel dil */
const PO_TALEP_HINT_PILL =
  'rounded bg-amber-500/18 px-1.5 py-0.5 text-[9px] font-semibold text-amber-950 ring-1 ring-amber-400/25';

const SAS_KALEM_TBL_HEAD_ROW =
  'border-b border-[var(--pr-line)] bg-[var(--pr-paper)] text-left align-middle text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-2)]';

const SAS_KALEM_TBL_ROW =
  'border-b border-[var(--pr-line)] transition-colors hover:bg-[#fafbff]';

/* ============================================================
   prm- görsel dili — talep ekranıyla birebir aynı yardımcı stiller
   ve bileşenler (paylaşımlı dosyaya çıkarılmadı; talep ekranı
   dokunulmadan kalsın diye burada çoğaltıldı).
============================================================ */

const prmInput: CSSProperties = {
  height: 38,
  padding: '0 12px',
  border: '1px solid var(--pm-border)',
  borderRadius: 10,
  fontSize: 13,
  color: 'var(--pm-ink)',
  background: '#f8fafc',
  outline: 'none',
  width: '100%',
  fontFamily: 'inherit',
  boxShadow: 'inset 0 1px 1px rgba(15,23,42,0.03)',
};

const prmCellInput: CSSProperties = {
  ...prmInput,
  height: 32,
  fontSize: 12.5,
  padding: '0 8px',
};

function PrmField({
  label,
  hint,
  required,
  gridColumn,
  children,
}: {
  label: ReactNode;
  hint?: string;
  required?: boolean;
  gridColumn?: string;
  children: ReactNode;
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, gridColumn, minWidth: 0 }}>
      <span style={{ fontSize: 11.5, color: 'var(--pm-ink-2)', fontWeight: 600, letterSpacing: '.02em' }}>
        {label} {required ? <span style={{ color: 'var(--pm-error)' }}>*</span> : null}
      </span>
      {children}
      {hint ? <span style={{ fontSize: 11, color: 'var(--pm-ink-3)' }}>{hint}</span> : null}
    </label>
  );
}

function PrmFormCard({
  title,
  subtitle,
  icon,
  right,
  children,
}: {
  title: string;
  subtitle?: string;
  icon: ReactNode;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="prm-surface" style={{ borderRadius: 'var(--pm-radius-lg)', padding: 0, overflow: 'hidden' }}>
      <div
        style={{
          padding: '14px 18px',
          borderBottom: '1px solid var(--pm-border-soft)',
          background: 'rgba(248,251,255,0.5)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div
          style={{
            width: 30,
            height: 30,
            borderRadius: 8,
            background: 'var(--pm-primary-soft)',
            color: 'var(--pm-primary)',
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0,
          }}
        >
          {icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--pm-ink)' }}>{title}</div>
          {subtitle ? (
            <div style={{ fontSize: 11.5, color: 'var(--pm-ink-3)', marginTop: 2 }}>{subtitle}</div>
          ) : null}
        </div>
        {right}
      </div>
      <div style={{ padding: 18 }}>{children}</div>
    </div>
  );
}

function PrmSidePanelCard({
  title,
  icon,
  children,
  style,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div
      className="prm-surface"
      style={{ borderRadius: 'var(--pm-radius-lg)', padding: '14px 16px', ...style }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span
          style={{
            width: 22,
            height: 22,
            borderRadius: 6,
            background: 'var(--pm-primary-soft)',
            color: 'var(--pm-primary)',
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0,
          }}
        >
          {icon}
        </span>
        <span
          style={{
            fontSize: 11,
            color: 'var(--pm-ink-3)',
            textTransform: 'uppercase',
            letterSpacing: '.08em',
            fontWeight: 600,
          }}
        >
          {title}
        </span>
      </div>
      {children}
    </div>
  );
}

function PrmRowKV({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
      <span style={{ color: 'var(--pm-ink-3)', fontSize: 12, flexShrink: 0 }}>{label}</span>
      <span
        style={{
          fontWeight: 600,
          fontSize: 12.5,
          color: 'var(--pm-ink)',
          textAlign: 'right',
          minWidth: 0,
          fontVariantNumeric: mono ? 'tabular-nums' : undefined,
          wordBreak: 'break-word',
        }}
      >
        {value}
      </span>
    </div>
  );
}

function PrmCheckItem({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
      <span
        style={{
          width: 16,
          height: 16,
          borderRadius: 999,
          background: ok ? 'var(--pm-success-soft)' : 'var(--pm-neutral-soft)',
          color: ok ? 'var(--pm-success)' : 'var(--pm-ink-4)',
          display: 'grid',
          placeItems: 'center',
          flexShrink: 0,
        }}
      >
        {ok ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : <X className="h-2.5 w-2.5" strokeWidth={3} />}
      </span>
      <span style={{ color: ok ? 'var(--pm-ink)' : 'var(--pm-ink-3)' }}>{label}</span>
    </div>
  );
}

type PrmBtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'bannerPrimary' | 'bannerSecondary';

function prmBtnStyle(variant: PrmBtnVariant, size: 'sm' | 'md' | 'lg'): CSSProperties {
  const sz =
    size === 'sm'
      ? { height: 30, padding: '0 10px', fontSize: 12, borderRadius: 8 }
      : size === 'lg'
        ? { height: 44, padding: '0 18px', fontSize: 14, borderRadius: 12 }
        : { height: 38, padding: '0 14px', fontSize: 13, borderRadius: 10 };
  const variantStyle: CSSProperties =
    variant === 'primary'
      ? {
          background: 'linear-gradient(90deg, var(--pm-primary), var(--pm-primary-hover))',
          color: '#fff',
          border: '1px solid transparent',
          boxShadow: '0 16px 35px rgba(0,102,204,0.26)',
        }
      : variant === 'secondary'
        ? { background: '#fff', color: 'var(--pm-ink)', border: '1px solid var(--pm-border)' }
        : variant === 'ghost'
          ? { background: 'transparent', color: 'var(--pm-ink-2)', border: '1px solid transparent' }
          : variant === 'danger'
            ? { background: 'var(--pm-error)', color: '#fff', border: '1px solid var(--pm-error)' }
            : variant === 'bannerPrimary'
              ? { background: '#fff', color: 'var(--pm-primary-strong)', border: '1px solid #fff' }
              : {
                  background: 'rgba(255,255,255,0.14)',
                  color: '#fff',
                  border: '1px solid rgba(255,255,255,0.20)',
                };
  return {
    ...sz,
    ...variantStyle,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    fontWeight: 600,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    fontFamily: 'inherit',
    transition: 'opacity .15s ease',
  };
}

/* ============================================================ */

function emptyLine(): OrderLineDraft {
  return {
    key: randomUUID(),
    material_id: '',
    unit_of_measure_id: '',
    ordered_quantity: '1',
    unit_price: '',
    purchase_requisition_line_id: null,
    warehouse_id: '',
    requisition_qty: null,
    already_ordered: null,
    requisition_unit_price: null,
    requisition_warehouse_id: '',
    already_ordered_amount: null,
  };
}

function shortSatLabel(id: string): string {
  return id.replace(/-/g, '').slice(0, 8).toUpperCase();
}

function sumOrderedByPrLine(orders: PurchaseOrderHeaderResponse[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of orders) {
    for (const l of o.lines ?? []) {
      const pid = l.purchase_requisition_line_id;
      if (!pid) continue;
      m.set(pid, (m.get(pid) ?? 0) + Number(l.ordered_quantity));
    }
  }
  return m;
}

/** Önceki siparişlerde talep satırı başına toplam satır tutarı (miktar × birim fiyat). */
function sumOrderedAmountByPrLine(orders: PurchaseOrderHeaderResponse[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of orders) {
    for (const l of o.lines ?? []) {
      const pid = l.purchase_requisition_line_id;
      if (!pid) continue;
      const qty = Number(l.ordered_quantity);
      const upRaw = l.unit_price;
      const up = upRaw != null && String(upRaw).trim() !== '' ? Number(upRaw) : 0;
      if (!Number.isFinite(qty) || !Number.isFinite(up)) continue;
      m.set(pid, (m.get(pid) ?? 0) + qty * up);
    }
  }
  return m;
}

function baselineFromPrLine(
  prLn: PurchaseRequisitionLineResponse | undefined,
): { qty: number | null; unitPrice: number | null; material_id: string; uom_id: string } | null {
  if (!prLn) return null;
  const qty = Number(prLn.quantity);
  const qtyOk = Number.isFinite(qty);
  const upRaw = prLn.unit_price;
  const upNum =
    upRaw != null && String(upRaw).trim() !== '' ? Number(upRaw) : null;
  const upOk = upNum != null && Number.isFinite(upNum);
  return {
    qty: qtyOk ? qty : null,
    unitPrice: upOk ? upNum : null,
    material_id: prLn.material_id,
    uom_id: prLn.unit_of_measure_id,
  };
}

function prLineWarehouseNorm(wid: string | null | undefined): string {
  return (wid ?? '').trim().replace(/[{}]/g, '').toLowerCase();
}

function warehouseLineLabel(id: string | null | undefined, whList: WarehouseResponse[]): string {
  const raw = (id ?? '').trim();
  if (!raw) return '—';
  const w = whList.find((x) => x.id === raw);
  if (!w) return raw.replace(/-/g, '').slice(0, 8).toUpperCase();
  const code = w.code?.trim() ?? '';
  const name = w.name?.trim() ?? '';
  if (code && name) return `${code} — ${name}`;
  return code || name || raw.replace(/-/g, '').slice(0, 8).toUpperCase();
}

/** Talep satırlarındaki teslimat depoları — yalnızca gösterim / arama (çoklu seçim süzmesinde kullanılmaz). */
function warehouseKeySetFromPr(h: PurchaseRequisitionHeaderResponse): Set<string> {
  const s = new Set<string>();
  for (const ln of h.lines ?? []) {
    s.add(prLineWarehouseNorm(ln.warehouse_id));
  }
  return s;
}

function formatPrWarehouseCodesSummary(h: PurchaseRequisitionHeaderResponse, whList: WarehouseResponse[]): string {
  const keys = [...warehouseKeySetFromPr(h)].sort();
  if (keys.length === 0) return '—';
  return keys
    .map((k) => {
      if (!k) return 'Depo atanmamış';
      const w = whList.find((x) => prLineWarehouseNorm(x.id) === k);
      return w?.code?.trim() || k.replace(/-/g, '').slice(0, 8).toUpperCase();
    })
    .join(' · ');
}

function prWarehouseSearchBlob(h: PurchaseRequisitionHeaderResponse, whList: WarehouseResponse[]): string {
  const parts: string[] = [];
  for (const ln of h.lines ?? []) {
    const k = prLineWarehouseNorm(ln.warehouse_id);
    if (!k) continue;
    const w = whList.find((x) => prLineWarehouseNorm(x.id) === k);
    parts.push(w?.code ?? '', w?.name ?? '', ln.warehouse_id ?? '');
  }
  return parts.join(' ');
}

/** Yalnızca sipariş oluşturma formu; liste ayrı ekranda (`PurchaseOrderListView`). */
export function PurchaseOrderCreateScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlPrId = searchParams.get('pr')?.trim() || '';
  /** Liste / detaydan: kayıtlı siparişi aynı formda salt okunur göster. */
  const urlPoHeaderId = searchParams.get('id')?.trim() || '';

  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [approvedReqs, setApprovedReqs] = useState<PurchaseRequisitionHeaderResponse[]>([]);
  const [loadingReqList, setLoadingReqList] = useState(true);
  const [orphanSelectedReq, setOrphanSelectedReq] = useState<PurchaseRequisitionHeaderResponse | null>(null);

  const [selectedReqId, setSelectedReqId] = useState('');
  const [satPickerOpen, setSatPickerOpen] = useState(false);
  const [satDraftIds, setSatDraftIds] = useState<string[]>([]);
  const [satPickerQuery, setSatPickerQuery] = useState('');
  /** Çoklu SAT uygulaması sonrası rozet gösterimi (tek talep dropdown’da []). */
  const [bundledSatIds, setBundledSatIds] = useState<string[]>([]);
  /** Kayıtlı SAS API’sinden gelen bağlı SAT listesi (belge no fallback için). */
  const [savedPoLinkedRefs, setSavedPoLinkedRefs] = useState<PurchaseOrderLinkedRequisitionRef[]>([]);
  const [loadingReqDoc, setLoadingReqDoc] = useState(false);

  const [partnerId, setPartnerId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [orderDate, setOrderDate] = useState(todayIsoDate());
  /** Teslim / termin tarihi — opsiyonel; kullanıcı girer. */
  const [deliveryDate, setDeliveryDate] = useState('');
  const [currency, setCurrency] = useState('TRY');
  const [documentNo, setDocumentNo] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [lines, setLines] = useState<OrderLineDraft[]>([emptyLine()]);

  const [formError, setFormError] = useState('');
  const [orderDocSuccess, setOrderDocSuccess] = useState<{ documentNo: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [createConfirmOpen, setCreateConfirmOpen] = useState(false);
  const [talepMismatchDialogOpen, setTalepMismatchDialogOpen] = useState(false);
  const poFromUrlAppliedRef = useRef(false);
  const skipTalepMismatchGuardRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [viewingSavedPoId, setViewingSavedPoId] = useState<string | null>(null);
  /** Görüntülenen kayıtlı sipariş silinebilir mi? (açık, teslimsiz, faturasız, post-MAK'sız) */
  const [canDeleteSavedPo, setCanDeleteSavedPo] = useState(false);
  /** Görüntülenen sipariş silinince serbest moda dönecek taslak mal kabul satırı var mı? */
  const [savedPoHasDraftReceipt, setSavedPoHasDraftReceipt] = useState(false);
  const [deletingPo, setDeletingPo] = useState(false);
  const [deletePoConfirmOpen, setDeletePoConfirmOpen] = useState(false);
  /** Kayıtlı sipariş + bağlı talep(ler): görüntülemede talep ile satır karşılaştırması (çoklu SAT’ta tüm başlıklar). */
  const [comparisonPrDocs, setComparisonPrDocs] = useState<PurchaseRequisitionHeaderResponse[]>([]);
  const [comparisonPrLoading, setComparisonPrLoading] = useState(false);
  const [comparisonPrError, setComparisonPrError] = useState('');

  const supplierSelectOptions = useMemo<ProcurementSelectOption[]>(() => {
    const rows = suppliers.map((p) => ({
      value: p.id,
      prefix: p.code?.trim() || undefined,
      title: (p.legal_name || p.search_name || p.code || '').trim() || p.id,
      subtitle:
        p.legal_name && p.search_name && p.legal_name !== p.search_name ? p.search_name : undefined,
    }));
    if (partnerId && !rows.some((r) => r.value === partnerId)) {
      const cur = suppliers.find((p) => p.id === partnerId);
      if (cur) {
        return [
          {
            value: cur.id,
            prefix: cur.code?.trim() || undefined,
            title: (cur.legal_name || cur.search_name || cur.code || '').trim() || cur.id,
            subtitle:
              cur.legal_name && cur.search_name && cur.legal_name !== cur.search_name
                ? cur.search_name
                : undefined,
          },
          ...rows,
        ];
      }
    }
    return rows;
  }, [suppliers, partnerId]);

  const warehousesForBranch = useMemo(() => {
    if (!branchId) return warehouses;
    return warehouses.filter((w) => w.branch_id === branchId);
  }, [warehouses, branchId]);

  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);

  const branchPoOptions = useMemo(
    () =>
      branches.map((b) => ({
        value: b.id,
        title: `${b.code} — ${b.name}`,
        subtitle: b.is_default ? 'Varsayılan şube' : undefined,
      })),
    [branches],
  );

  const poBranchMaterialFilterActive = Boolean(branchId.trim());

  const purchaseOrderMaterialModalSubtitle = useMemo(() => {
    const base = 'Malzeme kodu, tanım veya sınıf ile arama yapın.';
    if (!poBranchMaterialFilterActive) {
      return `${base} Liste; şube ve satır deposu seçimine göre daraltılır (SAT süzümü ile uyumlu).`;
    }
    return `${base} Liste şube ve seçilen teslimat deposuna göre süzülür.`;
  }, [poBranchMaterialFilterActive]);

  /**
   * Her satırda yalnızca şube/depoya göre süzülmüş katalog + o satırın mevcut `material_id`'si (talep satırında
   * zorunlu kalem dahil). Tüm satırların mallarını tek listeye gömmek seçici modalı şişiriyordu.
   */
  const materialPoOptionsByLineKey = useMemo(() => {
    const selectable = materials
      .filter(isProcurementMaterialSelectable)
      .filter((m) => materialMatchesProcurementCurrency(m, currency));

    const buildScoped = (lineWh: string) => {
      const wh = lineWh.trim();
      return branchId.trim() && wh
        ? selectable.filter((m) => materialMatchesProcurementLocation(m, branchId, wh))
        : branchId.trim()
          ? selectable.filter((m) => materialMatchesProcurementBranchOnly(m, branchId))
          : selectable;
    };

    const pushLineMaterialInto = (
      opts: ProcurementSelectOption[],
      seen: Set<string>,
      line: OrderLineDraft,
    ) => {
      const mid = line.material_id?.trim();
      if (!mid || seen.has(mid)) return;
      const m = materials.find((x) => x.id === mid);
      if (m && isProcurementMaterialSelectable(m)) {
        seen.add(mid);
        opts.push({
          value: m.id,
          prefix: m.material_number,
          title: m.name,
          subtitle: materialTypeLabel(m.material_type ?? ''),
        });
        return;
      }
      seen.add(mid);
      const short = mid.replace(/-/g, '').slice(0, 8).toUpperCase();
      opts.push({
        value: mid,
        prefix: '—',
        title: `Malzeme (${short})`,
        subtitle: 'Katalogda yok veya seçilemez; mevcut satır kaydı',
      });
    };

    const byKey = new Map<string, ProcurementSelectOption[]>();
    for (const line of lines) {
      const scoped = buildScoped(line.warehouse_id ?? '');
      const baseOpts: ProcurementSelectOption[] = scoped.map((m) => ({
        value: m.id,
        prefix: m.material_number,
        title: m.name,
        subtitle: materialTypeLabel(m.material_type ?? ''),
      }));
      const opts = [...baseOpts];
      const seen = new Set(opts.map((o) => o.value));
      pushLineMaterialInto(opts, seen, line);
      byKey.set(line.key, opts);
    }
    return byKey;
  }, [materials, lines, branchId, currency]);

  const lineWarehouseOptsByKey = useMemo(() => {
    const m = new Map<string, ProcurementSelectOption[]>();
    for (const line of lines) {
      /* Malzeme kartında varsayılan depo tanımlıysa yalnız o depo; aksi halde şubenin tüm depoları. */
      const mat = line.material_id ? materials.find((x) => x.id === line.material_id) : undefined;
      const defWh = mat?.default_warehouse_id?.trim() || '';
      let scoped = warehousesForBranch;
      if (defWh) {
        const only = warehousesForBranch.filter((w) => w.id === defWh);
        if (only.length) scoped = only;
      }
      const base = scoped.map((w) => ({
        value: w.id,
        title: `${w.code} — ${w.name}`,
        subtitle: w.is_default ? 'Varsayılan depo' : undefined,
      }));
      const wid = line.warehouse_id?.trim() ?? '';
      if (!wid || base.some((o) => o.value === wid)) {
        m.set(line.key, base);
        continue;
      }
      const w = warehouses.find((x) => x.id === wid);
      const short = wid.replace(/-/g, '').slice(0, 8).toUpperCase();
      m.set(line.key, [
        ...base,
        {
          value: wid,
          title: w ? `${w.code} — ${w.name}` : `Depo (${short})`,
          subtitle: w ? 'Şube filtresi dışında; kayıttaki değer korunur.' : 'Tanım listesinde bulunamadı.',
        },
      ]);
    }
    return m;
  }, [lines, warehousesForBranch, warehouses, materials]);

  const unitPoSelectOptions = useMemo<ProcurementSelectOption[]>(() => {
    const base = units.map((u) => ({
      value: u.id,
      title: u.code,
      subtitle: u.name?.trim() || undefined,
    }));
    const seen = new Set(base.map((b) => b.value));
    const extras: ProcurementSelectOption[] = [];
    for (const l of lines) {
      const uid = l.unit_of_measure_id?.trim();
      if (!uid || seen.has(uid)) continue;
      const u = units.find((x) => x.id === uid);
      if (u) {
        extras.push({ value: u.id, title: u.code, subtitle: u.name?.trim() || undefined });
        seen.add(uid);
      } else {
        const short = uid.replace(/-/g, '').slice(0, 8).toUpperCase();
        extras.push({
          value: uid,
          title: short,
          subtitle: 'Tanım listesinde yok; satırdaki birim',
        });
        seen.add(uid);
      }
    }
    return extras.length ? [...extras, ...base] : base;
  }, [units, lines]);

  /** Satır bazlı malzeme–şube/depo uyumsuzlukları — anlık hata için. */
  const lineLocationErrorByKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const line of lines) {
      const err = procurementLineLocationError(
        line.material_id,
        line.material_id ? materialById.get(line.material_id) : undefined,
        branchId,
        line.warehouse_id,
        currency,
      );
      if (err) m.set(line.key, err);
    }
    return m;
  }, [lines, materialById, branchId, currency]);

  const hasLocationError = lineLocationErrorByKey.size > 0;

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [s, m, u, br, wh] = await Promise.all([
        getSuppliers(),
        listMaterials({ limit: 10000 }),
        listUnitsOfMeasure(),
        listBranches().catch(() => [] as AccountingBranch[]),
        listWarehouses(true).catch(() => [] as WarehouseResponse[]),
      ]);
      setSuppliers(s);
      setMaterials(m);
      setUnits(u);
      setBranches(br.filter((b) => b.is_active));
      setWarehouses(wh);
    } catch {
      setSuppliers([]);
      setMaterials([]);
      setUnits([]);
      setBranches([]);
      setWarehouses([]);
    } finally {
      setLoadingRefs(false);
    }
  }, []);

  const loadApprovedReqs = useCallback(async () => {
    setLoadingReqList(true);
    try {
      const cy = new Date().getFullYear();
      const res = await listPurchaseRequisitions({
        status: 'approved',
        limit: 500,
        skip: 0,
        request_date_from: `${cy - 1}-01-01`,
        request_date_to: `${cy + 1}-12-31`,
      });
      setApprovedReqs(res.items ?? []);
    } catch {
      setApprovedReqs([]);
    } finally {
      setLoadingReqList(false);
    }
  }, []);

  const reqsForSelect = useMemo(() => {
    const base = [...approvedReqs];
    if (orphanSelectedReq && !base.some((r) => r.id === orphanSelectedReq.id)) {
      return [orphanSelectedReq, ...base];
    }
    return base;
  }, [approvedReqs, orphanSelectedReq]);

  const satIdsForBanner = useMemo(
    () => (bundledSatIds.length ? bundledSatIds : selectedReqId ? [selectedReqId] : []),
    [bundledSatIds, selectedReqId],
  );

  const satBannerChips = useMemo(() => {
    return satIdsForBanner.map((id) => {
      const r = reqsForSelect.find((x) => x.id === id);
      const savedRef = savedPoLinkedRefs.find((x) => x.id === id);
      const label =
        r?.document_no?.trim() ||
        savedRef?.document_no?.trim() ||
        `SAT-${shortSatLabel(id)}`;
      const secondary = r
        ? `${r.request_date ?? '—'} · ${r.lines?.length ?? 0} kalem · ${formatPrWarehouseCodesSummary(r, warehouses)}`
        : savedRef
          ? 'Kayıtlı sipariş bağlantısı'
          : 'Belge özeti yüklenemedi';
      return { id, primary: label, secondary };
    });
  }, [satIdsForBanner, reqsForSelect, warehouses, savedPoLinkedRefs]);

  /** Yeni siparişte önce SAT seçilmeden şube / tedarikçi / tarih / kalem alanları kapalı. */
  const satGateLocked = !viewingSavedPoId && satIdsForBanner.length === 0;

  const selectedTalepDocLabel = useMemo(() => {
    const ids = bundledSatIds.length ? bundledSatIds : selectedReqId ? [selectedReqId] : [];
    if (ids.length === 0) return '—';
    if (ids.length > 1) return `${ids.length} talep (SAT)`;
    const id = ids[0]!;
    const r = reqsForSelect.find((x) => x.id === id);
    const d = r?.document_no?.trim();
    if (d) return d;
    const lr = savedPoLinkedRefs.find((x) => x.id === id);
    const dn = lr?.document_no?.trim();
    if (dn) return dn;
    return `SAT-${shortSatLabel(id)}`;
  }, [bundledSatIds, selectedReqId, reqsForSelect, savedPoLinkedRefs]);

  const satPickerAnchorReq = useMemo(
    () => reqsForSelect.find((r) => r.id === satDraftIds[0]) ?? null,
    [reqsForSelect, satDraftIds],
  );

  const satPickerVisibleRows = useMemo(() => {
    const q = satPickerQuery.trim().toLowerCase();
    const anchor = satPickerAnchorReq;
    return reqsForSelect.filter((r) => {
      if (anchor && r.id !== anchor.id) {
        if ((r.branch_id ?? '') !== (anchor.branch_id ?? '')) return false;
      }
      if (!q) return true;
      const blob = [
        r.document_no ?? '',
        r.request_date ?? '',
        r.notes ?? '',
        prWarehouseSearchBlob(r, warehouses),
        r.id,
      ]
        .join(' ')
        .toLowerCase();
      return blob.includes(q);
    });
  }, [reqsForSelect, satPickerAnchorReq, satPickerQuery, warehouses]);

  const satPickerScopeHint = useMemo(() => {
    if (!satPickerAnchorReq) {
      return <span>Bir SAT seçtikten sonra liste aynı şubeye göre süzülür.</span>;
    }
    const brCode = satPickerAnchorReq.branch_id
      ? branchById.get(satPickerAnchorReq.branch_id)?.code ?? '—'
      : '—';
    return (
      <span>
        Çoklu seçimde süzüm:{' '}
        <strong className="font-semibold text-[var(--pr-ink-2)]">aynı şube</strong>. Şube kodu:{' '}
        <span className="font-bold text-[var(--pr-ink-2)]">{brCode}</span>
      </span>
    );
  }, [satPickerAnchorReq, branchById]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    void loadApprovedReqs();
  }, [loadApprovedReqs]);

  useEffect(() => {
    if (!selectedReqId) {
      setOrphanSelectedReq(null);
      return;
    }
    if (approvedReqs.some((r) => r.id === selectedReqId)) {
      setOrphanSelectedReq(null);
      return;
    }
    let cancelled = false;
    void getPurchaseRequisition(selectedReqId)
      .then((h) => {
        if (!cancelled) setOrphanSelectedReq(h);
      })
      .catch(() => {
        if (!cancelled) setOrphanSelectedReq(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedReqId, approvedReqs]);

  /**
   * Şube değişince satır depoları şube dışı kalırsa temizlenir.
   */
  useEffect(() => {
    if (viewingSavedPoId) return;
    if (loadingRefs) return;
    if (!warehouses.length) return;
    setLines((prev) =>
      prev.map((line) => {
        const w = line.warehouse_id?.trim();
        if (!w) return line;
        if (warehousesForBranch.some((x) => x.id === w)) return line;
        return { ...line, warehouse_id: '' };
      }),
    );
  }, [warehousesForBranch, viewingSavedPoId, loadingRefs, warehouses.length]);

  useEffect(() => {
    poFromUrlAppliedRef.current = false;
  }, [urlPoHeaderId]);

  useEffect(() => {
    if (!urlPoHeaderId || loadingRefs) return;
    if (poFromUrlAppliedRef.current) return;
    let cancelled = false;
    void (async () => {
      setFormError('');
      setOrderDocSuccess(null);
      try {
        const po = await getPurchaseOrder(urlPoHeaderId);
        if (cancelled) return;
        setViewingSavedPoId(urlPoHeaderId);
        setCanDeleteSavedPo(purchaseOrderDeletable(po));
        setSavedPoHasDraftReceipt(po.has_purchase_receipt === true && po.has_posted_purchase_receipt !== true);
        setPartnerId(po.partner_id ?? '');
        setBranchId(po.branch_id ?? '');
        setOrderDate((po.order_date || '').slice(0, 10) || todayIsoDate());
        setDeliveryDate((po.delivery_date || '').slice(0, 10));
        setCurrency((po.currency_code || 'TRY').trim().toUpperCase().slice(0, 3) || 'TRY');
        setDocumentNo(po.document_no ?? '');
        setReferenceNo(po.reference_no ?? '');
        const linkedRaw = po.linked_purchase_requisitions ?? [];
        setSavedPoLinkedRefs(linkedRaw);
        const idsFromLinked = linkedRaw.map((ref) => ref.id).filter(Boolean);
        if (idsFromLinked.length > 1) {
          setBundledSatIds(idsFromLinked);
          setSelectedReqId(idsFromLinked[0] ?? '');
        } else if (idsFromLinked.length === 1) {
          setBundledSatIds([]);
          setSelectedReqId(idsFromLinked[0]!);
        } else {
          setBundledSatIds([]);
          const hdrId = (po.purchase_requisition_id ?? '').trim();
          setSelectedReqId(hdrId);
          if (hdrId && linkedRaw.length === 0) {
            setSavedPoLinkedRefs([
              { id: hdrId, document_no: po.purchase_requisition_document_no ?? null },
            ]);
          }
        }
        const mapped: OrderLineDraft[] = (po.lines ?? []).map((ln) => ({
          key: randomUUID(),
          material_id: ln.material_id,
          unit_of_measure_id: ln.unit_of_measure_id,
          ordered_quantity: formatDecimal(String(ln.ordered_quantity), 4),
          unit_price:
            ln.unit_price != null && String(ln.unit_price).trim() !== ''
              ? formatCurrencyLikeInputTr(String(ln.unit_price))
              : '',
          purchase_requisition_line_id: ln.purchase_requisition_line_id,
          warehouse_id: ln.warehouse_id ?? '',
          requisition_qty: null,
          already_ordered: null,
          requisition_unit_price: null,
          requisition_warehouse_id: '',
          already_ordered_amount: null,
        }));
        setLines(mapped.length ? mapped : [emptyLine()]);
        poFromUrlAppliedRef.current = true;
      } catch (e) {
        if (!cancelled) {
          setFormError(getAxiosErrorMessage(e as AxiosError));
          setViewingSavedPoId(null);
          setCanDeleteSavedPo(false);
          setSavedPoHasDraftReceipt(false);
          setSavedPoLinkedRefs([]);
          setBundledSatIds([]);
          setSelectedReqId('');
        }
        poFromUrlAppliedRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [urlPoHeaderId, loadingRefs]);

  useEffect(() => {
    if (urlPoHeaderId) return;
    poFromUrlAppliedRef.current = false;
    if (!viewingSavedPoId) return;
    setViewingSavedPoId(null);
    setCanDeleteSavedPo(false);
    setSavedPoHasDraftReceipt(false);
    setPartnerId('');
    setSelectedReqId('');
    setBundledSatIds([]);
    setSavedPoLinkedRefs([]);
    setBranchId('');
    setOrderDate(todayIsoDate());
    setDeliveryDate('');
    setCurrency('TRY');
    setDocumentNo('');
    setReferenceNo('');
    setLines([emptyLine()]);
    setFormError('');
    setOrderDocSuccess(null);
  }, [urlPoHeaderId, viewingSavedPoId]);

  /** Salt okunur sipariş: bağlı tüm talepleri çekerek satır satır karşılaştırma (tek SAT kimliği yetmez). */
  useEffect(() => {
    if (!viewingSavedPoId) {
      setComparisonPrDocs([]);
      setComparisonPrError('');
      setComparisonPrLoading(false);
      return;
    }
    const rawIds =
      bundledSatIds.length > 0
        ? bundledSatIds
        : selectedReqId.trim()
          ? [selectedReqId.trim()]
          : [];
    const uniq = [...new Set(rawIds.filter(Boolean))];
    if (!uniq.length) {
      setComparisonPrDocs([]);
      setComparisonPrError('');
      setComparisonPrLoading(false);
      return;
    }
    let cancelled = false;
    setComparisonPrLoading(true);
    setComparisonPrError('');
    setComparisonPrDocs([]);
    void Promise.all(uniq.map((id) => getPurchaseRequisition(id)))
      .then((headers) => {
        if (!cancelled) setComparisonPrDocs(headers);
      })
      .catch(() => {
        if (!cancelled) {
          setComparisonPrDocs([]);
          setComparisonPrError(
            'Bağlı talep(ler) yüklenemedi; miktar/fiyat/talep satırı göstergeleri kullanılamıyor.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setComparisonPrLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewingSavedPoId, bundledSatIds, selectedReqId]);

  /**
   * URL `?pr=` ile seçilen talep kimliği: onaylı liste henüz gelmeden de doğrudan GET ile eşlenir;
   * `loadingReqList` beklemek bazı geçişlerde seçimin hiç uygulanmamasına yol açıyordu.
   */
  useEffect(() => {
    if (urlPoHeaderId) return;
    const prId = urlPrId.trim();
    if (!prId) return;

    let cancelled = false;

    if (approvedReqs.some((r) => r.id === prId)) {
      setSelectedReqId(prId);
      return;
    }

    void (async () => {
      try {
        const h = await getPurchaseRequisition(prId);
        if (cancelled) return;
        const st = (h.status || '').toLowerCase();
        if (st !== 'approved') {
          setFormError('Bağlantıdaki talep onaylı değil veya bulunamadı.');
          return;
        }
        setSelectedReqId(prId);
      } catch {
        if (!cancelled) setFormError('Talep yüklenemedi veya siparişe uygun değil.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [urlPrId, urlPoHeaderId, approvedReqs]);

  /**
   * Tek talep (URL veya seçim sonrası `selectedReqId` / rozet dizisinde tek id): şube, depo ve satırlar
   * ilgili talepten anında doğrulanır. Çoklu SAT (`bundledSatIds.length > 1`): veri tamamen modal
   * hidrasyonundan gelir; burada beklenmez (iki kaynak yarışması / eski şube kalması önlenir).
   */
  useEffect(() => {
    if (viewingSavedPoId) return;

    const multiBundled = bundledSatIds.length > 1;
    if (multiBundled) return;

    const singleIdRaw =
      bundledSatIds.length === 1 ? bundledSatIds[0] : selectedReqId;
    const singleId = singleIdRaw?.trim() ?? '';

    if (!singleId) {
      setLines([emptyLine()]);
      setFormError('');
      setBranchId('');
      setCurrency('TRY');
      return;
    }

    let cancelled = false;
    void (async () => {
      setLoadingReqDoc(true);
      setFormError('');
      try {
        const [h, poRows] = await Promise.all([
          getPurchaseRequisition(singleId),
          listPurchaseOrders({ purchase_requisition_id: singleId, limit: 200 }),
        ]);
        if (cancelled) return;
        if ((h.status || '').toLowerCase() !== 'approved') {
          setFormError('Seçilen kayıt onaylı değil; siparişe yalnızca onaylı talepler bağlanır.');
          setLines([emptyLine()]);
          return;
        }
        setBranchId(h.branch_id ?? '');
        setCurrency((h.currency_code ?? 'TRY').toUpperCase().slice(0, 3) || 'TRY');
        const orderedMap = sumOrderedByPrLine(poRows);
        const amountOrderedMap = sumOrderedAmountByPrLine(poRows);
        const rawLines = h.lines ?? [];
        const nextLines: OrderLineDraft[] = rawLines.map((ln) => {
          const reqQ = Number(ln.quantity);
          const already = orderedMap.get(ln.id) ?? 0;
          const defaultQty = reqQ > 0 ? reqQ : 1;
          const ru =
            ln.unit_price != null && String(ln.unit_price).trim() !== ''
              ? Number(ln.unit_price)
              : null;
          return {
            key: randomUUID(),
            material_id: ln.material_id,
            unit_of_measure_id: ln.unit_of_measure_id,
            ordered_quantity: formatDecimal(String(defaultQty), 4),
            unit_price:
              ln.unit_price != null && String(ln.unit_price).trim() !== ''
                ? formatCurrencyLikeInputTr(String(ln.unit_price))
                : '',
            purchase_requisition_line_id: ln.id,
            warehouse_id: ln.warehouse_id ?? '',
            requisition_qty: reqQ,
            already_ordered: already,
            requisition_unit_price: ru,
            requisition_warehouse_id: ln.warehouse_id ?? '',
            already_ordered_amount: amountOrderedMap.get(ln.id) ?? 0,
          };
        });
        if (!nextLines.length) {
          setFormError('Bu talepte sipariş satırı yok; önce talebe kalem ekleyin.');
          setLines([emptyLine()]);
          setSelectedReqId('');
          setBundledSatIds([]);
          return;
        }
        setLines(nextLines);
        setReferenceNo('');
      } catch {
        if (!cancelled) {
          setFormError('Satın alma talebi yüklenemedi.');
        }
      } finally {
        if (!cancelled) setLoadingReqDoc(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedReqId, viewingSavedPoId, bundledSatIds]);

  const clearRequisition = () => {
    setSelectedReqId('');
    setBundledSatIds([]);
    setLines([emptyLine()]);
    setFormError('');
    setBranchId('');
    setCurrency('TRY');
    const params = new URLSearchParams(searchParams.toString());
    if (!params.has('pr')) return;
    params.delete('pr');
    const next = params.toString();
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  };

  const hydratePurchaseOrderFromSatIds = useCallback(async (ids: string[]): Promise<boolean> => {
    setLoadingReqDoc(true);
    setFormError('');
    try {
      const docs = await Promise.all(ids.map((id) => getPurchaseRequisition(id)));
      const poRowsByReq = await Promise.all(ids.map((id) => listPurchaseOrders({ purchase_requisition_id: id, limit: 200 })));
      const first = docs[0];
      if (!first) {
        return false;
      }
      if (docs.some((h) => (h.status || '').toLowerCase() !== 'approved')) {
        setFormError('Çoklu seçime yalnızca onaylı SAT belgeleri eklenebilir.');
        return false;
      }
      const refBranch = first.branch_id ?? null;
      if (docs.some((h) => (h.branch_id ?? null) !== refBranch)) {
        setFormError(
          'Birleştirilecek talepler aynı şubeyi paylaşmalıdır; farklı şubeli SAT seçilemez.',
        );
        return false;
      }
      if (!refBranch) {
        setFormError('Seçilen taleplerde şube tanımlı olmalıdır.');
        return false;
      }
      const refCurrency = (first.currency_code ?? 'TRY').toUpperCase().slice(0, 3) || 'TRY';
      if (
        docs.some(
          (h) => ((h.currency_code ?? 'TRY').toUpperCase().slice(0, 3) || 'TRY') !== refCurrency,
        )
      ) {
        setFormError('Birleştirilecek talepler aynı para birimini paylaşmalıdır.');
        return false;
      }
      const nextLines = docs.flatMap((h, docIndex) => {
        const orderedMap = sumOrderedByPrLine(poRowsByReq[docIndex] ?? []);
        const amountOrderedMap = sumOrderedAmountByPrLine(poRowsByReq[docIndex] ?? []);
        return (h.lines ?? []).map((ln) => {
          const reqQ = Number(ln.quantity);
          const already = orderedMap.get(ln.id) ?? 0;
          const defaultQty = reqQ > 0 ? reqQ : 1;
          const ru = ln.unit_price != null && String(ln.unit_price).trim() !== '' ? Number(ln.unit_price) : null;
          return {
            key: randomUUID(),
            material_id: ln.material_id,
            unit_of_measure_id: ln.unit_of_measure_id,
            ordered_quantity: formatDecimal(String(defaultQty), 4),
            unit_price:
              ln.unit_price != null && String(ln.unit_price).trim() !== ''
                ? formatCurrencyLikeInputTr(String(ln.unit_price))
                : '',
            purchase_requisition_line_id: ln.id,
            warehouse_id: ln.warehouse_id ?? '',
            requisition_qty: reqQ,
            already_ordered: already,
            requisition_unit_price: ru,
            requisition_warehouse_id: ln.warehouse_id ?? '',
            already_ordered_amount: amountOrderedMap.get(ln.id) ?? 0,
          };
        });
      });
      if (!nextLines.length) {
        setFormError('Seçilen SAT belgelerinde siparişe aktarılacak kalem bulunamadı.');
        return false;
      }

      setBundledSatIds(ids);
      setSelectedReqId(ids.length === 1 ? ids[0] : '');
      setBranchId(refBranch ?? '');
      setCurrency(refCurrency);
      setLines(nextLines);
      setReferenceNo('');
      return true;
    } catch {
      setFormError('Seçilen SAT belgeleri yüklenemedi.');
      return false;
    } finally {
      setLoadingReqDoc(false);
    }
  }, []);

  const openSatPicker = () => {
    setSatPickerQuery('');
    setSatDraftIds(satIdsForBanner.length ? [...satIdsForBanner] : []);
    setSatPickerOpen(true);
  };

  const toggleSatDraft = useCallback((id: string) => {
    setSatDraftIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const applySatPicker = async () => {
    if (!satDraftIds.length) {
      setSatPickerOpen(false);
      return;
    }
    const ok = await hydratePurchaseOrderFromSatIds(satDraftIds);
    if (ok) setSatPickerOpen(false);
  };

  const removeSatBannerChip = async (id: string) => {
    const next = satIdsForBanner.filter((x) => x !== id);
    if (!next.length) {
      clearRequisition();
      return;
    }
    await hydratePurchaseOrderFromSatIds(next);
  };

  const addLine = () => {
    setLines((prev) => [...prev, emptyLine()]);
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  };

  const updateLine = (key: string, patch: Partial<OrderLineDraft>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.material_id != null && patch.material_id !== l.material_id && !l.purchase_requisition_line_id) {
          if (!patch.material_id.trim()) {
            next.unit_of_measure_id = '';
            next.unit_price = '';
          } else {
            const mat = materials.find((m) => m.id === patch.material_id);
            if (mat) {
              const pu = mat.purchase_unit_of_measure_id?.trim();
              next.unit_of_measure_id = pu || mat.base_unit_of_measure_id;
              const n = parseNum(mat.purchase_price);
              next.unit_price =
                n != null && Number.isFinite(n) && n >= 0
                  ? formatCurrencyLikeInputTr(String(n))
                  : formatCurrencyLikeInputTr('0');
              /* Malzeme kartında varsayılan depo tanımlıysa teslimat deposunu otomatik ata. */
              const defWh = mat.default_warehouse_id?.trim();
              if (defWh) {
                next.warehouse_id = defWh;
              }
            }
          }
        }
        return next;
      }),
    );
  };

  const estimatedTotal = useMemo(
    () => lines.reduce((s, l) => s + lineTotal(l.ordered_quantity, l.unit_price), 0),
    [lines],
  );

  const currencyOk = /^[A-Za-z]{3}$/.test(currency.trim());
  const linesForSubmit = useMemo(() => {
    return lines.filter((l) => l.material_id && l.unit_of_measure_id);
  }, [lines]);

  const summaryWarehouseCodes = useMemo(() => {
    const ids = [
      ...new Set(
        linesForSubmit.map((l) => l.warehouse_id?.trim()).filter((x): x is string => Boolean(x)),
      ),
    ];
    if (!ids.length) return '—';
    return ids
      .map((id) => {
        const w = warehouses.find((x) => x.id === id);
        return w?.code?.trim() || id.replace(/-/g, '').slice(0, 8).toUpperCase();
      })
      .join(', ');
  }, [linesForSubmit, warehouses]);

  const validationChecks = useMemo(() => {
    const hasBranch = Boolean(branchId.trim());
    const lineWarehousesOk = linesForSubmit.every((l) => {
      const service = isServiceMaterial(materialById.get(l.material_id));
      return service || Boolean(l.warehouse_id?.trim());
    });
    const hasSupplier = Boolean(partnerId);
    const hasLines = linesForSubmit.length > 0;
    const hasOrderDate = Boolean(orderDate.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(orderDate.trim());
    let qtyOk = true;
    let priceOk = true;
    for (const l of linesForSubmit) {
      const q = parseNum(l.ordered_quantity);
      if (q == null || q <= 0) qtyOk = false;
      const upRaw = l.unit_price.trim();
      const up = upRaw === '' ? null : parseNum(upRaw);
      if (upRaw === '' || up == null || !Number.isFinite(up) || up < 0) priceOk = false;
    }
    const hasSatSelected = satIdsForBanner.length > 0;
    return {
      hasSatSelected,
      hasBranch,
      lineWarehousesOk,
      hasSupplier,
      hasLines,
      hasOrderDate,
      qtyOk,
      priceOk,
      currencyOk,
    };
  }, [branchId, partnerId, linesForSubmit, currencyOk, orderDate, viewingSavedPoId, satIdsForBanner.length]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (viewingSavedPoId) return;
    setFormError('');
    setOrderDocSuccess(null);
    if (satIdsForBanner.length === 0) {
      setFormError('Önce en az bir onaylı talep (SAT) seçmelisiniz.');
      return;
    }
    if (!branchId.trim()) {
      setFormError('Şube seçimi zorunludur.');
      return;
    }
    if (hasLocationError) {
      setFormError(
        'Bazı satırlarda malzeme, seçili şube/depo ile uyumlu değil. Kırmızı işaretli satırları düzeltin.',
      );
      return;
    }
    if (!partnerId) {
      setFormError('Tedarikçi seçimi zorunludur.');
      return;
    }
    if (!orderDate.trim()) {
      setFormError('Belge tarihi girilmelidir.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(orderDate.trim())) {
      setFormError('Belge tarihi geçerli bir tarih olmalıdır (Yıl-Ay-Gün).');
      return;
    }
    const cur = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) {
      setFormError('Para birimi üç harfli para kodu ile yazılmalıdır (örneğin TRY).');
      return;
    }
    const payloadLines = linesForSubmit.map((l) => {
      const up = l.unit_price.trim();
      const service = isServiceMaterial(materialById.get(l.material_id));
      return {
        material_id: l.material_id,
        unit_of_measure_id: l.unit_of_measure_id,
        ordered_quantity: parseNum(l.ordered_quantity) ?? 0,
        unit_price: up === '' ? null : parseNum(up),
        purchase_requisition_line_id: l.purchase_requisition_line_id,
        warehouse_id: service ? null : l.warehouse_id.trim(),
      };
    });
    if (!payloadLines.length) {
      setFormError('En az bir geçerli satır girin (malzeme ve birim seçili).');
      return;
    }
    for (const pl of payloadLines) {
      if (pl.warehouse_id !== null && !pl.warehouse_id?.trim()) {
        setFormError('Her sipariş satırı için teslimat deposu seçilmelidir.');
        return;
      }
    }
    for (const pl of payloadLines) {
      if (!Number.isFinite(pl.ordered_quantity) || pl.ordered_quantity <= 0) {
        setFormError('Sipariş miktarları pozitif olmalıdır.');
        return;
      }
      if (pl.unit_price == null || !Number.isFinite(pl.unit_price) || pl.unit_price < 0) {
        setFormError('Her kalem için birim fiyat zorunludur ve negatif olamaz.');
        return;
      }
    }
    const mismatchesReq = linesForSubmit.filter((l) => {
      if (!l.purchase_requisition_line_id) return false;
      const q = parseNum(l.ordered_quantity);
      const up = parseNum(l.unit_price.trim());
      if (q == null || !Number.isFinite(q) || up == null || !Number.isFinite(up)) return false;
      const qtyDiffers =
        l.requisition_qty != null &&
        Number.isFinite(l.requisition_qty) &&
        Math.abs(q - l.requisition_qty) > 1e-9;
      const priceDiffers =
        l.requisition_unit_price != null &&
        Number.isFinite(l.requisition_unit_price) &&
        Math.abs(up - l.requisition_unit_price) > 1e-9;
      return qtyDiffers || priceDiffers;
    });
    if (mismatchesReq.length > 0 && !skipTalepMismatchGuardRef.current) {
      setTalepMismatchDialogOpen(true);
      return;
    }
    skipTalepMismatchGuardRef.current = false;
    const orderLines = payloadLines.map((pl) => ({
      material_id: pl.material_id,
      unit_of_measure_id: pl.unit_of_measure_id,
      ordered_quantity: pl.ordered_quantity,
      unit_price: pl.unit_price!,
      purchase_requisition_line_id: pl.purchase_requisition_line_id,
      warehouse_id: pl.warehouse_id,
    }));
    setSubmitting(true);
    try {
      const created = await createPurchaseOrder({
        partner_id: partnerId,
        order_date: orderDate,
        delivery_date: deliveryDate.trim() || null,
        currency_code: cur,
        document_no: null,
        reference_no: null,
        purchase_requisition_id: selectedReqId || null,
        branch_id: branchId.trim(),
        lines: orderLines,
      });
      setDocumentNo(created.document_no?.trim() ?? '');
      setOrderDocSuccess({ documentNo: (created.document_no && created.document_no.trim()) || '—' });
      if (selectedReqId) {
        void (async () => {
          try {
            const poRows = await listPurchaseOrders({ purchase_requisition_id: selectedReqId, limit: 200 });
            const orderedMap = sumOrderedByPrLine(poRows);
            const amountMap = sumOrderedAmountByPrLine(poRows);
            setLines((prev) =>
              prev.map((l) => {
                if (!l.purchase_requisition_line_id) return l;
                const already = orderedMap.get(l.purchase_requisition_line_id) ?? l.already_ordered ?? 0;
                const alreadyAmt =
                  amountMap.get(l.purchase_requisition_line_id) ?? l.already_ordered_amount ?? 0;
                return { ...l, already_ordered: already, already_ordered_amount: alreadyAmt };
              }),
            );
          } catch {
            /* ignore */
          }
        })();
      }
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
      skipTalepMismatchGuardRef.current = false;
    }
  };

  const displayCurrency = (currency.trim().toUpperCase() || 'TRY').slice(0, 3);
  const poViewOnly = Boolean(viewingSavedPoId);

  const onOrderCreatedDialogClose = useCallback(() => {
    setOrderDocSuccess(null);
    if (!urlPoHeaderId && urlPrId) {
      setSelectedReqId('');
      setOrphanSelectedReq(null);
      setLines([emptyLine()]);
      setDocumentNo('');
      setReferenceNo('');
    }
    router.replace(PROCUREMENT_SIPARIS_LISTE_HREF);
  }, [router, urlPoHeaderId, urlPrId]);

  const executeDeletePurchaseOrder = useCallback(async () => {
    if (!viewingSavedPoId) return;
    setDeletingPo(true);
    setFormError('');
    try {
      await deletePurchaseOrder(viewingSavedPoId);
      setDeletePoConfirmOpen(false);
      router.replace(PROCUREMENT_SIPARIS_LISTE_HREF);
    } catch (e) {
      setDeletePoConfirmOpen(false);
      setFormError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setDeletingPo(false);
    }
  }, [viewingSavedPoId, router]);

  const prLineById = useMemo(() => {
    const m = new Map<string, PurchaseRequisitionLineResponse>();
    for (const doc of comparisonPrDocs) {
      for (const ln of doc.lines ?? []) {
        m.set(ln.id, ln);
      }
    }
    return m;
  }, [comparisonPrDocs]);

  const savedPoVersusTalep = useMemo(() => {
    if (!poViewOnly || comparisonPrDocs.length === 0) return null;
    let talepDisi = 0;
    let miktarFarki = 0;
    let fiyatFarki = 0;
    let depoFarki = 0;
    let malzemeBirimFarki = 0;
    for (const line of lines) {
      if (!line.material_id || !line.unit_of_measure_id) continue;
      if (!line.purchase_requisition_line_id) {
        talepDisi++;
        continue;
      }
      const prLn = prLineById.get(line.purchase_requisition_line_id);
      const base = baselineFromPrLine(prLn);
      if (!prLn || !base) continue;
      const qPo = parseNum(line.ordered_quantity);
      const upPo = parseNum(line.unit_price.trim());
      const qtyDiff =
        base.qty != null &&
        qPo != null &&
        Number.isFinite(qPo) &&
        Math.abs(qPo - base.qty) > 1e-6;
      const priceDiff =
        base.unitPrice != null &&
        upPo != null &&
        Number.isFinite(upPo) &&
        Math.abs(upPo - base.unitPrice) > 1e-6;
      const matDiff =
        line.material_id !== base.material_id || line.unit_of_measure_id !== base.uom_id;
      const whPr = prLineWarehouseNorm(prLn.warehouse_id);
      const whPo = prLineWarehouseNorm(line.warehouse_id);
      const whDiff = whPr !== '' && whPo !== '' && whPr !== whPo;
      if (qtyDiff) miktarFarki++;
      if (priceDiff) fiyatFarki++;
      if (matDiff) malzemeBirimFarki++;
      if (whDiff) depoFarki++;
    }
    const uyumsuz =
      talepDisi > 0 || miktarFarki > 0 || fiyatFarki > 0 || malzemeBirimFarki > 0 || depoFarki > 0;
    return { uyumsuz, talepDisi, miktarFarki, fiyatFarki, malzemeBirimFarki, depoFarki };
  }, [poViewOnly, comparisonPrDocs.length, lines, prLineById]);


  const bannerTitle = poViewOnly ? 'Satın alma siparişi — görüntüleme' : 'Yeni satın alma siparişi';
  const bannerDesc = poViewOnly
    ? 'Bu sipariş kaydı salt okunur olarak görüntülenmektedir. Yeni bir tedarik için yeni satın alma siparişi oluşturabilirsiniz.'
    : 'Onaylı satınalma talebini seçtikten sonra şube, tedarikçi ve sipariş kalemlerini tamamlayın. Zorunlu alanları eksiksiz doldurarak siparişi kaydedebilirsiniz.';

  const primaryDisabled =
    submitting ||
    loadingReqDoc ||
    !validationChecks.hasSatSelected ||
    !validationChecks.hasBranch ||
    !validationChecks.lineWarehousesOk ||
    !validationChecks.hasSupplier ||
    !validationChecks.currencyOk ||
    !validationChecks.hasOrderDate ||
    !validationChecks.hasLines ||
    !validationChecks.qtyOk ||
    !validationChecks.priceOk ||
    hasLocationError;

  /* Aksiyon butonları — banner ve sağ panelde paylaşılır */
  const renderActions = (placement: 'banner' | 'panel'): ReactNode[] => {
    const onBanner = placement === 'banner';
    const nodes: ReactNode[] = [];
    if (poViewOnly) {
      nodes.push(
        <Link
          key="yeni"
          href={PROCUREMENT_SIPARIS_YENI_HREF}
          prefetch={false}
          style={prmBtnStyle(onBanner ? 'bannerPrimary' : 'primary', 'md')}
          onClick={(e) => {
            e.preventDefault();
            router.push(procurementSiparisYeniHrefWithFreshQuery());
          }}
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          Yeni satın alma siparişi
        </Link>,
      );
      if (canDeleteSavedPo) {
        nodes.push(
          <button
            key="sil"
            type="button"
            style={{ ...prmBtnStyle(onBanner ? 'bannerSecondary' : 'danger', 'md'), opacity: deletingPo ? 0.55 : 1 }}
            onClick={() => setDeletePoConfirmOpen(true)}
            disabled={deletingPo}
          >
            {deletingPo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            Siparişi sil
          </button>,
        );
      }
    } else {
      nodes.push(
        <button
          key="kaydet"
          type="button"
          onClick={() => setCreateConfirmOpen(true)}
          style={{ ...prmBtnStyle(onBanner ? 'bannerPrimary' : 'primary', 'md'), opacity: primaryDisabled ? 0.55 : 1 }}
          disabled={primaryDisabled}
        >
          {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" strokeWidth={2} />}
          Siparişi kaydet
        </button>,
      );
    }
    return nodes;
  };

  const supplierCode = partnerId ? suppliers.find((p) => p.id === partnerId)?.code ?? '—' : '—';
  const branchCode = branchId ? branchById.get(branchId)?.code ?? '—' : '—';

  return (
    <div className="prm-root" style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 12 }}>
      {/* Üst gezinme */}
      <div>
        <Link href={PROCUREMENT_TALEP_LISTE_HREF} style={prmBtnStyle('ghost', 'sm')}>
          <ArrowLeft className="h-3.5 w-3.5" />
          Talep listesine dön
        </Link>
      </div>

      {/* Banner */}
      <div className="prm-banner" style={{ borderRadius: 'var(--pm-radius-xl)', padding: '22px 28px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 24,
            position: 'relative',
            zIndex: 1,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ flex: 1, minWidth: 240 }}>
            <div
              style={{
                fontSize: 11,
                color: 'rgba(255,255,255,0.72)',
                textTransform: 'uppercase',
                letterSpacing: '.15em',
                marginBottom: 8,
                fontWeight: 600,
              }}
            >
              Satınalma · {poViewOnly ? 'Sipariş' : 'Yeni Sipariş'}
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: 24,
                fontWeight: 600,
                letterSpacing: '-.3px',
                color: '#fff',
                lineHeight: 1.15,
              }}
            >
              {bannerTitle}
            </h1>
            <p
              style={{
                marginTop: 8,
                marginBottom: 0,
                color: 'rgba(255,255,255,0.84)',
                fontSize: 13.5,
                maxWidth: 680,
                lineHeight: 1.55,
              }}
            >
              {bannerDesc}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>{renderActions('banner')}</div>
        </div>
      </div>

      {loadingRefs ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '48px 0',
            fontSize: 13,
            color: 'var(--pm-ink-3)',
          }}
        >
          <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--pm-primary)' }} />
          Tanım verileri yüklenmektedir…
        </div>
      ) : (
        <form id="po-create-form" ref={formRef} onSubmit={onSubmit} className="prm-layout">
          {/* SOL */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <PrmFormCard
              title="Belge Bilgileri"
              subtitle={
                poViewOnly
                  ? 'Salt okunur görünüm; bağlı satınalma talebi kalemleri referans amaçlıdır.'
                  : 'Sipariş onaylı bir satınalma talebine dayanır; teslimat deposu satır bazında belirlenir.'
              }
              icon={<FileText className="h-[15px] w-[15px]" strokeWidth={2} />}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="prm-bilgi-grid">
                  <div style={{ minWidth: 0, gridColumn: '1 / -1' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <ProcurementMultiBelgePickTrigger
                        chipPlacement="beside"
                        density="compact"
                        label={
                          <span className="flex items-center gap-1 font-semibold leading-tight">
                            <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                            Talepler (SAT)
                          </span>
                        }
                        pickerDisabled={
                          loadingReqDoc || poViewOnly || loadingReqList || approvedReqs.length === 0
                        }
                        disabledHint={
                          !poViewOnly && approvedReqs.length === 0 && !loadingReqList
                            ? 'Onaylı SAT bulunmuyor; talep listesini kontrol edin.'
                            : undefined
                        }
                        onOpenPicker={poViewOnly ? () => undefined : openSatPicker}
                        badgeLabelShort="Seç"
                        buttonTitle={
                          poViewOnly
                            ? satBannerChips.length > 0
                              ? `${satBannerChips.length} talep`
                              : 'Bağlı talep yok'
                            : satBannerChips.length > 0
                              ? `${satBannerChips.length} talep`
                              : 'SAT seç'
                        }
                        buttonSubtitle={poViewOnly ? 'Kayıtlı — salt okunur' : 'Modal üzerinden seçim'}
                        chips={satBannerChips}
                        onRemoveChip={poViewOnly || loadingReqDoc ? undefined : removeSatBannerChip}
                        removeDisabled={loadingReqDoc}
                        footerHelp={
                          poViewOnly
                            ? undefined
                            : 'Aynı şubeye ait uyumlu SAT tek siparişte birleştirilebilir.'
                        }
                      />
                      {satIdsForBanner.length > 0 && !poViewOnly ? (
                        <div>
                          <button type="button" style={prmBtnStyle('secondary', 'sm')} onClick={clearRequisition}>
                            Bağlantıları kaldır
                          </button>
                        </div>
                      ) : null}
                      {!poViewOnly && approvedReqs.length === 0 && !loadingReqList ? (
                        <p style={{ fontSize: 11.5, color: 'var(--pm-warning, #b45309)' }}>
                          Uygun SAT yok.{' '}
                          <Link
                            href={PROCUREMENT_TALEP_LISTE_HREF}
                            style={{ fontWeight: 600, color: 'var(--pm-primary)' }}
                          >
                            Talep listesi
                          </Link>
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <PrmField
                    label={
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Truck className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Tedarikçi cari
                      </span>
                    }
                    gridColumn="1 / -1"
                  >
                    <ProcurementSearchableSelect
                      value={partnerId}
                      onChange={setPartnerId}
                      options={supplierSelectOptions}
                      placeholder={poViewOnly ? '—' : 'Tedarikçi seçiniz'}
                      searchPlaceholder="Kod, ünvan veya arama adı…"
                      disabled={loadingRefs || poViewOnly || satGateLocked}
                      debounceMs={120}
                      searchHelp="Tedarikçi kod veya unvan; net kelime büyük listelerde işe yarar."
                      presentation="modal"
                      modalTitle="Tedarikçi seçimi"
                      modalSubtitle="Siparişin tedarikçi cari kartını kod, unvan veya arama adı ile bulun."
                      aria-label="Tedarikçi"
                      className="w-full min-w-0"
                      emptyContent="Tedarikçi cari kaydı bulunamadı. Cari tanımlarını kontrol edin."
                    />
                    <SupplierVoucherBalancePanel partnerId={partnerId} procShell />
                  </PrmField>

                  <PrmField label="Sipariş tarihi" required hint="Siparişin verildiği tarih.">
                    <input
                      type="date"
                      value={orderDate}
                      onChange={(e) => setOrderDate(e.target.value)}
                      required
                      disabled={poViewOnly || satGateLocked}
                      style={{ ...prmInput, opacity: poViewOnly || satGateLocked ? 0.6 : 1 }}
                    />
                  </PrmField>

                  <PrmField label="Teslim tarihi" hint="Beklenen teslim / termin tarihi (opsiyonel).">
                    <input
                      type="date"
                      value={deliveryDate}
                      onChange={(e) => setDeliveryDate(e.target.value)}
                      disabled={poViewOnly || satGateLocked}
                      style={{ ...prmInput, opacity: poViewOnly || satGateLocked ? 0.6 : 1 }}
                    />
                  </PrmField>

                  <PrmField
                    label="Para birimi"
                    hint="Seçilen talebin para birimi — değiştirilemez."
                  >
                    <input
                      value={currency}
                      readOnly
                      disabled
                      placeholder="TRY"
                      aria-label="Para birimi kodu"
                      style={{
                        ...prmInput,
                        textTransform: 'uppercase',
                        letterSpacing: '.05em',
                        fontVariantNumeric: 'tabular-nums',
                        opacity: 0.7,
                      }}
                    />
                  </PrmField>

                  <PrmField
                    label={
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--pr-blue)]" aria-hidden />
                        Şube
                      </span>
                    }
                    hint="Şube seçilen satınalma talebinden gelir; düzenlenemez."
                  >
                    <ProcurementSearchableSelect
                      value={branchId}
                      onChange={setBranchId}
                      options={branchPoOptions}
                      placeholder={branchId ? '—' : 'Önce SAT seçiniz'}
                      searchPlaceholder="Şube kodu veya adı…"
                      searchHelp="Şube kodu veya adı."
                      disabled
                      presentation="modal"
                      modalTitle="Şube seçimi"
                      modalSubtitle={
                        poViewOnly
                          ? 'Kayıtlı sipariş şubesi'
                          : 'Siparişin muhasebe şubesini arayın ve seçin.'
                      }
                      aria-label="Muhasebe şubesi"
                      className="w-full min-w-0"
                    />
                  </PrmField>
                </div>

                {loadingReqDoc ? (
                  <p
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 11.5,
                      color: 'var(--pm-ink-3)',
                    }}
                  >
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Talep bilgileri yüklenmektedir…
                  </p>
                ) : null}

                {!poViewOnly && satGateLocked ? (
                  <p style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>
                    <span style={{ fontWeight: 600, color: 'var(--pm-ink-2)' }}>SAT:</span> En az bir onaylı talep
                    seçilmeden üst bilgi ve kalemler düzenlenemez.
                  </p>
                ) : null}

                {poViewOnly && referenceNo.trim() ? (
                  <p style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>
                    <span style={{ fontWeight: 600, color: 'var(--pm-ink-2)' }}>Kayıtlı referans:</span>{' '}
                    <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--pm-ink)' }}>
                      {referenceNo.trim()}
                    </span>
                  </p>
                ) : null}
              </div>
            </PrmFormCard>

            <PrmFormCard
              title="Sipariş Kalemleri"
              subtitle="Satınalma talebine bağlı satırlarda malzeme ve birim değiştirilemez; yalnızca miktar ve birim fiyat güncellenebilir."
              icon={<ListChecks className="h-[15px] w-[15px]" strokeWidth={2} />}
              right={
                !poViewOnly ? (
                  <button
                    type="button"
                    style={{ ...prmBtnStyle('secondary', 'sm'), opacity: satGateLocked ? 0.55 : 1 }}
                    onClick={addLine}
                    disabled={satGateLocked}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Satır Ekle
                  </button>
                ) : (
                  <span style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>{linesForSubmit.length} kalem</span>
                )
              }
            >
              {poViewOnly && satIdsForBanner.length > 0 ? (
                <div style={{ marginBottom: 12 }}>
                  {comparisonPrLoading ? (
                    <p
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 12,
                        color: 'var(--pm-ink-3)',
                      }}
                    >
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: 'var(--pm-primary)' }} />
                      Talep karşılaştırması yükleniyor…
                    </p>
                  ) : comparisonPrError ? (
                    <p style={{ fontSize: 12, color: 'var(--pm-error)' }} role="alert">
                      {comparisonPrError}
                    </p>
                  ) : savedPoVersusTalep?.uyumsuz ? (
                    <div
                      style={{
                        display: 'flex',
                        gap: 8,
                        borderRadius: 8,
                        border: '1px solid rgba(245,158,11,0.4)',
                        background: 'rgba(254,243,199,0.6)',
                        padding: '10px 12px',
                        fontSize: 12,
                        lineHeight: 1.45,
                        color: '#78350f',
                      }}
                      role="status"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: '#d97706', marginTop: 1 }} aria-hidden />
                      <div>
                        <p style={{ fontWeight: 600, color: 'var(--pm-ink)' }}>SAT referansından sapma</p>
                        <p style={{ marginTop: 4, color: 'var(--pm-ink-2)' }}>
                          Kayıtlı sipariş, bağlı talep ile birebir eşleşmiyor:
                          {savedPoVersusTalep.talepDisi ? (
                            <span style={{ marginLeft: 4 }}>
                              {savedPoVersusTalep.talepDisi} talep dışı satır
                              {savedPoVersusTalep.miktarFarki ||
                              savedPoVersusTalep.fiyatFarki ||
                              savedPoVersusTalep.malzemeBirimFarki ||
                              savedPoVersusTalep.depoFarki
                                ? ';'
                                : '.'}
                            </span>
                          ) : null}
                          {savedPoVersusTalep.miktarFarki ? (
                            <span style={{ marginLeft: 4 }}>
                              {savedPoVersusTalep.miktarFarki} satırda miktar farkı;
                            </span>
                          ) : null}
                          {savedPoVersusTalep.fiyatFarki ? (
                            <span style={{ marginLeft: 4 }}>
                              {savedPoVersusTalep.fiyatFarki} satırda birim fiyat farkı;
                            </span>
                          ) : null}
                          {savedPoVersusTalep.malzemeBirimFarki ? (
                            <span style={{ marginLeft: 4 }}>
                              {savedPoVersusTalep.malzemeBirimFarki} satırda talep ile malzeme veya birim
                              uyuşmazlığı.
                            </span>
                          ) : null}
                          {savedPoVersusTalep.depoFarki ? (
                            <span style={{ marginLeft: 4 }}>
                              {savedPoVersusTalep.depoFarki} satırda teslimat deposu farkı;
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p style={{ fontSize: 12, color: 'var(--pm-ink-2)' }}>
                      Sipariş kalemleri yüklenen talep ile uyumlu.
                    </p>
                  )}
                </div>
              ) : null}

              <div style={{ border: '1px solid var(--pm-border-soft)', borderRadius: 10, overflow: 'hidden' }}>
                <div style={{ overflowX: 'auto' }}>
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'separate',
                      borderSpacing: 0,
                      fontSize: 12.5,
                      minWidth: 820,
                    }}
                  >
                    <thead>
                      <tr>
                        {['#', 'Malzeme', 'Teslimat Deposu', 'Birim', 'Miktar', 'Birim Fiyat', 'Satır Toplam', ''].map(
                          (h, i) => (
                            <th
                              key={i}
                              style={{
                                textAlign: i >= 4 && i <= 6 ? 'right' : i === 0 || i === 3 ? 'center' : 'left',
                                padding: '9px 10px',
                                fontSize: 10.5,
                                fontWeight: 600,
                                color: 'var(--pm-ink-3)',
                                textTransform: 'uppercase',
                                letterSpacing: '.07em',
                                background: 'rgba(248,251,255,0.7)',
                                borderBottom: '1px solid var(--pm-border-soft)',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {h}
                            </th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {lines.flatMap((line, index) => {
                        const prLineLocked = Boolean(line.purchase_requisition_line_id) && !poViewOnly;
                        const locErr = lineLocationErrorByKey.get(line.key) ?? '';
                        const pid = line.purchase_requisition_line_id;
                        const prLn = pid ? prLineById.get(pid) : undefined;
                        const prBaseSnap = baselineFromPrLine(prLn);
                        const qCur = parseNum(line.ordered_quantity);
                        const upCur = parseNum(line.unit_price.trim());
                        let baselineQty: number | null = null;
                        let baselinePrice: number | null = null;
                        if (poViewOnly && prBaseSnap) {
                          baselineQty = prBaseSnap.qty;
                          baselinePrice = prBaseSnap.unitPrice;
                        } else if (!poViewOnly) {
                          baselineQty = line.requisition_qty;
                          baselinePrice = line.requisition_unit_price;
                        }
                        const qtyDiffersFromReq =
                          baselineQty != null &&
                          Number.isFinite(baselineQty) &&
                          qCur != null &&
                          Number.isFinite(qCur) &&
                          Math.abs(qCur - baselineQty) > 1e-9;
                        const priceDiffersFromReq =
                          baselinePrice != null &&
                          Number.isFinite(baselinePrice) &&
                          upCur != null &&
                          Number.isFinite(upCur) &&
                          Math.abs(upCur - baselinePrice) > 1e-9;
                        const talepWhRaw = !poViewOnly
                          ? (line.requisition_warehouse_id ?? '').trim()
                          : (prLn?.warehouse_id ?? '').trim();
                        const talepWhNorm = prLineWarehouseNorm(talepWhRaw);
                        const orderWhNorm = prLineWarehouseNorm(line.warehouse_id);
                        const warehouseDiffersFromReq =
                          Boolean(pid) &&
                          talepWhNorm !== '' &&
                          orderWhNorm !== '' &&
                          talepWhNorm !== orderWhNorm;
                        const materialDiffersFromTalep =
                          poViewOnly &&
                          prLn != null &&
                          (line.material_id !== prLn.material_id ||
                            line.unit_of_measure_id !== prLn.unit_of_measure_id);
                        const rowSapmaHighlight =
                          poViewOnly &&
                          satIdsForBanner.length > 0 &&
                          Boolean(line.material_id && line.unit_of_measure_id) &&
                          ((!pid && !comparisonPrLoading) ||
                            qtyDiffersFromReq ||
                            priceDiffersFromReq ||
                            warehouseDiffersFromReq ||
                            materialDiffersFromTalep ||
                            (pid && comparisonPrDocs.length > 0 && !comparisonPrLoading && !prLn));
                        const maxRefAmt =
                          line.requisition_qty != null &&
                          line.requisition_unit_price != null &&
                          Number.isFinite(line.requisition_unit_price)
                            ? line.requisition_qty * line.requisition_unit_price
                            : null;
                        const lt =
                          line.material_id && line.unit_of_measure_id
                            ? lineTotal(line.ordered_quantity, line.unit_price)
                            : null;
                        const deviationTooltipParts: string[] = [];
                        if (qtyDiffersFromReq && baselineQty != null) {
                          deviationTooltipParts.push(
                            `Talepte ${baselineQty.toLocaleString('tr-TR', { maximumFractionDigits: 4 })} miktar; sipariş satırında farklı.`,
                          );
                        }
                        if (priceDiffersFromReq) {
                          deviationTooltipParts.push(
                            baselinePrice != null
                              ? `Birim fiyat talepten farklı (talep ${baselinePrice.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${displayCurrency}).`
                              : 'Birim fiyat talepten farklı.',
                          );
                        }
                        if (warehouseDiffersFromReq && talepWhRaw) {
                          deviationTooltipParts.push(
                            `Talep deposu: ${warehouseLineLabel(talepWhRaw, warehouses)}.`,
                          );
                        }
                        if (materialDiffersFromTalep && prLn) {
                          deviationTooltipParts.push(
                            `Malzeme/birim talep satırı ${prLn.line_no} ile uyumsuz.`,
                          );
                        }
                        const metaStripTitle =
                          deviationTooltipParts.length > 0 ? deviationTooltipParts.join(' ') : undefined;
                        const warehouseDepotTitle = !pid
                          ? undefined
                          : comparisonPrLoading
                            ? 'Talep deposu bilgisi yükleniyor…'
                            : !prLn
                              ? 'Talep satırı yüklenen taleplerde bulunamadı.'
                              : !talepWhRaw
                                ? 'Talep satırında teslimat deposu tanımlı değil.'
                                : `Talep deposu: ${warehouseLineLabel(talepWhRaw, warehouses)}${warehouseDiffersFromReq ? ' · Sipariş deposu farklı.' : ''}`;
                        const talepDepoOzeti =
                          talepWhRaw.trim() !== '' ? warehouseLineLabel(talepWhRaw, warehouses) : null;
                        const cellTd: CSSProperties = {
                          padding: '6px 8px',
                          borderBottom: '1px solid var(--pm-border-soft)',
                          background: rowSapmaHighlight ? 'rgba(254,243,199,0.4)' : undefined,
                        };
                        const metaTd: CSSProperties = {
                          padding: 0,
                          borderBottom: '1px solid var(--pm-border-soft)',
                          background: rowSapmaHighlight ? 'rgba(254,243,199,0.55)' : 'rgba(248,251,255,0.55)',
                          verticalAlign: 'top',
                        };
                        return [
                          <tr key={`${line.key}-meta`}>
                            <td colSpan={8} style={metaTd}>
                              <div
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  gap: '4px 8px',
                                  padding: '4px 10px',
                                  fontSize: 10.5,
                                  lineHeight: 1.4,
                                  color: 'var(--pm-ink-2)',
                                }}
                                title={metaStripTitle}
                              >
                                {line.purchase_requisition_line_id ? (
                                  poViewOnly && satIdsForBanner.length > 0 ? (
                                    <>
                                      {comparisonPrLoading ? (
                                        <span style={{ color: 'var(--pm-ink-3)' }}>Talep ile karşılaştırılıyor…</span>
                                      ) : comparisonPrDocs.length === 0 ? (
                                        <span style={{ color: 'var(--pm-ink-3)' }}>
                                          Talep belgesi yüklenemedi veya bağlı talep kimliği yok.
                                        </span>
                                      ) : !prLn || !prBaseSnap ? (
                                        <span className={PO_TALEP_HINT_PILL}>Talep satırı eşlenemedi</span>
                                      ) : (
                                        <>
                                          <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--pm-ink-2)' }}>
                                            Talep {prLn.line_no}: talepte{' '}
                                            {baselineQty != null
                                              ? baselineQty.toLocaleString('tr-TR', { maximumFractionDigits: 4 })
                                              : '—'}{' '}
                                            miktar
                                            {baselinePrice != null ? (
                                              <>
                                                {' '}
                                                ·{' '}
                                                {baselinePrice.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}{' '}
                                                {displayCurrency}/birim
                                              </>
                                            ) : (
                                              <span style={{ color: 'var(--pm-ink-3)' }}> · talepte birim fiyat yok</span>
                                            )}
                                          </span>
                                          {qtyDiffersFromReq ? (
                                            <span className={PO_TALEP_HINT_PILL}>Miktar farklı</span>
                                          ) : null}
                                          {priceDiffersFromReq ? (
                                            <span className={PO_TALEP_HINT_PILL}>Birim fiyat farklı</span>
                                          ) : null}
                                          {warehouseDiffersFromReq ? (
                                            <>
                                              <span className={PO_TALEP_HINT_PILL}>Depo farklı</span>
                                              {talepDepoOzeti ? (
                                                <span
                                                  style={{
                                                    maxWidth: 'min(100%, 22rem)',
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis',
                                                    whiteSpace: 'nowrap',
                                                    fontWeight: 500,
                                                    color: 'var(--pm-ink)',
                                                  }}
                                                  title={`Talep teslimat deposu: ${talepDepoOzeti}`}
                                                >
                                                  · Talep: {talepDepoOzeti}
                                                </span>
                                              ) : null}
                                            </>
                                          ) : null}
                                          {materialDiffersFromTalep ? (
                                            <span className={PO_TALEP_HINT_PILL}>Malzeme/birim farklı</span>
                                          ) : null}
                                        </>
                                      )}
                                    </>
                                  ) : (
                                    <>
                                      <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--pm-ink-2)' }}>
                                        Talep · talepte{' '}
                                        {line.requisition_qty != null
                                          ? line.requisition_qty.toLocaleString('tr-TR', { maximumFractionDigits: 4 })
                                          : '—'}{' '}
                                        miktar
                                        {line.already_ordered != null && line.already_ordered > 0 ? (
                                          <>
                                            {' '}
                                            · önceki SAS toplam{' '}
                                            {line.already_ordered.toLocaleString('tr-TR', {
                                              maximumFractionDigits: 4,
                                            })}
                                          </>
                                        ) : null}
                                        {maxRefAmt != null ? (
                                          <>
                                            {' '}
                                            · ref. tutar{' '}
                                            {maxRefAmt.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}{' '}
                                            {displayCurrency}
                                            {line.already_ordered_amount != null &&
                                            line.already_ordered_amount > 0 ? (
                                              <>
                                                {' '}
                                                (önceki sip.:{' '}
                                                {line.already_ordered_amount.toLocaleString('tr-TR', {
                                                  maximumFractionDigits: 2,
                                                })}
                                                )
                                              </>
                                            ) : null}
                                          </>
                                        ) : (
                                          <span style={{ color: 'var(--pm-ink-3)' }}> · talep birim fiyatı yok</span>
                                        )}
                                      </span>
                                      {qtyDiffersFromReq ? (
                                        <span className={PO_TALEP_HINT_PILL}>Miktar farklı</span>
                                      ) : null}
                                      {priceDiffersFromReq ? (
                                        <span className={PO_TALEP_HINT_PILL}>Fiyat farklı</span>
                                      ) : null}
                                      {warehouseDiffersFromReq ? (
                                        <>
                                          <span className={PO_TALEP_HINT_PILL}>Depo farklı</span>
                                          {talepDepoOzeti ? (
                                            <span
                                              style={{
                                                maxWidth: 'min(100%, 22rem)',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                                fontWeight: 500,
                                                color: 'var(--pm-ink)',
                                              }}
                                              title={`Talep teslimat deposu: ${talepDepoOzeti}`}
                                            >
                                              · Talep: {talepDepoOzeti}
                                            </span>
                                          ) : null}
                                        </>
                                      ) : null}
                                    </>
                                  )
                                ) : poViewOnly ? (
                                  <span className={PO_TALEP_HINT_PILL}>Talep dışı ek satır</span>
                                ) : selectedReqId ? (
                                  <span className={PO_TALEP_HINT_PILL}>Talep dışı satır</span>
                                ) : (
                                  <span style={{ color: 'var(--pm-ink-3)' }}>Serbest satır</span>
                                )}
                              </div>
                            </td>
                          </tr>,
                          <tr key={`${line.key}-fld`}>
                            <td style={{ ...cellTd, textAlign: 'center', width: 40 }}>
                              <span
                                style={{
                                  fontSize: 12,
                                  fontWeight: 600,
                                  color: 'var(--pm-ink-3)',
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                {index + 1}
                              </span>
                            </td>
                            <td style={{ ...cellTd, minWidth: 220 }}>
                              <div
                                style={
                                  locErr
                                    ? { borderRadius: 9, boxShadow: '0 0 0 1.5px #dc2626' }
                                    : undefined
                                }
                              >
                                <ProcurementSearchableSelect
                                  key={`po-mat-${branchId}-${line.warehouse_id}-${line.key}`}
                                  value={line.material_id}
                                  onChange={(v) => updateLine(line.key, { material_id: v })}
                                  options={materialPoOptionsByLineKey.get(line.key) ?? []}
                                  placeholder="Malzeme seçiniz"
                                  searchPlaceholder="Malzeme no, ad veya tür…"
                                  disabled={poViewOnly || prLineLocked || loadingRefs || satGateLocked}
                                  allowEmpty
                                  emptyLabel="Malzeme seçilmedi"
                                  debounceMs={120}
                                  searchHelp="No, ad veya tür yazın; kısa metin tercih edin."
                                  presentation="modal"
                                  modalTitle="Sipariş satırı malzeme"
                                  modalSubtitle={purchaseOrderMaterialModalSubtitle}
                                  triggerAppearance="picker"
                                  aria-label="Sipariş satırı malzeme"
                                  className="w-full min-w-0 max-w-full"
                                  compact
                                />
                              </div>
                              {locErr ? (
                                <div
                                  style={{
                                    marginTop: 4,
                                    display: 'flex',
                                    alignItems: 'flex-start',
                                    gap: 4,
                                    fontSize: 11,
                                    lineHeight: 1.35,
                                    color: '#dc2626',
                                  }}
                                >
                                  <AlertTriangle style={{ width: 12, height: 12, flexShrink: 0, marginTop: 1 }} aria-hidden />
                                  <span>{locErr}</span>
                                </div>
                              ) : null}
                            </td>
                            <td style={{ ...cellTd, minWidth: 170 }}>
                              {isServiceMaterial(materialById.get(line.material_id)) ? (
                                <span style={{ fontSize: 11, color: 'var(--pm-ink-3)', fontStyle: 'italic' }}>Hizmet — depo yok</span>
                              ) : (
                                <ProcurementSearchableSelect
                                  key={`po-wh-${branchId}-${line.key}`}
                                  value={line.warehouse_id}
                                  onChange={(v) => updateLine(line.key, { warehouse_id: v })}
                                  options={lineWarehouseOptsByKey.get(line.key) ?? []}
                                  placeholder={branchId ? 'Depo seçiniz' : 'Önce şube seçin'}
                                  searchPlaceholder="Depo kodu veya adı…"
                                  searchHelp="Depo kodu veya adı."
                                  disabled={poViewOnly || !branchId.trim() || loadingRefs || satGateLocked}
                                  presentation="modal"
                                  modalTitle="Satır teslimat deposu"
                                  modalSubtitle="Seçili şubeye bağlı depolar listelenir."
                                  triggerAppearance="picker"
                                  triggerTitle={warehouseDepotTitle}
                                  aria-label="Sipariş satırı teslimat deposu"
                                  className="w-full min-w-0"
                                  compact
                                />
                              )}
                            </td>
                            <td style={{ ...cellTd, width: 110 }}>
                              <ProcurementSearchableSelect
                                value={line.unit_of_measure_id}
                                onChange={(v) => updateLine(line.key, { unit_of_measure_id: v })}
                                options={unitPoSelectOptions}
                                placeholder="Birim seçiniz"
                                searchPlaceholder="Birim kodu veya adı…"
                                disabled={poViewOnly || prLineLocked || satGateLocked}
                                allowEmpty
                                emptyLabel="—"
                                debounceMs={80}
                                searchHelp="Kod veya ad; malzeme seçildikten sonra kontrol edin."
                                presentation="modal"
                                modalTitle="Ölçü birimi"
                                modalSubtitle="Sipariş satırında kullanılacak ölçü birimini arayın."
                                triggerAppearance="picker"
                                aria-label="Sipariş satırı ölçü birimi"
                                className="w-full min-w-[4.75rem]"
                                compact
                              />
                            </td>
                            <td style={{ ...cellTd, width: 104 }}>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={line.ordered_quantity}
                                onChange={(e) =>
                                  updateLine(line.key, {
                                    ordered_quantity: sanitizeTrDecimalInput(e.target.value),
                                  })
                                }
                                onFocus={(e) => selectAllIfNumericZero(e, line.ordered_quantity)}
                                onKeyDown={(e) =>
                                  onLoneZeroDigitKeyDown(
                                    e,
                                    line.ordered_quantity,
                                    sanitizeTrDecimalInput,
                                    (next) => updateLine(line.key, { ordered_quantity: next }),
                                  )
                                }
                                onBlur={() =>
                                  updateLine(line.key, {
                                    ordered_quantity: formatDecimal(line.ordered_quantity, 4),
                                  })
                                }
                                aria-required={Boolean(line.material_id && line.unit_of_measure_id)}
                                aria-label={`Sipariş satırı ${index + 1} miktarı`}
                                disabled={poViewOnly || satGateLocked}
                                style={{
                                  ...prmCellInput,
                                  textAlign: 'right',
                                  fontVariantNumeric: 'tabular-nums',
                                  fontWeight: 600,
                                  opacity: poViewOnly || satGateLocked ? 0.6 : 1,
                                }}
                              />
                            </td>
                            <td style={{ ...cellTd, width: 140 }}>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={line.unit_price}
                                onChange={(e) =>
                                  updateLine(line.key, { unit_price: sanitizeTrDecimalInput(e.target.value) })
                                }
                                onFocus={(e) => selectAllIfNumericZero(e, line.unit_price)}
                                onKeyDown={(e) =>
                                  onLoneZeroDigitKeyDown(
                                    e,
                                    line.unit_price,
                                    sanitizeTrDecimalInput,
                                    (next) => updateLine(line.key, { unit_price: next }),
                                  )
                                }
                                onBlur={() =>
                                  updateLine(line.key, {
                                    unit_price: formatCurrencyLikeInputTr(line.unit_price),
                                  })
                                }
                                placeholder={line.material_id && line.unit_of_measure_id ? '0,00' : undefined}
                                aria-required={Boolean(line.material_id && line.unit_of_measure_id)}
                                aria-label={`Sipariş satırı ${index + 1} birim fiyat`}
                                disabled={poViewOnly || satGateLocked}
                                style={{
                                  ...prmCellInput,
                                  textAlign: 'right',
                                  fontVariantNumeric: 'tabular-nums',
                                  fontWeight: 600,
                                  opacity: poViewOnly || satGateLocked ? 0.6 : 1,
                                }}
                              />
                            </td>
                            <td
                              style={{
                                ...cellTd,
                                width: 140,
                                textAlign: 'right',
                                fontSize: 13,
                                fontWeight: 600,
                                color: lt != null && lt > 0 ? 'var(--pm-ink)' : 'var(--pm-ink-4)',
                                fontVariantNumeric: 'tabular-nums',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {lt != null
                                ? displayCurrency === 'TRY'
                                  ? `₺${formatMoneyDisplayTr(lt)}`
                                  : `${formatMoneyDisplayTr(lt)} ${displayCurrency}`
                                : '—'}
                            </td>
                            <td style={{ ...cellTd, width: 44, textAlign: 'center' }}>
                              {!poViewOnly ? (
                                <button
                                  type="button"
                                  title="Satırı sil"
                                  onClick={() => removeLine(line.key)}
                                  disabled={lines.length <= 1 || satGateLocked}
                                  aria-label="Sipariş satırını sil"
                                  style={{
                                    height: 32,
                                    width: 32,
                                    border: '1px solid var(--pm-border-soft)',
                                    background: '#fff',
                                    borderRadius: 7,
                                    cursor: lines.length <= 1 || satGateLocked ? 'not-allowed' : 'pointer',
                                    opacity: lines.length <= 1 || satGateLocked ? 0.4 : 1,
                                    display: 'inline-grid',
                                    placeItems: 'center',
                                  }}
                                >
                                  <Trash2 className="h-3 w-3" style={{ color: 'var(--pm-ink-3)' }} />
                                </button>
                              ) : null}
                            </td>
                          </tr>,
                        ];
                      })}
                      <tr style={{ background: 'rgba(232,244,255,0.5)', borderTop: '2px solid var(--pm-border)' }}>
                        <td
                          colSpan={6}
                          style={{
                            padding: '9px 10px',
                            textAlign: 'right',
                            fontSize: 10.5,
                            color: 'var(--pm-ink-3)',
                            textTransform: 'uppercase',
                            letterSpacing: '.06em',
                            fontWeight: 600,
                          }}
                        >
                          Tahmini Toplam
                        </td>
                        <td
                          style={{
                            padding: '9px 10px',
                            textAlign: 'right',
                            fontSize: 14,
                            fontWeight: 700,
                            color: 'var(--pm-primary-strong)',
                            fontVariantNumeric: 'tabular-nums',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {displayCurrency === 'TRY'
                            ? `₺${formatMoneyDisplayTr(estimatedTotal)}`
                            : `${formatMoneyDisplayTr(estimatedTotal)} ${displayCurrency}`}
                        </td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </PrmFormCard>
          </div>

          {/* SAĞ */}
          <div
            style={{
              position: 'sticky',
              top: 16,
              alignSelf: 'start',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {/* Sipariş Özeti */}
            <div
              className="prm-surface"
              style={{
                borderRadius: 'var(--pm-radius-lg)',
                padding: '16px 18px',
                background: 'linear-gradient(180deg, var(--pm-primary-soft), #fff)',
                border: '1px solid rgba(0,102,204,0.20)',
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  color: 'var(--pm-ink-3)',
                  textTransform: 'uppercase',
                  letterSpacing: '.08em',
                  fontWeight: 600,
                  marginBottom: 10,
                }}
              >
                Sipariş Özeti
              </div>
              <div
                style={{
                  fontSize: 11,
                  color: 'var(--pm-ink-3)',
                  textTransform: 'uppercase',
                  letterSpacing: '.08em',
                  fontWeight: 600,
                }}
              >
                Tahmini Tutar
              </div>
              <div
                style={{
                  fontSize: 24,
                  fontWeight: 700,
                  color: 'var(--pm-primary)',
                  letterSpacing: '-.4px',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {displayCurrency === 'TRY'
                  ? `₺${formatMoneyDisplayTr(estimatedTotal)}`
                  : `${formatMoneyDisplayTr(estimatedTotal)} ${displayCurrency}`}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--pm-ink-3)', marginTop: 3 }}>
                {lines.length} satır · {linesForSubmit.length} kalem · KDV hariç
              </div>
            </div>

            {/* Özet */}
            <PrmSidePanelCard title="Özet" icon={<ListChecks className="h-3.5 w-3.5" strokeWidth={2} />}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <PrmRowKV label="Şube" value={branchCode} />
                <PrmRowKV label="Depolar (satır)" value={summaryWarehouseCodes} />
                <PrmRowKV label="Tedarikçi" value={supplierCode} />
                <PrmRowKV label="Talep" value={selectedTalepDocLabel} mono />
                <PrmRowKV
                  label="Satır sayısı"
                  value={
                    lines.length >= 2
                      ? `${lines.length} satır${
                          linesForSubmit.length !== lines.length
                            ? ` (${linesForSubmit.length} gönderilir)`
                            : ''
                        }`
                      : String(linesForSubmit.length)
                  }
                  mono
                />
                <PrmRowKV label="İşlem durumu" value={documentNo.trim() ? 'Sistemde' : 'Yeni'} />
              </div>
            </PrmSidePanelCard>

            {/* Kontrol Listesi */}
            <PrmSidePanelCard
              title="Kontrol Listesi"
              icon={<ClipboardList className="h-3.5 w-3.5" strokeWidth={2} />}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {[
                  { ok: validationChecks.hasSatSelected, label: 'Onaylı SAT seçili' },
                  { ok: validationChecks.hasBranch, label: 'Şube seçili' },
                  { ok: !hasLocationError, label: 'Kalemler şube/depo ile uyumlu' },
                  { ok: validationChecks.lineWarehousesOk, label: 'Tüm satırlarda teslimat deposu' },
                  { ok: validationChecks.hasSupplier, label: 'Tedarikçi seçili' },
                  { ok: validationChecks.hasOrderDate, label: 'Belge tarihi geçerli' },
                  { ok: validationChecks.currencyOk, label: 'Para birimi geçerli' },
                  { ok: validationChecks.hasLines, label: 'En az bir kalem' },
                  { ok: validationChecks.qtyOk, label: 'Pozitif miktar' },
                  { ok: validationChecks.priceOk, label: 'Birim fiyat tanımlı' },
                ].map((row) => (
                  <PrmCheckItem key={row.label} ok={row.ok} label={row.label} />
                ))}
              </div>
            </PrmSidePanelCard>

            {/* Aksiyonlar — sağ özet paneliyle birlikte sticky kalır */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{renderActions('panel')}</div>
              {!poViewOnly ? (
                <div
                  style={{
                    padding: '10px 12px',
                    background: 'var(--pm-info-soft)',
                    color: '#1e40af',
                    borderRadius: 8,
                    fontSize: 11.5,
                    lineHeight: 1.5,
                    border: '1px solid rgba(59,130,246,.2)',
                    display: 'flex',
                    gap: 8,
                    alignItems: 'flex-start',
                  }}
                >
                  <Check
                    className="h-3.5 w-3.5"
                    strokeWidth={3}
                    style={{ marginTop: 1, flexShrink: 0, color: 'var(--pm-primary)' }}
                  />
                  <span>
                    Onaylı SAT seçimi sonrasında üst bilgi ve kalemler düzenlenebilir; kayıt sonrası belge
                    numarası özetin üstünde görünür.
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </form>
      )}

      <ProcurementErrorDialog open={Boolean(formError)} message={formError} onClose={() => setFormError('')} />
      <ProcurementMultiBelgePickModalShell
        open={satPickerOpen}
        onClose={() => setSatPickerOpen(false)}
        eyebrow="Çoklu seçim"
        title="SAT belgelerini seç"
        description="Uyumlu, aynı şubedeki onaylı SAT’lar tek siparişte birleştirilebilir. Teslimat deposu satır bazındadır."
        searchPlaceholder="SAT no, tarih veya not ara…"
        searchValue={satPickerQuery}
        onSearchChange={setSatPickerQuery}
        draftCount={satDraftIds.length}
        onClearDraft={() => setSatDraftIds([])}
        scopeHint={satPickerScopeHint}
        footerHint={
          satDraftIds.length > 0
            ? `${satDraftIds.length} SAT birleştirilir.`
            : 'Devam etmek için en az bir SAT seçin.'
        }
        applyLabel="Seçimi uygula"
        onApply={applySatPicker}
        applyDisabled={satDraftIds.length === 0}
      >
        {satPickerVisibleRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-[var(--pr-ink-3)]">
            Arama sonucu veya uygun talep bulunamadı.
          </div>
        ) : (
          <div className="grid gap-2">
            {satPickerVisibleRows.map((r) => {
              const selected = satDraftIds.includes(r.id);
              const doc = r.document_no?.trim() || `SAT-${shortSatLabel(r.id)}`;
              const lc = r.lines?.length ?? 0;
              const depoLbl = formatPrWarehouseCodesSummary(r, warehouses);
              return (
                <ProcurementMultiPickToggleRow
                  key={r.id}
                  selected={selected}
                  onToggle={() => toggleSatDraft(r.id)}
                  primaryLeft={<span className="pr-mono font-bold text-[var(--pr-ink)]">{doc}</span>}
                  badges={
                    <>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {lc} kalem
                      </span>
                    </>
                  }
                  tertiary={`${r.request_date ?? '—'} · ${depoLbl}`}
                />
              );
            })}
          </div>
        )}
      </ProcurementMultiBelgePickModalShell>
      <ProcurementConfirmDialog
        open={deletePoConfirmOpen}
        tone="danger"
        badge="Satın alma siparişi"
        title="Siparişi silin"
        message={
          savedPoHasDraftReceipt
            ? 'Bu satın alma siparişi kalıcı olarak silinecektir. Bu işlem geri alınamaz.\n\n' +
              'Uyarı: Bu siparişe bağlı taslak (post edilmemiş) mal kabul satırları var; sipariş silinince ' +
              'o satırların sipariş bağlantısı kopar ve serbest mal kabule dönüşür.'
            : 'Bu satın alma siparişi kalıcı olarak silinecektir. Bu işlem geri alınamaz.'
        }
        cancelLabel="Vazgeç"
        confirmLabel="Siparişi sil"
        confirmLoading={deletingPo}
        closeOnBackdrop={!deletingPo}
        onCancel={() => {
          if (deletingPo) return;
          setDeletePoConfirmOpen(false);
        }}
        onConfirm={() => void executeDeletePurchaseOrder()}
      />
      <ProcurementConfirmDialog
        open={talepMismatchDialogOpen}
        onCancel={() => setTalepMismatchDialogOpen(false)}
        onConfirm={() => {
          skipTalepMismatchGuardRef.current = true;
          setTalepMismatchDialogOpen(false);
          formRef.current?.requestSubmit();
        }}
        tone="warning"
        badge="Talep ile uyumsuzluk"
        title="Miktar veya birim fiyat SAT’tan farklı"
        cancelLabel="Vazgeç"
        confirmLabel="Siparişi kaydet"
        message={
          'Bir veya daha fazla satırda miktar ya da birim fiyat bağlı SAT değerlerinden sapıyor.\n\n' +
          'SAT ile tam uyumlu olmayan bir sipariş kaydı oluşturulacaktır.\n\n' +
          'Devam etmek istiyor musunuz?'
        }
      />
      <ProcurementConfirmDialog
        open={createConfirmOpen}
        tone="positive"
        badge="Satın alma siparişi"
        title="Satın alma siparişi oluştur"
        message={'Seçili talep(ler)den satın alma siparişi (SAS) oluşturulacak. Devam edilsin mi?'}
        cancelLabel="Vazgeç"
        confirmLabel="Siparişi oluştur"
        confirmLoading={submitting}
        closeOnBackdrop={!submitting}
        onCancel={() => {
          if (submitting) return;
          setCreateConfirmOpen(false);
        }}
        onConfirm={() => {
          setCreateConfirmOpen(false);
          formRef.current?.requestSubmit();
        }}
      />
      <ProcurementDocumentSuccessDialog
        open={!!orderDocSuccess}
        onClose={onOrderCreatedDialogClose}
        title="Belge oluşturuldu"
        badge="Satın alma siparişi"
        message="Satın alma siparişi kaydınız oluşturuldu. Belge numarası sağdaki özetle uyumludur; listelerden bu numara ile arayabilirsiniz."
        documentNo={orderDocSuccess?.documentNo ?? '—'}
        documentNoLabel="Sipariş belge no (SAS)"
      />
    </div>
  );
}
