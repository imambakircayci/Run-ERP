'use client';

import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  Suspense,
  type CSSProperties,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ClipboardList,
  Clock,
  FilePenLine,
  FileText,
  ListChecks,
  Loader2,
  Plus,
  Send,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  PROCUREMENT_TALEP_LISTE_HREF,
  PROCUREMENT_TALEP_YENI_HREF,
  procurementSiparisYeniHrefWithFreshQuery,
  purchaseRequisitionStatusLabel,
} from '@/features/procurement/procurementUi';
import { ProcurementDocumentSuccessDialog } from '@/features/procurement/ProcurementDocumentSuccessDialog';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import {
  buildPayload,
  emptyLine,
  formatCurrencyLikeInputTr,
  formatDecimal,
  isProcurementMaterialSelectable,
  isServiceMaterial,
  materialMatchesProcurementBranchOnly,
  materialMatchesProcurementCurrency,
  materialMatchesProcurementLocation,
  procurementLineLocationError,
  PROCUREMENT_CURRENCIES,
  PROCUREMENT_CURRENCY_LABELS,
  lineTotal,
  linesFromServerHeader,
  onLoneZeroDigitKeyDown,
  parseNum,
  type RequestLine,
  sanitizeDecimalInput,
  sanitizeTrDecimalInput,
  selectAllIfNumericZero,
  todayIsoDate,
} from '@/features/procurement/purchaseRequisitionFormUtils';
import {
  createPurchaseRequisition,
  deletePurchaseRequisition,
  getPurchaseRequisition,
  submitPurchaseRequisition,
  updatePurchaseRequisition,
  type PurchaseRequisitionPriority,
} from '@/features/procurement/services/procurementApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { getPartners } from '@/features/partners/services/partnerApi';

/* ============================================================
   Mockup birebir port — yardımcı stiller ve bileşenler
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

const PRIORITY_OPTIONS: {
  id: PurchaseRequisitionPriority;
  label: string;
  desc: string;
  color: string;
  Icon: typeof AlertTriangle;
}[] = [
  {
    id: 'yuksek',
    label: 'Yüksek',
    desc: '7 gün içinde tedarik edilmesi gereken acil ihtiyaç.',
    color: '#dc2626',
    Icon: AlertTriangle,
  },
  {
    id: 'normal',
    label: 'Normal',
    desc: 'Standart tedarik süresi (14-21 gün) yeterli.',
    color: '#0066cc',
    Icon: Check,
  },
  {
    id: 'dusuk',
    label: 'Düşük',
    desc: 'Esneklik var; uygun fiyatlı alım önceliği.',
    color: '#64748b',
    Icon: Clock,
  },
];

function PrmField({
  label,
  hint,
  required,
  gridColumn,
  children,
}: {
  label: string;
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

function EditorInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlId = searchParams.get('id');

  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadDoc, setLoadDoc] = useState(!!urlId);
  const [error, setError] = useState('');
  const [lines, setLines] = useState<RequestLine[]>([emptyLine()]);
  const [reqNotice, setReqNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [docSuccess, setDocSuccess] = useState<{
    documentNo: string;
    title: string;
    message: string;
    onCloseNavigate: 'list' | 'none';
  } | null>(null);
  const [draftSaving, setDraftSaving] = useState(false);
  const [submittingReq, setSubmittingReq] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  /** Talep tarihi; kullanıcı düzenleyebilir. */
  const [requestDate, setRequestDate] = useState(todayIsoDate);
  const [priority, setPriority] = useState<PurchaseRequisitionPriority>('normal');
  const [currencyCode, setCurrencyCode] = useState('TRY');
  const [notes, setNotes] = useState('');
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  /** Cari kartında 'personel' rolü olan iş ortağı (API: partner_id). */
  const [personnelPartnerId, setPersonnelPartnerId] = useState('');
  const [requisitionId, setRequisitionId] = useState<string | null>(urlId);
  /** API durumu: draft | submitted | approved | … — yeni formda null. */
  const [documentStatus, setDocumentStatus] = useState<string | null>(null);
  /** API’den gelen SAT-… belge no; taslak oluşturulana kadar boş. */
  const [documentNo, setDocumentNo] = useState<string | null>(null);
  const [hasLinkedPurchaseOrder, setHasLinkedPurchaseOrder] = useState(false);

  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const personnelPartners = useMemo(
    () => partners.filter((p) => Boolean(p.roles?.is_personnel)),
    [partners],
  );

  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const warehousesForBranch = useMemo(() => {
    if (!branchId) return warehouses;
    return warehouses.filter((w) => w.branch_id === branchId);
  }, [warehouses, branchId]);

  const personnelOptions = useMemo(() => {
    const base = [...personnelPartners].sort((a, b) =>
      a.code.localeCompare(b.code, 'tr', { sensitivity: 'base' }),
    );
    const ids = new Set(base.map((p) => p.id));
    if (personnelPartnerId && !ids.has(personnelPartnerId)) {
      const orphan = partners.find((p) => p.id === personnelPartnerId);
      if (orphan) base.push(orphan);
    }
    return base;
  }, [personnelPartners, partners, personnelPartnerId]);

  useEffect(() => {
    if (loading) return;
    setLines((prev) =>
      prev.map((line) => {
        const w = line.warehouse_id?.trim();
        if (!w) return line;
        if (warehousesForBranch.some((x) => x.id === w)) return line;
        return { ...line, warehouse_id: '' };
      }),
    );
  }, [branchId, warehousesForBranch, loading]);

  const branchSelectOptions = useMemo(() => {
    const base = branches.map((b) => ({
      value: b.id,
      title: `${b.code} — ${b.name}`,
    }));
    const bid = branchId.trim();
    if (bid && !base.some((o) => o.value === bid)) {
      const short = bid.replace(/-/g, '').slice(0, 8).toUpperCase();
      base.push({ value: bid, title: `Şube (${short})` });
    }
    return base;
  }, [branches, branchId]);

  const personnelSelectOptions = useMemo(
    () =>
      personnelOptions.map((p) => ({
        value: p.id,
        title: p.search_name ? `${p.code} · ${p.search_name}` : p.code,
      })),
    [personnelOptions],
  );

  const materialSelectOptionsByLineKey = useMemo(() => {
    const selectable = materials
      .filter(isProcurementMaterialSelectable)
      .filter((m) => materialMatchesProcurementCurrency(m, currencyCode));
    const buildScoped = (lineWh: string) => {
      const wh = lineWh.trim();
      const scoped =
        branchId.trim() && wh
          ? selectable.filter((m) => materialMatchesProcurementLocation(m, branchId, wh))
          : branchId.trim()
            ? selectable.filter((m) => materialMatchesProcurementBranchOnly(m, branchId))
            : selectable;
      return scoped.map((m) => ({
        value: m.id,
        title: `${m.material_number} · ${m.name}`,
      }));
    };

    const byKey = new Map<string, { value: string; title: string }[]>();
    for (const line of lines) {
      const opts = [...buildScoped(line.warehouse_id ?? '')];
      const seen = new Set(opts.map((o) => o.value));
      const mid = line.material_id?.trim();
      if (mid && !seen.has(mid)) {
        const m = materials.find((x) => x.id === mid);
        if (m && isProcurementMaterialSelectable(m)) {
          opts.push({ value: m.id, title: `${m.material_number} · ${m.name}` });
        } else {
          const short = mid.replace(/-/g, '').slice(0, 8).toUpperCase();
          opts.push({ value: mid, title: `Malzeme (${short})` });
        }
      }
      byKey.set(line.key, opts);
    }
    return byKey;
  }, [materials, lines, branchId, currencyCode]);

  const lineWarehouseOptsByKey = useMemo(() => {
    const m = new Map<string, { value: string; title: string }[]>();
    for (const line of lines) {
      /* Malzeme kartında varsayılan depo tanımlıysa yalnız o depo; aksi halde şubenin tüm depoları. */
      const mat = line.material_id ? materialById.get(line.material_id) : undefined;
      const defWh = mat?.default_warehouse_id?.trim() || '';
      let scoped = warehousesForBranch;
      if (defWh) {
        const only = warehousesForBranch.filter((w) => w.id === defWh);
        if (only.length) scoped = only;
      }
      const base = scoped.map((w) => ({
        value: w.id,
        title: `${w.code} — ${w.name}`,
      }));
      const wid = line.warehouse_id?.trim() ?? '';
      if (!wid || base.some((o) => o.value === wid)) {
        m.set(line.key, base);
        continue;
      }
      const w = warehouses.find((x) => x.id === wid);
      const short = wid.replace(/-/g, '').slice(0, 8).toUpperCase();
      m.set(line.key, [...base, { value: wid, title: w ? `${w.code} — ${w.name}` : `Depo (${short})` }]);
    }
    return m;
  }, [lines, warehousesForBranch, warehouses, materialById]);

  const unitSelectOptions = useMemo(() => {
    const base = units.map((u) => ({ value: u.id, title: u.code }));
    const seen = new Set(base.map((o) => o.value));
    for (const line of lines) {
      const uid = line.unit_of_measure_id?.trim();
      if (!uid || seen.has(uid)) continue;
      seen.add(uid);
      const short = uid.replace(/-/g, '').slice(0, 8).toUpperCase();
      base.push({ value: uid, title: short });
    }
    return base;
  }, [units, lines]);

  const loadRefs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [materialRows, unitRows, whRows, partnerRows, branchRows] = await Promise.all([
        listMaterials({ limit: 10000 }),
        listUnitsOfMeasure(),
        listWarehouses(true),
        getPartners(),
        listBranches().catch(() => [] as AccountingBranch[]),
      ]);
      setMaterials(materialRows);
      setUnits(unitRows);
      setWarehouses(whRows);
      setPartners(partnerRows);
      setBranches(branchRows.filter((b) => b.is_active));
    } catch {
      setError('Temel tanımlar yüklenemedi. Sayfayı yenileyin veya daha sonra tekrar deneyin.');
      setMaterials([]);
      setUnits([]);
      setWarehouses([]);
      setPartners([]);
      setBranches([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (!urlId) {
      setRequisitionId(null);
      setDocumentStatus(null);
      setError('');
      setRequestDate(todayIsoDate());
      setPriority('normal');
      setCurrencyCode('TRY');
      setNotes('');
      setBranchId('');
      setPersonnelPartnerId('');
      setLines([emptyLine()]);
      setLoadDoc(false);
      setDocumentNo(null);
      setHasLinkedPurchaseOrder(false);
      return;
    }
    setRequisitionId(urlId);
    setLoadDoc(true);
    (async () => {
      setReqNotice(null);
      try {
        const h = await getPurchaseRequisition(urlId);
        const st = (h.status || '').toLowerCase();
        setDocumentStatus(st || null);
        setDocumentNo((h.document_no && h.document_no.trim()) || null);
        setRequestDate(h.request_date);
        setPriority(h.priority ?? 'normal');
        setCurrencyCode((h.currency_code ?? 'TRY').toUpperCase());
        setNotes(h.notes ?? '');
        setBranchId(h.branch_id ?? '');
        setPersonnelPartnerId(h.partner_id ?? '');
        setLines(linesFromServerHeader(h));
        setHasLinkedPurchaseOrder(Boolean(h.has_linked_purchase_order));
        setError('');
      } catch {
        setError('Kayıt bulunamadı.');
        setDocumentStatus(null);
        setDocumentNo(null);
        setHasLinkedPurchaseOrder(false);
      } finally {
        setLoadDoc(false);
      }
    })();
  }, [urlId]);

  const updateLine = (key: string, patch: Partial<RequestLine>) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.key !== key) return line;
        const next = { ...line, ...patch };
        if (patch.material_id != null && patch.material_id !== line.material_id) {
          const mat = materialById.get(patch.material_id);
          if (mat) {
            const pu = mat.purchase_unit_of_measure_id?.trim();
            next.unit_of_measure_id = pu || mat.base_unit_of_measure_id;
            const n = parseNum(mat.purchase_price);
            next.unit_price =
              n != null && Number.isFinite(n) && n >= 0
                ? formatCurrencyLikeInputTr(String(n))
                : formatCurrencyLikeInputTr('0');
            next.price_source = 'master';
            /* Malzeme kartında varsayılan depo tanımlıysa giriş deposunu otomatik ata;
               tanımlı değilse, mevcut seçim malzemeyle çelişiyorsa temizle. */
            const defWh = mat.default_warehouse_id?.trim();
            if (defWh) {
              next.warehouse_id = defWh;
            }
          } else {
            next.unit_of_measure_id = '';
            next.unit_price = '';
            next.price_source = 'master';
          }
        }
        return next;
      }),
    );
  };

  const addLine = () => setLines((prev) => [...prev, emptyLine()]);

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  };

  const grandTotal = useMemo(
    () => lines.reduce((sum, line) => sum + lineTotal(line.quantity, line.unit_price), 0),
    [lines],
  );

  /** Seçili para biriminin sembolü; bilinmeyenler için kodun kendisi. */
  const currencySymbol = (
    { TRY: '₺', USD: '$', EUR: '€', GBP: '£' } as Record<string, string>
  )[currencyCode] ?? currencyCode;

  const validLineCount = useMemo(
    () =>
      lines.filter((l) => {
        if (!l.material_id || !l.unit_of_measure_id) return false;
        const service = isServiceMaterial(materialById.get(l.material_id));
        if (!service && !l.warehouse_id?.trim()) return false;
        if ((parseNum(l.quantity) ?? 0) <= 0) return false;
        const up = parseNum(l.unit_price);
        return up != null && Number.isFinite(up) && up >= 0;
      }).length,
    [lines, materialById],
  );

  /** Satır bazlı malzeme–şube/depo uyumsuzlukları — anlık hata için. */
  const lineLocationErrorByKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const line of lines) {
      const err = procurementLineLocationError(
        line.material_id,
        line.material_id ? materialById.get(line.material_id) : undefined,
        branchId,
        line.warehouse_id,
        currencyCode,
      );
      if (err) m.set(line.key, err);
    }
    return m;
  }, [lines, materialById, branchId, currencyCode]);

  const hasLocationError = lineLocationErrorByKey.size > 0;

  const requestDateOk = useMemo(
    () => Boolean(requestDate?.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(requestDate.trim()),
    [requestDate],
  );

  const headerContext = useMemo(
    () => ({ branchId, partnerId: personnelPartnerId, priority, currencyCode }),
    [branchId, personnelPartnerId, priority, currencyCode],
  );

  const doSave = useCallback(async () => {
    setReqNotice(null);
    if (!requestDate?.trim()) {
      setReqNotice({ ok: false, text: 'Talep tarihi girilmelidir.' });
      return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestDate.trim())) {
      setReqNotice({ ok: false, text: 'Talep tarihi geçerli bir tarih olmalıdır (Yıl-Ay-Gün).' });
      return null;
    }
    if (!branchId.trim()) {
      setReqNotice({ ok: false, text: 'Şube seçilmelidir.' });
      return null;
    }
    if (hasLocationError) {
      setReqNotice({
        ok: false,
        text: 'Bazı satırlarda malzeme, seçili şube/depo ile uyumlu değil. Kırmızı işaretli satırları düzeltin.',
      });
      return null;
    }
    const payload = buildPayload(lines, requestDate, notes, headerContext, materialById);
    if (!payload) {
      setReqNotice({
        ok: false,
        text:
          'En az bir satırda malzeme, ölçü birimi, birim fiyat (sıfır veya üzeri) ve sıfırdan büyük miktar girilmelidir.',
      });
      return null;
    }
    if (requisitionId) {
      return updatePurchaseRequisition(requisitionId, payload);
    }
    return createPurchaseRequisition(payload);
  }, [lines, notes, requisitionId, requestDate, headerContext, branchId, hasLocationError, materialById]);

  /** Taslak / onay sürecindeki kayıtta içerik güncellemesi (onaya göndermeden). */
  const saveDraft = useCallback(async () => {
    setDraftSaving(true);
    try {
      const row = await doSave();
      if (!row) return;
      setRequisitionId(row.id);
      const doc = (row.document_no && String(row.document_no).trim()) || '—';
      setDocumentNo(doc);
      const st = (row.status || '').toLowerCase();
      if (st === 'submitted') setDocumentStatus('submitted');
      else setDocumentStatus('draft');
      if (!urlId || urlId !== row.id) {
        router.replace(`${PROCUREMENT_TALEP_YENI_HREF}?id=${row.id}`);
      }
      setDocSuccess({
        documentNo: doc,
        title: st === 'submitted' ? 'Güncellendi' : 'Talep taslağı kaydedildi',
        message:
          st === 'submitted'
            ? 'Değişiklikler kaydedildi. Kayıt onay bekliyor olarak işaretli; belge numarası aşağıdadır.'
            : 'Talep taslak olarak kaydedildi.',
        onCloseNavigate: 'none',
      });
    } catch (e) {
      setReqNotice({ ok: false, text: getAxiosErrorMessage(e as AxiosError) });
    } finally {
      setDraftSaving(false);
    }
  }, [doSave, router, urlId]);

  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);

  /** Önce doğrula, sonra onay diyaloğunu aç (kaydetmeden önce kullanıcı onayı). */
  const requestSubmitReq = useCallback(() => {
    setReqNotice(null);
    if (!requestDate?.trim()) {
      setReqNotice({ ok: false, text: 'Talep tarihi girilmelidir.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestDate.trim())) {
      setReqNotice({ ok: false, text: 'Talep tarihi geçerli bir tarih olmalıdır (Yıl-Ay-Gün).' });
      return;
    }
    if (!branchId.trim()) {
      setReqNotice({ ok: false, text: 'Şube seçilmelidir.' });
      return;
    }
    if (hasLocationError) {
      setReqNotice({
        ok: false,
        text: 'Bazı satırlarda malzeme, seçili şube/depo ile uyumlu değil. Kırmızı işaretli satırları düzeltin.',
      });
      return;
    }
    if (!buildPayload(lines, requestDate, notes, headerContext, materialById)) {
      setReqNotice({
        ok: false,
        text:
          'En az bir satırda malzeme, ölçü birimi, birim fiyat (sıfır veya üzeri) ve sıfırdan büyük miktar girilmelidir.',
      });
      return;
    }
    setSubmitConfirmOpen(true);
  }, [requestDate, branchId, hasLocationError, lines, notes, headerContext, materialById]);

  const sendForApproval = useCallback(async () => {
    setReqNotice(null);
    if (!requestDate?.trim()) {
      setReqNotice({ ok: false, text: 'Talep tarihi girilmelidir.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestDate.trim())) {
      setReqNotice({ ok: false, text: 'Talep tarihi geçerli bir tarih olmalıdır (Yıl-Ay-Gün).' });
      return;
    }
    if (!branchId.trim()) {
      setReqNotice({ ok: false, text: 'Şube seçilmelidir.' });
      return;
    }
    if (hasLocationError) {
      setReqNotice({
        ok: false,
        text: 'Bazı satırlarda malzeme, seçili şube/depo ile uyumlu değil. Kırmızı işaretli satırları düzeltin.',
      });
      return;
    }
    const payload = buildPayload(lines, requestDate, notes, headerContext, materialById);
    if (!payload) {
      setReqNotice({
        ok: false,
        text:
          'En az bir satırda malzeme, ölçü birimi, birim fiyat (sıfır veya üzeri) ve sıfırdan büyük miktar girilmelidir.',
      });
      return;
    }
    setSubmittingReq(true);
    const wasNewTalep = !requisitionId;
    try {
      let id = requisitionId;
      if (id) {
        await updatePurchaseRequisition(id, payload);
      } else {
        const c = await createPurchaseRequisition(payload);
        id = c.id;
        setRequisitionId(id);
      }
      const finalRow = await submitPurchaseRequisition(id!);
      const fd = (finalRow.document_no && String(finalRow.document_no).trim()) || null;
      setDocumentNo(fd);
      setDocumentStatus((finalRow.status || '').toLowerCase() || 'approved');
      setHasLinkedPurchaseOrder(Boolean(finalRow.has_linked_purchase_order));
      setDocSuccess({
        documentNo: fd || '—',
        title: wasNewTalep ? 'Belge oluşturuldu' : 'Talep siparişe hazır',
        message: wasNewTalep
          ? 'Satın alma talebiniz oluşturuldu ve siparişe hazır duruma getirildi. Belge numarası aşağıdadır; listeye dönmek için Tamam’a tıklayın.'
          : 'Talep güncellendi ve siparişe hazır duruma getirildi. Belge numarası aşağıdadır. Tamam ile listeye dönebilirsiniz.',
        onCloseNavigate: 'list',
      });
    } catch (e) {
      setReqNotice({ ok: false, text: getAxiosErrorMessage(e as AxiosError) });
    } finally {
      setSubmittingReq(false);
      setSubmitConfirmOpen(false);
    }
  }, [lines, notes, requisitionId, requestDate, headerContext, branchId, hasLocationError]);

  const executeDeleteRequisition = useCallback(async () => {
    if (!requisitionId) return;
    setDeleting(true);
    try {
      await deletePurchaseRequisition(requisitionId);
      setDeleteConfirmOpen(false);
      router.replace(PROCUREMENT_TALEP_LISTE_HREF);
    } catch (e) {
      setReqNotice({ ok: false, text: getAxiosErrorMessage(e as AxiosError) });
    } finally {
      setDeleting(false);
    }
  }, [requisitionId, router]);

  if (loadDoc) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center gap-2 text-sm text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
        Talep kaydı yüklenmektedir…
      </div>
    );
  }

  const branchLabel = branchId
    ? (() => {
        const b = branchById.get(branchId);
        return b ? `${b.code} — ${b.name}` : branchId;
      })()
    : null;

  const personnelLabel = personnelPartnerId
    ? personnelSelectOptions.find((o) => o.value === personnelPartnerId)?.title ?? personnelPartnerId
    : '—';

  const isReadOnly =
    Boolean(requisitionId) && documentStatus !== 'draft' && documentStatus !== 'submitted';

  const canDeleteRequisition =
    Boolean(requisitionId) &&
    !hasLinkedPurchaseOrder &&
    (documentStatus === 'draft' || documentStatus === 'submitted' || documentStatus === 'approved');

  const activePriority = PRIORITY_OPTIONS.find((o) => o.id === priority) ?? PRIORITY_OPTIONS[1];

  const primaryDisabled =
    submittingReq ||
    loading ||
    !branchId.trim() ||
    !requestDateOk ||
    validLineCount === 0 ||
    hasLocationError;

  const bannerTitle = !requisitionId
    ? 'Yeni satınalma talebi'
    : documentStatus === 'submitted'
      ? 'Satınalma talebi — onay bekliyor'
      : documentStatus === 'approved'
        ? 'Satınalma talebi — siparişe hazır'
        : 'Satınalma talebi';

  const bannerDesc = isReadOnly
    ? 'Bu talep kaydı salt okunur olarak görüntülenmektedir. Yeni bir ihtiyaç için yeni talep oluşturabilirsiniz.'
    : 'Departmanınızın ihtiyaç duyduğu malzeme veya hizmetleri bu form üzerinden talep olarak kaydedin. Zorunlu alanları ve talep kalemlerini eksiksiz doldurarak talebi oluşturabilirsiniz.';

  /* Aksiyon butonları — banner ve sağ panelde paylaşılır */
  const renderActions = (placement: 'banner' | 'panel') => {
    const onBanner = placement === 'banner';
    const nodes: ReactNode[] = [];
    if (isReadOnly) {
      nodes.push(
        <Link
          key="yeni"
          href={PROCUREMENT_TALEP_YENI_HREF}
          style={prmBtnStyle(onBanner ? 'bannerSecondary' : 'secondary', 'md')}
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          Yeni talep
        </Link>,
      );
      if (documentStatus === 'approved' && requisitionId) {
        nodes.push(
          <button
            key="siparis"
            type="button"
            style={prmBtnStyle(onBanner ? 'bannerPrimary' : 'primary', 'md')}
            onClick={() => router.push(procurementSiparisYeniHrefWithFreshQuery({ pr: requisitionId }))}
          >
            <ShoppingBag className="h-3.5 w-3.5" strokeWidth={2} />
            Satın alma siparişi
          </button>,
        );
      }
    } else if (documentStatus === 'submitted') {
      nodes.push(
        <button
          key="kaydet"
          type="button"
          style={{ ...prmBtnStyle(onBanner ? 'bannerSecondary' : 'secondary', 'md'), opacity: draftSaving || loading ? 0.55 : 1 }}
          onClick={() => void saveDraft()}
          disabled={draftSaving || loading}
        >
          {draftSaving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <FilePenLine className="h-3.5 w-3.5" />
          )}
          Değişiklikleri kaydet
        </button>,
        <button
          key="hazirla"
          type="button"
          style={{ ...prmBtnStyle(onBanner ? 'bannerPrimary' : 'primary', 'md'), opacity: primaryDisabled ? 0.55 : 1 }}
          onClick={() => requestSubmitReq()}
          disabled={primaryDisabled}
        >
          {submittingReq ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          Siparişe hazırla
        </button>,
      );
    } else {
      nodes.push(
        <button
          key="olustur"
          type="button"
          style={{ ...prmBtnStyle(onBanner ? 'bannerPrimary' : 'primary', 'md'), opacity: primaryDisabled ? 0.55 : 1 }}
          onClick={() => requestSubmitReq()}
          disabled={primaryDisabled}
        >
          {submittingReq ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          Talep oluştur
        </button>,
      );
    }
    return nodes;
  };

  return (
    <div
      className="prm-root"
      style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 12 }}
    >
      {/* Üst gezinme */}
      <div>
        <Link href={PROCUREMENT_TALEP_LISTE_HREF} style={prmBtnStyle('ghost', 'sm')}>
          <ArrowLeft className="h-3.5 w-3.5" />
          Taleplere dön
        </Link>
      </div>

      {/* Banner */}
      <div className="prm-banner" style={{ borderRadius: 'var(--pm-radius-xl)', padding: '22px 28px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 24, position: 'relative', zIndex: 1, flexWrap: 'wrap' }}>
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
              Satınalma · {requisitionId ? 'Talep' : 'Yeni Talep'}
            </div>
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: '-.3px', color: '#fff', lineHeight: 1.15 }}>
              {bannerTitle}
            </h1>
            <p style={{ marginTop: 8, marginBottom: 0, color: 'rgba(255,255,255,0.84)', fontSize: 13.5, maxWidth: 680, lineHeight: 1.55 }}>
              {bannerDesc}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>{renderActions('banner')}</div>
        </div>
      </div>

      {/* Öncelik kartları */}
      <div className="prm-prio-grid">
        {PRIORITY_OPTIONS.map((opt) => {
          const active = priority === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                if (!isReadOnly) setPriority(opt.id);
              }}
              disabled={isReadOnly}
              className="prm-surface"
              style={{
                textAlign: 'left',
                borderRadius: 'var(--pm-radius-lg)',
                padding: '14px 16px',
                cursor: isReadOnly ? 'not-allowed' : 'pointer',
                border: '1px solid',
                borderColor: active ? opt.color : 'var(--pm-border-soft)',
                background: active
                  ? `linear-gradient(180deg, ${opt.color}14, #fff)`
                  : undefined,
                boxShadow: active ? `0 0 0 3px ${opt.color}1a` : 'var(--pm-shadow-soft)',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                opacity: isReadOnly && !active ? 0.7 : 1,
              }}
            >
              <span
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  background: active ? opt.color : 'var(--pm-neutral-soft)',
                  color: active ? '#fff' : 'var(--pm-ink-3)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}
              >
                <opt.Icon className="h-[18px] w-[18px]" strokeWidth={2} />
              </span>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: 'var(--pm-ink)' }}>
                  Öncelik: {opt.label}
                </span>
                <span style={{ display: 'block', fontSize: 12, color: 'var(--pm-ink-3)', marginTop: 2, lineHeight: 1.4 }}>
                  {opt.desc}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '48px 0', fontSize: 13, color: 'var(--pm-ink-3)' }}>
          <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--pm-primary)' }} />
          Tanım verileri yüklenmektedir…
        </div>
      ) : (
        <div className="prm-layout">
          {/* SOL */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <PrmFormCard
              title="Talep Bilgileri"
              subtitle="Talebin şubesi, talep eden personel ve geçerlilik tarihi"
              icon={<FileText className="h-[15px] w-[15px]" strokeWidth={2} />}
            >
              <div className="prm-bilgi-grid">
                <PrmField label="Şube" required>
                  <ProcurementSearchableSelect
                    value={branchId}
                    onChange={setBranchId}
                    options={branchSelectOptions}
                    placeholder="Şube seçiniz"
                    searchPlaceholder="Şube kodu veya adı…"
                    searchHelp="Şube kodu veya adı."
                    disabled={isReadOnly}
                    presentation="modal"
                    modalTitle="Şube seçimi"
                    modalSubtitle="Talebin muhasebe şubesini arayın ve seçin."
                    aria-label="Şube"
                    className="w-full min-w-0"
                  />
                </PrmField>
                <PrmField label="Talep Eden" hint="Personel rolü tanımlı cari kartları arasından seçilir">
                  <ProcurementSearchableSelect
                    value={personnelPartnerId}
                    onChange={setPersonnelPartnerId}
                    options={personnelSelectOptions}
                    placeholder="İsteğe bağlı seçim"
                    searchPlaceholder="Personel kodu veya adı…"
                    searchHelp="Personel rolü tanımlı cari kartları."
                    disabled={isReadOnly}
                    presentation="modal"
                    modalTitle="Talep eden seçimi"
                    modalSubtitle="Personel rolü tanımlı cari kartlarını arayın ve seçin."
                    allowEmpty
                    emptyLabel="İsteğe bağlı seçim"
                    aria-label="Talep Eden"
                    className="w-full min-w-0"
                  />
                </PrmField>
                <PrmField label="Talep Tarihi" required hint="Talebin geçerlilik tarihi">
                  <input
                    type="date"
                    value={requestDate}
                    onChange={(e) => setRequestDate(e.target.value)}
                    disabled={isReadOnly}
                    style={{ ...prmInput, opacity: isReadOnly ? 0.6 : 1 }}
                  />
                </PrmField>
                <PrmField
                  label="Para Birimi"
                  required
                  hint="Belge para birimi — malzemeler yalnızca bu para biriminde listelenir"
                >
                  <ProcurementSearchableSelect
                    value={currencyCode}
                    onChange={setCurrencyCode}
                    options={PROCUREMENT_CURRENCIES.map((c) => ({
                      value: c,
                      title: `${c} · ${PROCUREMENT_CURRENCY_LABELS[c] ?? c}`,
                    }))}
                    placeholder="Para birimi seçiniz"
                    searchPlaceholder="Para birimi kodu veya adı…"
                    searchHelp="ISO para birimi kodu (TRY, USD, EUR, GBP)."
                    disabled={isReadOnly}
                    presentation="modal"
                    modalTitle="Para birimi seçimi"
                    modalSubtitle="Belge para birimini arayın ve seçin."
                    aria-label="Para Birimi"
                    className="w-full min-w-0"
                  />
                </PrmField>
              </div>
            </PrmFormCard>

            <PrmFormCard
              title="Talep Kalemleri"
              subtitle="Talep edilen malzeme ve hizmet kalemleri"
              icon={<ListChecks className="h-[15px] w-[15px]" strokeWidth={2} />}
              right={
                !isReadOnly ? (
                  <button type="button" style={prmBtnStyle('secondary', 'sm')} onClick={addLine}>
                    <Plus className="h-3.5 w-3.5" />
                    Satır Ekle
                  </button>
                ) : (
                  <span style={{ fontSize: 11.5, color: 'var(--pm-ink-3)' }}>{validLineCount} geçerli kalem</span>
                )
              }
            >
              <div style={{ border: '1px solid var(--pm-border-soft)', borderRadius: 10, overflow: 'hidden' }}>
                <div style={{ overflowX: 'auto' }}>
                  {/* tableLayout:'fixed' + colgroup ŞART: aksi halde tarayıcı sütunları
                      içeriğe göre genişletir ve uzun bir malzeme adı (ör. "0001 - SERİE 6
                      ALTTAN DONDURUCULU ANKASTRE BUZDOLABI…") depo/birim/miktar
                      sütunlarını ekrandan iterdi. Artık sütunlar sabit; ad hücreye
                      sığmazsa baştan yazılıp "…" ile kesilir, tamamı seçicide görünür. */}
                  <table
                    style={{
                      width: '100%',
                      tableLayout: 'fixed',
                      borderCollapse: 'separate',
                      borderSpacing: 0,
                      fontSize: 12.5,
                      minWidth: 860,
                    }}
                  >
                    <colgroup>
                      <col style={{ width: 40 }} />
                      <col />
                      <col style={{ width: 180 }} />
                      <col style={{ width: 120 }} />
                      <col style={{ width: 96 }} />
                      <col style={{ width: 140 }} />
                      <col style={{ width: 124 }} />
                      <col style={{ width: 48 }} />
                    </colgroup>
                    <thead>
                      <tr>
                        {['#', 'Malzeme / Hizmet', 'Giriş Deposu', 'Birim', 'Miktar', 'Tahmini Birim Fiyat', 'Tutar', ''].map(
                          (h, i) => (
                            <th
                              key={i}
                              style={{
                                textAlign: i >= 4 && i <= 6 ? 'right' : 'left',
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
                      {lines.map((line, idx) => {
                        const amt = lineTotal(line.quantity, line.unit_price);
                        const matOpts = materialSelectOptionsByLineKey.get(line.key) ?? [];
                        const whOpts = lineWarehouseOptsByKey.get(line.key) ?? [];
                        const locErr = lineLocationErrorByKey.get(line.key) ?? '';
                        return (
                          <tr key={line.key} style={{ background: idx % 2 === 1 ? 'rgba(248,251,255,0.4)' : '#fff' }}>
                            <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--pm-border-soft)' }}>
                              <span style={{ fontSize: 12, color: 'var(--pm-ink-3)', fontVariantNumeric: 'tabular-nums' }}>
                                {idx + 1}
                              </span>
                            </td>
                            <td
                              style={{
                                padding: '6px 8px',
                                borderBottom: '1px solid var(--pm-border-soft)',
                                // minWidth KALDIRILDI: tableLayout:'fixed' ile çelişiyordu.
                                // overflow:hidden → uzun malzeme adı hücreden taşıp
                                // diğer sütunları itemez (seçici zaten "…" ile keser).
                                overflow: 'hidden',
                                verticalAlign: 'top',
                              }}
                            >
                              <div
                                style={
                                  locErr
                                    ? { borderRadius: 9, boxShadow: '0 0 0 1.5px #dc2626' }
                                    : undefined
                                }
                              >
                                <ProcurementSearchableSelect
                                  key={`prm-mat-${branchId}-${line.warehouse_id}-${line.key}`}
                                  value={line.material_id}
                                  onChange={(v) => updateLine(line.key, { material_id: v })}
                                  options={matOpts}
                                  placeholder="Malzeme seçiniz"
                                  searchPlaceholder="Malzeme no, ad veya tür…"
                                  disabled={isReadOnly}
                                  allowEmpty
                                  emptyLabel="Malzeme seçilmedi"
                                  debounceMs={120}
                                  searchHelp="No, ad veya tür yazın; kısa metin tercih edin."
                                  presentation="modal"
                                  modalTitle="Talep satırı malzeme"
                                  modalSubtitle="Talep satırında kullanılacak malzeme veya hizmeti arayın."
                                  triggerAppearance="picker"
                                  aria-label={`Satır ${idx + 1} malzeme`}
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
                            <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--pm-border-soft)', minWidth: 170 }}>
                              {isServiceMaterial(materialById.get(line.material_id)) ? (
                                <span style={{ fontSize: 11, color: 'var(--pm-ink-3)', fontStyle: 'italic' }}>Hizmet — depo yok</span>
                              ) : (
                                <ProcurementSearchableSelect
                                  key={`prm-wh-${branchId}-${line.key}`}
                                  value={line.warehouse_id}
                                  onChange={(v) => updateLine(line.key, { warehouse_id: v })}
                                  options={whOpts}
                                  placeholder={branchId ? 'Depo seçiniz' : 'Önce şube seçin'}
                                  searchPlaceholder="Depo kodu veya adı…"
                                  searchHelp="Depo kodu veya adı."
                                  disabled={isReadOnly || !branchId}
                                  presentation="modal"
                                  modalTitle="Talep satırı giriş deposu"
                                  modalSubtitle="Seçili şubeye bağlı depolar listelenir."
                                  triggerAppearance="picker"
                                  aria-label={`Satır ${idx + 1} giriş deposu`}
                                  className="w-full min-w-0"
                                  compact
                                />
                              )}
                            </td>
                            <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--pm-border-soft)', width: 110 }}>
                              <ProcurementSearchableSelect
                                value={line.unit_of_measure_id}
                                onChange={(v) => updateLine(line.key, { unit_of_measure_id: v })}
                                options={unitSelectOptions}
                                placeholder="Birim seçiniz"
                                searchPlaceholder="Birim kodu veya adı…"
                                disabled={isReadOnly}
                                allowEmpty
                                emptyLabel="—"
                                debounceMs={80}
                                searchHelp="Kod veya ad; malzeme seçildikten sonra kontrol edin."
                                presentation="modal"
                                modalTitle="Ölçü birimi"
                                modalSubtitle="Talep satırında kullanılacak ölçü birimini arayın."
                                triggerAppearance="picker"
                                aria-label={`Satır ${idx + 1} birim`}
                                className="w-full min-w-[4.75rem]"
                                compact
                              />
                            </td>
                            <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--pm-border-soft)', width: 104 }}>
                              <input
                                value={line.quantity}
                                inputMode="decimal"
                                disabled={isReadOnly}
                                aria-label={`Satır ${idx + 1} miktar`}
                                placeholder="0"
                                onChange={(e) => updateLine(line.key, { quantity: sanitizeDecimalInput(e.target.value) })}
                                onFocus={(e) => selectAllIfNumericZero(e, line.quantity)}
                                onKeyDown={(e) =>
                                  onLoneZeroDigitKeyDown(e, line.quantity, sanitizeDecimalInput, (next) =>
                                    updateLine(line.key, { quantity: next }),
                                  )
                                }
                                onBlur={() =>
                                  updateLine(line.key, {
                                    quantity: formatDecimal(lines.find((l) => l.key === line.key)?.quantity ?? '', 3),
                                  })
                                }
                                style={{ ...prmCellInput, textAlign: 'right', opacity: isReadOnly ? 0.6 : 1 }}
                              />
                            </td>
                            <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--pm-border-soft)', width: 140 }}>
                              <input
                                value={line.unit_price}
                                inputMode="decimal"
                                disabled={isReadOnly}
                                aria-label={`Satır ${idx + 1} birim fiyat`}
                                placeholder="0,00"
                                onChange={(e) =>
                                  updateLine(line.key, {
                                    unit_price: sanitizeTrDecimalInput(e.target.value),
                                    price_source: 'revised',
                                  })
                                }
                                onFocus={(e) => selectAllIfNumericZero(e, line.unit_price)}
                                onKeyDown={(e) =>
                                  onLoneZeroDigitKeyDown(e, line.unit_price, sanitizeTrDecimalInput, (next) =>
                                    updateLine(line.key, { unit_price: next, price_source: 'revised' }),
                                  )
                                }
                                onBlur={() =>
                                  updateLine(line.key, {
                                    unit_price: formatCurrencyLikeInputTr(
                                      lines.find((l) => l.key === line.key)?.unit_price ?? '',
                                    ),
                                    price_source: 'revised',
                                  })
                                }
                                style={{ ...prmCellInput, textAlign: 'right', opacity: isReadOnly ? 0.6 : 1 }}
                              />
                            </td>
                            <td
                              style={{
                                padding: '6px 10px',
                                borderBottom: '1px solid var(--pm-border-soft)',
                                width: 130,
                                textAlign: 'right',
                                fontSize: 13,
                                fontWeight: 600,
                                color: amt > 0 ? 'var(--pm-ink)' : 'var(--pm-ink-4)',
                                fontVariantNumeric: 'tabular-nums',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {amt.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currencyCode}
                            </td>
                            <td
                              style={{ padding: '6px 8px', borderBottom: '1px solid var(--pm-border-soft)', width: 44, textAlign: 'center' }}
                            >
                              {!isReadOnly ? (
                                <button
                                  type="button"
                                  title="Satırı sil"
                                  onClick={() => removeLine(line.key)}
                                  disabled={lines.length <= 1}
                                  aria-label={`Satır ${idx + 1} sil`}
                                  style={{
                                    height: 32,
                                    width: 32,
                                    border: '1px solid var(--pm-border-soft)',
                                    background: '#fff',
                                    borderRadius: 7,
                                    cursor: lines.length <= 1 ? 'not-allowed' : 'pointer',
                                    opacity: lines.length <= 1 ? 0.4 : 1,
                                    display: 'inline-grid',
                                    placeItems: 'center',
                                  }}
                                >
                                  <Trash2 className="h-3 w-3" style={{ color: 'var(--pm-ink-3)' }} />
                                </button>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                      <tr style={{ background: 'rgba(232,244,255,0.5)', borderTop: '2px solid var(--pm-border)' }}>
                        <td colSpan={6} style={{ padding: '9px 10px', textAlign: 'right', fontSize: 10.5, color: 'var(--pm-ink-3)', textTransform: 'uppercase', letterSpacing: '.06em', fontWeight: 600 }}>
                          Tahmini Toplam
                        </td>
                        <td style={{ padding: '9px 10px', textAlign: 'right', fontSize: 14, fontWeight: 700, color: 'var(--pm-primary-strong)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                          {grandTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currencyCode}
                        </td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </PrmFormCard>

            <PrmFormCard
              title="Notlar / Ek Bilgi"
              subtitle="Satınalma ekibine yönelik ek açıklama ve talimatlar"
              icon={<FilePenLine className="h-[15px] w-[15px]" strokeWidth={2} />}
            >
              <PrmField label="Açıklama ve talimatlar">
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={4000}
                  rows={4}
                  disabled={isReadOnly}
                  placeholder="Kaliteye dair beklentiler, alternatif tedarikçi önerileri, teslimat koşulları…"
                  style={{
                    ...prmInput,
                    height: 'auto',
                    minHeight: 96,
                    padding: '10px 12px',
                    resize: 'vertical',
                    opacity: isReadOnly ? 0.6 : 1,
                  }}
                />
              </PrmField>
            </PrmFormCard>
          </div>

          {/* SAĞ */}
          <div style={{ position: 'sticky', top: 16, alignSelf: 'start', display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Talep Özeti */}
            <div
              className="prm-surface"
              style={{
                borderRadius: 'var(--pm-radius-lg)',
                padding: '16px 18px',
                background: `linear-gradient(180deg, ${activePriority.color}14, #fff)`,
                border: `1px solid ${activePriority.color}33`,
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
                Talep Özeti
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <span
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 9,
                    background: activePriority.color,
                    color: '#fff',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <activePriority.Icon className="h-[17px] w-[17px]" strokeWidth={2} />
                </span>
                <div>
                  <div style={{ fontSize: 10.5, color: 'var(--pm-ink-3)', textTransform: 'uppercase', letterSpacing: '.06em', fontWeight: 600 }}>
                    Öncelik
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--pm-ink)' }}>{activePriority.label}</div>
                </div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--pm-ink-3)', textTransform: 'uppercase', letterSpacing: '.08em', fontWeight: 600 }}>
                Tahmini Toplam
              </div>
              <div
                style={{
                  fontSize: 24,
                  fontWeight: 700,
                  color: activePriority.color,
                  letterSpacing: '-.4px',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {currencySymbol}{grandTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--pm-ink-3)', marginTop: 3 }}>
                {lines.length} satır · {validLineCount} geçerli kalem · KDV hariç
              </div>
            </div>

            {/* Özet */}
            <PrmSidePanelCard title="Özet" icon={<ListChecks className="h-3.5 w-3.5" strokeWidth={2} />}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <PrmRowKV label="Şube" value={branchLabel ?? '—'} />
                <PrmRowKV label="Talep eden" value={personnelLabel} />
                <PrmRowKV label="Talep tarihi" value={requestDate || '—'} mono />
                <PrmRowKV label="Geçerli kalem" value={validLineCount} mono />
                <PrmRowKV
                  label="İşlem durumu"
                  value={requisitionId ? purchaseRequisitionStatusLabel(documentStatus || 'draft') : 'Yeni'}
                />
              </div>
            </PrmSidePanelCard>

            {/* Kontrol Listesi */}
            <PrmSidePanelCard title="Kontrol Listesi" icon={<ClipboardList className="h-3.5 w-3.5" strokeWidth={2} />}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <PrmCheckItem ok={Boolean(branchId.trim())} label="Şube seçildi" />
                <PrmCheckItem ok={requestDateOk} label="Talep tarihi geçerli" />
                <PrmCheckItem ok={validLineCount > 0} label="En az bir geçerli kalem eklendi" />
                <PrmCheckItem ok={!hasLocationError} label="Kalemler şube/depo ile uyumlu" />
                <PrmCheckItem ok={grandTotal > 0} label="Tutar hesaplandı" />
              </div>
            </PrmSidePanelCard>

            {/* Aksiyonlar — sağ özet paneliyle birlikte sticky kalır */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{renderActions('panel')}</div>
              {canDeleteRequisition ? (
                <button
                  type="button"
                  style={{ ...prmBtnStyle('danger', 'md'), opacity: deleting || loading ? 0.55 : 1 }}
                  onClick={() => setDeleteConfirmOpen(true)}
                  disabled={deleting || loading}
                >
                  {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  Talebi sil
                </button>
              ) : null}
              {!isReadOnly ? (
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
                  <Check className="h-3.5 w-3.5" strokeWidth={3} style={{ marginTop: 1, flexShrink: 0, color: 'var(--pm-primary)' }} />
                  <span>
                    Talep oluşturulduğunda doğrudan siparişe hazır duruma geçer; ardından bu talepten satın
                    alma siparişi oluşturabilirsiniz.
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      <ProcurementErrorDialog
        open={Boolean(error || (reqNotice && !reqNotice.ok))}
        message={error || (reqNotice && !reqNotice.ok ? reqNotice.text : '')}
        onClose={() => {
          setError('');
          if (reqNotice && !reqNotice.ok) setReqNotice(null);
        }}
      />
      <ProcurementConfirmDialog
        open={submitConfirmOpen}
        tone="positive"
        badge="Satın alma talebi"
        title={requisitionId ? 'Talebi siparişe hazırla' : 'Satın alma talebi oluştur'}
        message={
          requisitionId
            ? 'Talep güncellenip onaylanarak siparişe hazır duruma getirilecek. Devam edilsin mi?'
            : 'Satın alma talebi oluşturulup onaylanacak ve siparişe hazır duruma getirilecek. Devam edilsin mi?'
        }
        cancelLabel="Vazgeç"
        confirmLabel={requisitionId ? 'Siparişe hazırla' : 'Talebi oluştur'}
        confirmLoading={submittingReq}
        closeOnBackdrop={!submittingReq}
        onCancel={() => {
          if (submittingReq) return;
          setSubmitConfirmOpen(false);
        }}
        onConfirm={() => void sendForApproval()}
      />
      <ProcurementConfirmDialog
        open={deleteConfirmOpen}
        tone="danger"
        badge="Satın alma talebi"
        title="Talebi silin"
        message="Bu satın alma talebi kalıcı olarak silinecektir. Bu işlem geri alınamaz."
        cancelLabel="Vazgeç"
        confirmLabel="Talebi sil"
        confirmLoading={deleting}
        closeOnBackdrop={!deleting}
        onCancel={() => {
          if (deleting) return;
          setDeleteConfirmOpen(false);
        }}
        onConfirm={() => void executeDeleteRequisition()}
      />
      <ProcurementDocumentSuccessDialog
        open={!!docSuccess}
        onClose={() => {
          if (!docSuccess) return;
          const go = docSuccess.onCloseNavigate;
          setDocSuccess(null);
          if (go === 'list') {
            router.replace(PROCUREMENT_TALEP_LISTE_HREF);
          }
        }}
        title={docSuccess?.title ?? ''}
        badge="Satın alma talebi"
        message={docSuccess?.message ?? ''}
        documentNo={docSuccess?.documentNo ?? '—'}
        documentNoLabel="Talep belge no (SAT)"
      />
    </div>
  );
}

/**
 * Aynı rota (/talep/yeni) üzerinde ?id= değişince state sıfırlanması için anahtar.
 */
function EditorKeyBridge() {
  const searchParams = useSearchParams();
  const idKey = searchParams.get('id')?.trim() || '__new__';
  return <EditorInner key={idKey} />;
}

export function PurchaseRequisitionEditor() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
          Sayfa yüklenmektedir…
        </div>
      }
    >
      <EditorKeyBridge />
    </Suspense>
  );
}
