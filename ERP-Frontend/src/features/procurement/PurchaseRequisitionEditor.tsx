'use client';

import { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FilePenLine,
  ListChecks,
  Loader2,
  Plus,
  Send,
  ShoppingBag,
  Trash2,
  UserRound,
  Warehouse,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  BtnProcurement,
  PROCUREMENT_SIPARIS_YENI_HREF,
  PROCUREMENT_TALEP_LISTE_HREF,
  PROCUREMENT_TALEP_YENI_HREF,
  procurementSiparisYeniHrefWithFreshQuery,
  purchaseRequisitionStatusLabel,
} from '@/features/procurement/procurementUi';
import { ProcurementDocumentSuccessDialog } from '@/features/procurement/ProcurementDocumentSuccessDialog';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { ProcurementBelgeFiscalBlock } from '@/features/procurement/ProcurementBelgeFiscalBlock';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import {
  buildPayload,
  collectDirectComponents,
  emptyLine,
  formatCurrencyLikeInputTr,
  formatDecimal,
  inputClass,
  isProcurementMaterialSelectable,
  materialMatchesProcurementBranchOnly,
  materialMatchesProcurementLocation,
  lineTotal,
  linesFromServerHeader,
  onLoneZeroDigitKeyDown,
  parseNum,
  type BundleComponentPricing,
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
} from '@/features/procurement/services/procurementApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import { listBomsByMaterial, getBomTree } from '@/features/bom/services/bomApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { cn } from '@/utils/cn';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { getPartners } from '@/features/partners/services/partnerApi';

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
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [bundleLoadingByLine, setBundleLoadingByLine] = useState<Record<string, boolean>>({});
  const [bundleComponentsByLine, setBundleComponentsByLine] = useState<Record<string, BundleComponentPricing[]>>(
    {},
  );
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
  /** Belgenin efektif tarihi (eskiden "Talep tarihi"); kullanıcı düzenleyebilir. */
  const [requestDate, setRequestDate] = useState(todayIsoDate);
  /**
   * Kayıt tarihi (= API `created_at` veya yeni belge için bugün).
   * Sadece görüntülenir; her zaman readonly. ISO `YYYY-MM-DD` ya da boş string.
   */
  const [recordCreatedAt, setRecordCreatedAt] = useState<string>(todayIsoDate);
  const [notes, setNotes] = useState('');
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  /** Cari kartında 'personel' rolü olan iş ortağı (API: partner_id). */
  const [personnelPartnerId, setPersonnelPartnerId] = useState('');
  const [requisitionId, setRequisitionId] = useState<string | null>(urlId);
  /** API durumu: draft | submitted | approved | … — yeni formda null. */
  const [documentStatus, setDocumentStatus] = useState<string | null>(null);
  /** API’den gelen SAT-… belge no; taslak oluşturulana kadar boş. */
  const [documentNo, setDocumentNo] = useState<string | null>(null);
  const [hasLinkedPurchaseOrder, setHasLinkedPurchaseOrder] = useState(false);

  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const unitCodeById = useMemo(() => new Map(units.map((u) => [u.id, u.code])), [units]);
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
    if (!warehouseId) return;
    /* Referanslar gelmeden depo temizlenmesin; aksi halde ?id= ile açılan talepte depo boş kalıyordu. */
    if (loading) return;
    if (!warehousesForBranch.some((w) => w.id === warehouseId)) setWarehouseId('');
  }, [warehousesForBranch, warehouseId, loading]);

  const branchSelectOptions = useMemo(() => {
    const base = branches.map((b) => ({
      value: b.id,
      title: `${b.code} — ${b.name}`,
      subtitle: b.is_default ? 'Varsayılan şube' : undefined,
    }));
    const bid = branchId.trim();
    if (bid && !base.some((o) => o.value === bid)) {
      const short = bid.replace(/-/g, '').slice(0, 8).toUpperCase();
      base.push({
        value: bid,
        title: `Şube (${short})`,
        subtitle: 'Tanım listesinde yok veya pasif; talep kaydındaki değer korunur.',
      });
    }
    return base;
  }, [branches, branchId]);

  const warehouseSelectOptions = useMemo(() => {
    const base = warehousesForBranch.map((w) => ({
      value: w.id,
      title: `${w.code} — ${w.name}`,
      subtitle: w.is_default ? 'Varsayılan depo' : undefined,
    }));
    const wid = warehouseId.trim();
    if (!wid) return base;
    if (base.some((o) => o.value === wid)) return base;
    const w = warehouses.find((x) => x.id === wid);
    const short = wid.replace(/-/g, '').slice(0, 8).toUpperCase();
    base.push({
      value: wid,
      title: w ? `${w.code} — ${w.name}` : `Depo (${short})`,
      subtitle: w ? 'Seçili şube filtresi dışında; talep kaydındaki değer korunur.' : 'Tanım listesinde bulunamadı.',
    });
    return base;
  }, [warehousesForBranch, warehouseId, warehouses]);

  const personnelSelectOptions = useMemo(
    () =>
      personnelOptions.map((p) => ({
        value: p.id,
        title: p.code,
        subtitle: p.search_name ?? p.legal_name ?? undefined,
      })),
    [personnelOptions],
  );

  const branchMaterialFilterActive = Boolean(branchId.trim());
  const locationMaterialFilterActive = Boolean(branchId.trim() && warehouseId.trim());

  const materialModalSubtitle = useMemo(() => {
    const base =
      'Satın alma talep satırına eklenecek malzemeyi numara, ad veya tür ile arayın.';
    if (!branchMaterialFilterActive) {
      return `${base} Şube seçildiğinde liste önce şubeye göre daralır; depo seçilince karttaki varsayılan depo kuralı da uygulanır.`;
    }
    if (!locationMaterialFilterActive) {
      return `${base} Liste şu an seçili şubedeki tanıma göre süzülüyor. Talep deposunu seçtiğinizde varsayılan depo uyumu da devreye girer.`;
    }
    return `${base} Şube (veya «tüm şubeler») ve talep deposu: karttaki varsayılan depo seçiliyse bu depo ile tutmayan kalemler çıkar; varsayılan depo boşsa yalnızca şube uyumu yeterlidir.`;
  }, [branchMaterialFilterActive, locationMaterialFilterActive]);

  const materialSelectOptions = useMemo(() => {
    const selectable = materials.filter(isProcurementMaterialSelectable);
    const scoped =
      branchId.trim() && warehouseId.trim()
        ? selectable.filter((m) => materialMatchesProcurementLocation(m, branchId, warehouseId))
        : branchId.trim()
          ? selectable.filter((m) => materialMatchesProcurementBranchOnly(m, branchId))
          : selectable;
    const base = scoped.map((m) => ({
      value: m.id,
      prefix: m.material_number,
      title: m.name,
      subtitle: materialTypeLabel(m.material_type ?? ''),
    }));
    const seen = new Set(base.map((o) => o.value));
    for (const line of lines) {
      const mid = line.material_id?.trim();
      if (!mid || seen.has(mid)) continue;
      const m = materials.find((x) => x.id === mid);
      if (m && isProcurementMaterialSelectable(m)) {
        seen.add(mid);
        base.push({
          value: m.id,
          prefix: m.material_number,
          title: m.name,
          subtitle: materialTypeLabel(m.material_type ?? ''),
        });
        continue;
      }
      seen.add(mid);
      const short = mid.replace(/-/g, '').slice(0, 8).toUpperCase();
      base.push({
        value: mid,
        prefix: '—',
        title: `Malzeme (${short})`,
        subtitle: 'Katalogda yok; talep satırındaki kayıt',
      });
    }
    return base;
  }, [materials, lines, branchId, warehouseId]);

  const unitSelectOptions = useMemo(() => {
    const base = units.map((u) => ({
      value: u.id,
      title: u.code,
      subtitle: u.name,
    }));
    const seen = new Set(base.map((o) => o.value));
    for (const line of lines) {
      const uid = line.unit_of_measure_id?.trim();
      if (!uid || seen.has(uid)) continue;
      seen.add(uid);
      const short = uid.replace(/-/g, '').slice(0, 8).toUpperCase();
      base.push({
        value: uid,
        title: short,
        subtitle: 'Birim listesinde yok; talep satırındaki kayıt',
      });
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
      setRecordCreatedAt(todayIsoDate());
      setNotes('');
      setBranchId('');
      setWarehouseId('');
      setPersonnelPartnerId('');
      setLines([emptyLine()]);
      setExpanded({});
      setBundleComponentsByLine({});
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
        setRecordCreatedAt(
          typeof h.created_at === 'string' && h.created_at.length >= 10
            ? h.created_at.slice(0, 10)
            : todayIsoDate(),
        );
        setNotes(h.notes ?? '');
        setBranchId(h.branch_id ?? '');
        setWarehouseId(h.warehouse_id ?? '');
        setPersonnelPartnerId(h.partner_id ?? '');
        setLines(linesFromServerHeader(h));
        setExpanded({});
        setBundleComponentsByLine({});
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

  const loadBundleComponents = useCallback(
    async (lineKey: string, materialId: string) => {
      const selected = materialById.get(materialId);
      if (!selected || !selected.bundle_type) {
        setBundleComponentsByLine((prev) => {
          const n = { ...prev };
          delete n[lineKey];
          return n;
        });
        return;
      }
      setBundleLoadingByLine((prev) => ({ ...prev, [lineKey]: true }));
      try {
        const boms = await listBomsByMaterial(materialId);
        const active = boms.find((b) => b.is_active) ?? boms[0];
        if (!active) {
          setBundleComponentsByLine((prev) => ({ ...prev, [lineKey]: [] }));
          return;
        }
        const tree = await getBomTree(active.id);
        const direct = collectDirectComponents(tree);
        const rows: BundleComponentPricing[] = direct.map((item) => {
          const componentMaterial = materialById.get(item.material_id);
          const masterPrice = parseNum(componentMaterial?.sales_price ?? '') ?? 0;
          return {
            material_id: item.material_id,
            material_number: item.material_number,
            material_name: item.material_name,
            quantity: item.quantity,
            unit_code: unitCodeById.get(item.unit_of_measure_id) ?? '—',
            master_sales_price: masterPrice,
            revised_sales_price: masterPrice.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 4 }),
          };
        });
        setBundleComponentsByLine((prev) => ({ ...prev, [lineKey]: rows }));
      } catch {
        setBundleComponentsByLine((prev) => ({ ...prev, [lineKey]: [] }));
      } finally {
        setBundleLoadingByLine((prev) => ({ ...prev, [lineKey]: false }));
      }
    },
    [materialById, unitCodeById],
  );

  const updateLine = (key: string, patch: Partial<RequestLine>) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.key !== key) return line;
        const next = { ...line, ...patch };
        if (patch.material_id != null && patch.material_id !== line.material_id) {
          const mat = materialById.get(patch.material_id);
          if (mat) {
            next.unit_of_measure_id = mat.sales_unit_of_measure_id?.trim() || mat.base_unit_of_measure_id;
            next.unit_price = formatDecimal(mat.sales_price, 4);
            next.price_source = 'master';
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
    setBundleComponentsByLine((prev) => {
      const n = { ...prev };
      delete n[key];
      return n;
    });
    setExpanded((prev) => {
      const n = { ...prev };
      delete n[key];
      return n;
    });
  };

  const toggleExpand = (line: RequestLine) => {
    const next = !expanded[line.key];
    setExpanded((p) => ({ ...p, [line.key]: next }));
    if (next && line.material_id) void loadBundleComponents(line.key, line.material_id);
  };

  const reviseBundleComponentPrice = (lineKey: string, materialId: string, value: string) => {
    const normalized = sanitizeDecimalInput(value);
    setBundleComponentsByLine((prev) => {
      const rows = prev[lineKey] ?? [];
      return {
        ...prev,
        [lineKey]: rows.map((row) => (row.material_id === materialId ? { ...row, revised_sales_price: normalized } : row)),
      };
    });
  };

  const commitBundleRevisionToParent = (lineKey: string) => {
    const rows = bundleComponentsByLine[lineKey] ?? [];
    if (!rows.length) return;
    const revised = rows.reduce((sum, row) => {
      const p = parseNum(row.revised_sales_price);
      return sum + row.quantity * (p ?? row.master_sales_price);
    }, 0);
    setLines((prev) =>
      prev.map((line) =>
        line.key === lineKey
          ? {
              ...line,
              unit_price: revised.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 4 }),
              price_source: 'revised',
            }
          : line,
      ),
    );
  };

  const grandTotal = useMemo(
    () => lines.reduce((sum, line) => sum + lineTotal(line.quantity, line.unit_price), 0),
    [lines],
  );

  const validLineCount = useMemo(
    () =>
      lines.filter((l) => {
        if (!l.material_id || !l.unit_of_measure_id) return false;
        if ((parseNum(l.quantity) ?? 0) <= 0) return false;
        const up = parseNum(l.unit_price);
        return up != null && Number.isFinite(up) && up >= 0;
      }).length,
    [lines],
  );

  const requestDateOk = useMemo(
    () => Boolean(requestDate?.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(requestDate.trim()),
    [requestDate],
  );

  const stepActive = useMemo(() => {
    if (!requestDateOk || !branchId.trim() || !warehouseId.trim()) return 1;
    if (validLineCount === 0) return 2;
    return 3;
  }, [requestDateOk, branchId, warehouseId, validLineCount]);

  const headerContext = useMemo(
    () => ({ branchId, warehouseId, partnerId: personnelPartnerId }),
    [branchId, warehouseId, personnelPartnerId],
  );

  const doSave = useCallback(async () => {
    setReqNotice(null);
    if (!requestDate?.trim()) {
      setReqNotice({ ok: false, text: 'Talep tarihi girilmelidir.' });
      return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestDate.trim())) {
      setReqNotice({ ok: false, text: 'Talep tarihi geçerli bir tarih olmalıdır (yıl-ay-gün).' });
      return null;
    }
    if (!branchId.trim()) {
      setReqNotice({ ok: false, text: 'Şube seçilmelidir.' });
      return null;
    }
    if (!warehouseId.trim()) {
      setReqNotice({ ok: false, text: 'Talep deposu seçilmelidir.' });
      return null;
    }
    const payload = buildPayload(lines, requestDate, notes, headerContext);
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
  }, [lines, notes, requisitionId, requestDate, headerContext, branchId, warehouseId]);

  /** Yalnızca onay sürecindeki kayıtta içerik güncellemesi. */
  const saveSubmittedChanges = useCallback(async () => {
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
        title: st === 'submitted' ? 'Güncellendi' : 'Talep kaydedildi',
        message:
          st === 'submitted'
            ? 'Değişiklikler kaydedildi. Kayıt eski akışta onay bekliyor olarak işaretli; belge numarası aşağıdadır.'
            : 'Talep taslak olarak güncellendi.',
        onCloseNavigate: 'none',
      });
    } catch (e) {
      setReqNotice({ ok: false, text: getAxiosErrorMessage(e as AxiosError) });
    } finally {
      setDraftSaving(false);
    }
  }, [doSave, router, urlId]);

  const sendForApproval = useCallback(async () => {
    setReqNotice(null);
    if (!requestDate?.trim()) {
      setReqNotice({ ok: false, text: 'Talep tarihi girilmelidir.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestDate.trim())) {
      setReqNotice({ ok: false, text: 'Talep tarihi geçerli bir tarih olmalıdır (yıl-ay-gün).' });
      return;
    }
    if (!branchId.trim()) {
      setReqNotice({ ok: false, text: 'Şube seçilmelidir.' });
      return;
    }
    if (!warehouseId.trim()) {
      setReqNotice({ ok: false, text: 'Talep deposu seçilmelidir.' });
      return;
    }
    const payload = buildPayload(lines, requestDate, notes, headerContext);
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
    }
  }, [lines, notes, requisitionId, requestDate, headerContext, branchId, warehouseId]);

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

  const whName = warehouseId ? warehouses.find((w) => w.id === warehouseId)?.name : null;
  const branchLabel = branchId
    ? (() => {
        const b = branchById.get(branchId);
        return b ? `${b.code} — ${b.name}` : branchId;
      })()
    : null;

  const isReadOnly =
    Boolean(requisitionId) && documentStatus !== 'draft' && documentStatus !== 'submitted';

  return (
    <div className="pr-page max-w-full">
      <div className="pr-page-hd pr-entry-header">
        <div className="min-w-0 flex-1">
          <div className="pr-page-eyebrow">Satın alma</div>
          <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
            {!requisitionId
              ? 'Yeni satın alma talebi'
              : documentStatus === 'submitted'
                ? 'Satın alma talebi — onay bekliyor'
                : documentStatus === 'approved'
                  ? 'Satın alma talebi — siparişe hazır'
                  : 'Satın alma talebi'}
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
            {documentStatus === 'submitted'
              ? 'Eski akışta “onay bekliyor” olarak kalan talepte değişiklik yapabilirsiniz; kaydettiğinizde güncel bilgiler saklanır. Siparişe hazırlamak için aşağıdaki düğmeyi kullanın.'
              : isReadOnly
                ? 'Bu kayıt siparişe hazır durumdadır; alanlar salt okunur. Bağlı sipariş yoksa talebi silebilirsiniz. Yeni ihtiyaç için yeni talep oluşturun.'
                : !requisitionId
                  ? 'Şube ve talep deposu zorunludur. Kalemleri girdikten sonra talebi siparişe hazır duruma getirebilirsiniz. Listeden açtığınız kayıtlar bu ekranda düzenlenir.'
                  : 'Üst bilgileri ve kalemleri güncelleyebilir, talebi siparişe hazır duruma getirebilirsiniz.'}
          </p>
        </div>
        <div className="rounded-lg border border-[var(--pr-line)] bg-[var(--pr-paper)] px-3 py-1.5 text-xs font-semibold tracking-wide text-[var(--pr-ink-2)]">
          Satın alma talebi
        </div>
      </div>

      <div className="pr-stepper" aria-hidden>
        {(
          [
            { n: 1, label: 'Üst bilgiler', desc: 'Şube, depo, talep eden, talep tarihi' },
            { n: 2, label: 'Talep kalemleri', desc: 'Malzeme, ölçü birimi ve fiyat' },
            { n: 3, label: 'Kayıt', desc: 'Kaydetme ve siparişe hazırlama' },
          ] as const
        ).map((s) => (
          <div
            key={s.n}
            className={cn(
              'pr-step-item',
              stepActive === s.n && 'pr-step-item-active',
              stepActive > s.n && 'pr-step-item-done',
            )}
          >
            <div className="pr-step-num">{stepActive > s.n ? '✓' : s.n}</div>
            <div>
              <div className="pr-step-label">{s.label}</div>
              <div className="pr-step-desc">{s.desc}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="pr-form-layout pr-talep-form-layout">
        <div>
          {loading ? (
            <div className="flex items-center gap-2 py-12 text-sm text-[var(--pr-ink-3)]">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
              Tanım verileri yüklenmektedir…
            </div>
          ) : null}
          {!loading ? (
            <>
              <div className="pr-card">
                <div className="pr-card-hd">
                  <div className="pr-card-title">
                    <span className="pr-card-num">1</span>
                    Talep üst bilgileri
                  </div>
                  <span className="pr-card-hint">Şube ve depo zorunludur; tarih ve açıklama</span>
                </div>
                <div className="pr-card-body space-y-4">
                  <div className="pr-talep-ust-bilgi-row">
                    <div className="pr-talep-field min-w-0 max-w-full">
                      <label className="pr-field-label flex items-center gap-1">
                        <Building2 className="h-3.5 w-3.5 text-[var(--pr-blue)]" />
                        Şube
                      </label>
                      <ProcurementSearchableSelect
                        value={branchId}
                        onChange={setBranchId}
                        options={branchSelectOptions}
                        placeholder="Şube seçiniz (zorunlu)"
                        searchPlaceholder="Şube kodu veya adı…"
                        disabled={isReadOnly}
                        searchHelp="Kod veya ad yazın; liste kaydırılarak gezilir."
                        presentation="modal"
                        modalTitle="Şube seçimi"
                        modalSubtitle="Talebin muhasebe ve depo bağlamını belirleyen şubeyi arayın."
                        aria-label="Şube seçimi"
                      />
                      <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                        Talebin bağlı olduğu şube.
                      </p>
                    </div>
                    <div className="min-w-0 max-w-full sm:max-w-none">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="pr-talep-field">
                          <label className="pr-field-label">Belge tarihi</label>
                          <input
                            type="date"
                            className={cn(inputClass, 'pr-inp pr-inp-elevate w-full min-w-0 min-h-9')}
                            value={requestDate}
                            onChange={(e) => setRequestDate(e.target.value)}
                            disabled={isReadOnly}
                          />
                          <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                            Belgenin efektif tarihi (eskiden &laquo;Talep tarihi&raquo;).
                          </p>
                        </div>
                        <div className="pr-talep-field">
                          <label className="pr-field-label">Kayıt tarihi</label>
                          <input
                            type="date"
                            className={cn(inputClass, 'pr-inp pr-inp-elevate w-full min-w-0 min-h-9')}
                            value={recordCreatedAt}
                            readOnly
                            disabled
                            aria-readonly
                          />
                          <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                            Kaydın oluşturulduğu tarih (otomatik, değiştirilemez).
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="pr-grid-2 pr-grid-gap">
                    <div className="pr-talep-field">
                      <label className="pr-field-label flex items-center gap-1">
                        <Warehouse className="h-3.5 w-3.5 text-[var(--pr-blue)]" />
                        Talep deposu
                      </label>
                      <ProcurementSearchableSelect
                        value={warehouseId}
                        onChange={setWarehouseId}
                        options={warehouseSelectOptions}
                        placeholder={branchId ? 'Depo seçiniz (zorunlu)' : 'Önce şube seçiniz'}
                        searchPlaceholder="Depo kodu veya adı…"
                        searchHelp="Kod veya ad yazın; liste kaydırılarak gezilir."
                        disabled={isReadOnly || !branchId}
                        presentation="modal"
                        modalTitle="Talep deposu"
                        modalSubtitle="Seçili şubeye bağlı talep deposunu arayın ve seçin."
                        aria-label="Talep deposu"
                      />
                      {!isReadOnly && !branchId ? (
                        <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">Depo seçmek için önce şube seçiniz.</p>
                      ) : branchId ? (
                        <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                          Yalnızca seçilen şubeye bağlı depolar listelenir.
                        </p>
                      ) : (
                        <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">&nbsp;</p>
                      )}
                    </div>
                    <div className="pr-talep-field">
                      <label className="pr-field-label flex items-center gap-1">
                        <UserRound className="h-3.5 w-3.5 text-[var(--pr-blue)]" />
                        Talep personeli
                      </label>
                      <ProcurementSearchableSelect
                        value={personnelPartnerId}
                        onChange={setPersonnelPartnerId}
                        options={personnelSelectOptions}
                        placeholder="İsteğe bağlı seçim"
                        searchPlaceholder="Personel cari kodu veya adı…"
                        disabled={isReadOnly}
                        allowEmpty
                        emptyLabel="Personel atanmadı"
                        emptyDescription="İsteğe bağlıdır; yalnızca personel rolü tanımlı cariler listelenir."
                        debounceMs={80}
                        searchHelp="Kod veya unvan; büyük veride iki–üç harf yeterli olabilir."
                        presentation="modal"
                        modalTitle="Talep personeli"
                        modalSubtitle="Personel rolü tanımlı cari kartları içinde arama yapın."
                        aria-label="Talep personeli"
                      />
                      {personnelPartners.length === 0 && !personnelPartnerId ? (
                        <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-amber)]">
                          Personel seçilebilmesi için ilgili cari kartında &quot;personel&quot; rolünün tanımlı olması
                          gerekmektedir.
                        </p>
                      ) : (
                        <p className="pr-talep-field-help mt-1 text-[11px] text-[var(--pr-ink-3)]">
                          İsteğe bağlı talep eden personel.
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="pr-talep-field">
                    <label className="pr-field-label">Açıklama ve talimatlar (isteğe bağlı)</label>
                    <textarea
                      className={cn(inputClass, 'pr-tarea pr-tarea-elevate min-h-[5.5rem]')}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      maxLength={4000}
                      placeholder="Bölüm, proje veya yönetim notu (isteğe bağlı)"
                      disabled={isReadOnly}
                    />
                  </div>
                </div>
              </div>

              <div className="pr-card">
                <div className="pr-card-hd">
                  <div className="pr-card-title">
                    <span className="pr-card-num">2</span>
                    Talep kalemleri
                  </div>
                  <span className="pr-card-hint">
                    {lines.length} satır, {validLineCount} geçerli kalem
                    {locationMaterialFilterActive ? (
                      <span className="mt-1 block font-normal normal-case text-[var(--pr-ink-3)]">
                        Malzeme listesi şube uyumuna göre süzülür; kartta varsayılan depo seçiliyse talep deposuyla eşleşmeyenler gösterilmez.
                      </span>
                    ) : null}
                  </span>
                </div>
                <div className="pr-card-body border-t-0 p-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--pr-line)] bg-[var(--pr-paper)] px-4 py-2">
                    <p className="text-[11px] font-semibold text-[var(--pr-ink-3)]">Kalem satırları</p>
                    {!isReadOnly ? (
                      <button type="button" className="pr-btn pr-btn-outline pr-btn-sm" onClick={addLine}>
                        <Plus className="h-3.5 w-3.5" />
                        Satır ekle
                      </button>
                    ) : null}
                  </div>
              <div className="space-y-3 p-4">
                {lines.map((line, index) => {
                  const material = line.material_id ? materialById.get(line.material_id) : undefined;
                  const isBundle = Boolean(material?.bundle_type);
                  const componentRows = bundleComponentsByLine[line.key] ?? [];
                  const lineExpanded = Boolean(expanded[line.key]);
                  const lineLoading = Boolean(bundleLoadingByLine[line.key]);
                  return (
                    <div key={line.key} className="pr-line-card overflow-hidden">
                      <div className="grid gap-3 px-3 py-3 sm:grid-cols-12">
                        <div className="sm:col-span-1">
                          <button
                            type="button"
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200/90 bg-white/80 text-slate-500"
                            onClick={() => toggleExpand(line)}
                            aria-expanded={lineExpanded}
                          >
                            {lineExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                        </div>
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">Malzeme</label>
                          <ProcurementSearchableSelect
                            key={`sat-mat-${branchId}-${warehouseId}-${line.key}`}
                            value={line.material_id}
                            onChange={(v) => updateLine(line.key, { material_id: v })}
                            options={materialSelectOptions}
                            placeholder="Malzeme seçiniz"
                            searchPlaceholder="Malzeme no, ad veya tür…"
                            disabled={isReadOnly}
                            allowEmpty
                            emptyLabel="Malzeme seçilmedi"
                            debounceMs={120}
                            searchHelp="No, ad veya tür yazın. Üstteki sayı, süzülmüş kayıt sayısıdır."
                            presentation="modal"
                            modalTitle="Malzeme seçimi"
                            modalSubtitle={materialModalSubtitle}
                            aria-label={`Satır ${index + 1} malzeme`}
                            compact
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">Birim</label>
                          <ProcurementSearchableSelect
                            value={line.unit_of_measure_id}
                            onChange={(v) => updateLine(line.key, { unit_of_measure_id: v })}
                            options={unitSelectOptions}
                            placeholder="—"
                            searchPlaceholder="Birim kodu veya adı…"
                            searchHelp="Kod veya ad; liste kaydırmalıdır."
                            disabled={isReadOnly}
                            allowEmpty
                            emptyLabel="Birim seçilmedi"
                            presentation="modal"
                            modalTitle="Ölçü birimi"
                            modalSubtitle="Satırda kullanılacak ölçü birimini kod veya ad ile arayın."
                            aria-label={`Satır ${index + 1} ölçü birimi`}
                            compact
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">Miktar</label>
                          <input
                            className={inputClass}
                            value={line.quantity}
                            inputMode="decimal"
                            onChange={(e) => updateLine(line.key, { quantity: sanitizeDecimalInput(e.target.value) })}
                            onFocus={(e) => selectAllIfNumericZero(e, line.quantity)}
                            onKeyDown={(e) =>
                              onLoneZeroDigitKeyDown(
                                e,
                                line.quantity,
                                sanitizeDecimalInput,
                                (next) => updateLine(line.key, { quantity: next }),
                              )
                            }
                            onBlur={() =>
                              updateLine(line.key, { quantity: formatDecimal(lines.find((l) => l.key === line.key)?.quantity ?? '', 3) })
                            }
                            disabled={isReadOnly}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">Birim fiyat</label>
                          <input
                            className={inputClass}
                            value={line.unit_price}
                            inputMode="decimal"
                            onChange={(e) => updateLine(line.key, { unit_price: sanitizeTrDecimalInput(e.target.value) })}
                            onFocus={(e) => selectAllIfNumericZero(e, line.unit_price)}
                            onKeyDown={(e) =>
                              onLoneZeroDigitKeyDown(
                                e,
                                line.unit_price,
                                sanitizeTrDecimalInput,
                                (next) =>
                                  updateLine(line.key, {
                                    unit_price: next,
                                    price_source: 'revised',
                                  }),
                              )
                            }
                            onBlur={() =>
                              updateLine(line.key, {
                                unit_price: formatCurrencyLikeInputTr(lines.find((l) => l.key === line.key)?.unit_price ?? ''),
                                price_source: 'revised',
                              })
                            }
                            disabled={isReadOnly}
                          />
                        </div>
                        <div className="sm:col-span-1 flex items-end justify-end">
                          {!isReadOnly ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-rose-700"
                              onClick={() => removeLine(line.key)}
                              disabled={lines.length <= 1}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-indigo-100/60 bg-slate-50/50 px-3 py-2 text-[11px]">
                        <span className="rounded-full bg-white/90 px-2 py-0.5 font-medium text-slate-600 ring-1 ring-slate-200/80">
                          Satır {index + 1}
                        </span>
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5',
                            line.price_source === 'master' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800',
                          )}
                        >
                          {line.price_source === 'master'
                            ? 'Birim fiyat: malzeme kartı'
                            : 'Birim fiyat: güncellendi'}
                        </span>
                        {isBundle ? (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-800">
                            Paket malzeme ({material?.bundle_type})
                          </span>
                        ) : null}
                        <span className="ml-auto font-semibold tabular-nums text-indigo-800">
                          {lineTotal(line.quantity, line.unit_price).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} TRY
                        </span>
                      </div>
                      {lineExpanded && material ? (
                        <div className="space-y-3 border-t border-indigo-100/50 bg-indigo-50/20 px-3 py-3">
                          <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                            <p>
                              <span className="text-slate-500">Malzeme kodu:</span>{' '}
                              <span className="font-medium">{material.material_number}</span>
                            </p>
                            <p>
                              <span className="text-slate-500">Tanım:</span> <span className="font-medium">{material.name}</span>
                            </p>
                            <p>
                              <span className="text-slate-500">Malzeme sınıfı:</span>{' '}
                              <span className="font-medium">{materialTypeLabel(material.material_type)}</span>
                            </p>
                            <p>
                              <span className="text-slate-500">Malzeme kartı birim fiyatı:</span>{' '}
                              <span className="font-medium">{formatDecimal(material.sales_price, 4)}</span>
                            </p>
                          </div>
                          {isBundle ? (
                            <div className="rounded-xl border border-indigo-100/80 bg-white/90 p-3 shadow-sm">
                              <div className="mb-2 flex items-center justify-between gap-2">
                                <p className="text-sm font-semibold text-slate-900">Paket bileşenleri tutarı</p>
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => commitBundleRevisionToParent(line.key)}
                                  disabled={lineLoading || componentRows.length === 0 || isReadOnly}
                                >
                                  Birim fiyatı bileşenlere göre güncelle
                                </Button>
                              </div>
                              {lineLoading ? (
                                <div className="flex items-center gap-2 text-xs text-slate-500">
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                  Paket detayı yüklenmektedir…
                                </div>
                              ) : componentRows.length === 0 ? (
                                <p className="text-xs text-slate-500">
                                  Bu paket malzeme için tanımlı bileşen listesi bulunmamaktadır.
                                </p>
                              ) : (
                                <div className="overflow-x-auto">
                                  <table className="w-full min-w-[600px] text-xs">
                                    <thead>
                                      <tr className="border-b text-left text-slate-500">
                                        <th className="py-2 pr-2">Bileşen</th>
                                        <th className="py-2 pr-2 text-right">Miktar</th>
                                        <th className="py-2 pr-2 text-right">Kart fiyatı</th>
                                        <th className="py-2 pr-2 text-right">Revize</th>
                                        <th className="py-2 text-right">Etki</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {componentRows.map((c) => {
                                        const rev = parseNum(c.revised_sales_price) ?? c.master_sales_price;
                                        const effect = rev * c.quantity;
                                        return (
                                          <tr key={c.material_id} className="border-b border-slate-100">
                                            <td className="py-2 pr-2">
                                              {c.material_number} - {c.material_name}
                                            </td>
                                            <td className="py-2 pr-2 text-right">
                                              {c.quantity.toLocaleString('tr-TR')} {c.unit_code}
                                            </td>
                                            <td className="py-2 pr-2 text-right">{c.master_sales_price.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}</td>
                                            <td className="py-2 pr-2 text-right">
                                              <input
                                                className={cn(inputClass, 'h-8 w-28 text-right text-xs')}
                                                value={c.revised_sales_price}
                                                inputMode="decimal"
                                                onChange={(e) => reviseBundleComponentPrice(line.key, c.material_id, e.target.value)}
                                                onFocus={(e) => selectAllIfNumericZero(e, c.revised_sales_price)}
                                                onKeyDown={(e) =>
                                                  onLoneZeroDigitKeyDown(
                                                    e,
                                                    c.revised_sales_price,
                                                    sanitizeDecimalInput,
                                                    (next) =>
                                                      reviseBundleComponentPrice(line.key, c.material_id, next),
                                                  )
                                                }
                                                onBlur={() =>
                                                  reviseBundleComponentPrice(
                                                    line.key,
                                                    c.material_id,
                                                    formatDecimal(
                                                      (bundleComponentsByLine[line.key] ?? []).find((r) => r.material_id === c.material_id)?.revised_sales_price ?? '',
                                                      4,
                                                    ),
                                                  )
                                                }
                                                disabled={isReadOnly}
                                              />
                                            </td>
                                            <td className="py-2 text-right font-semibold text-slate-800">{effect.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}</td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
                </div>
              </div>
            </>
            ) : null}
            </div>

            <aside className="pr-side-panel" aria-label="Satın alma talebi özeti">
              <ProcurementBelgeFiscalBlock
                belgeValue={documentNo ?? ''}
                isUnassigned={!requisitionId || !String(documentNo ?? '').trim()}
              />
              {loading ? null : (
                <>
              <div className="pr-mini-card">
                <div className="pr-mini-card-title">
                  <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
                  Talep özeti
                </div>
                <div className="pr-summary-total-val pr-mono">
                  ₺{grandTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="pr-summary-label">Tahmini tutar (KDV hariç; birim fiyatlar üzerinden)</div>
                <div className="mt-3 space-y-1.5 border-t border-[var(--pr-line)] pt-3 text-[12px]">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Şube</span>
                    <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                      {branchLabel ?? '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Depo</span>
                    <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                      {whName ?? '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Geçerli kalem sayısı</span>
                    <span className="font-semibold">{validLineCount}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">İşlem durumu</span>
                    <span className="font-semibold text-[var(--pr-ink-3)]">
                      {requisitionId
                        ? purchaseRequisitionStatusLabel(documentStatus || 'draft')
                        : 'Yeni'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pr-mini-card">
                <div className="pr-mini-card-title">
                  <ClipboardList className="h-3.5 w-3.5" strokeWidth={2} />
                  Tamamlanma kontrolleri
                </div>
                {(
                  [
                    { ok: requestDateOk, label: 'Talep tarihi geçerli formatta' },
                    { ok: Boolean(branchId.trim()), label: 'Şube seçildi (zorunlu)' },
                    { ok: Boolean(warehouseId.trim()), label: 'Talep deposu seçildi (zorunlu)' },
                    { ok: notes.trim().length >= 5, label: 'Açıklama metni (önerilen, en az 5 karakter)' },
                    { ok: validLineCount > 0, label: 'En az bir geçerli talep kalemi (fiyat dahil)' },
                  ] as const
                ).map((row) => (
                  <div key={row.label} className="pr-check-item">
                    <div className={cn('pr-check-icon', row.ok ? 'pr-ci-ok' : 'pr-ci-no')}>
                      {row.ok ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : null}
                    </div>
                    <span>{row.label}</span>
                  </div>
                ))}
              </div>
                </>
              )}
            </aside>
          </div>

          <div className="pr-sticky-footer">
            <div>
              <div className="text-[12.5px] text-[var(--pr-ink-3)]">Tahmini tutar (KDV hariç)</div>
              <div className="pr-footer-total-amt pr-mono">
                ₺{grandTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--pr-ink-3)]">
                {validLineCount} geçerli kalem, {lines.length} satır —{' '}
                {documentStatus === 'submitted'
                  ? 'eski akış: onay bekliyor'
                  : documentStatus === 'draft'
                    ? 'taslak'
                    : documentStatus === 'approved'
                      ? 'siparişe hazır'
                      : requisitionId
                        ? 'salt okunur'
                        : 'yeni kayıt'}
              </p>
            </div>
            <div className="pr-footer-actions">
              <Link href={PROCUREMENT_TALEP_LISTE_HREF} className="pr-btn pr-btn-ghost pr-btn-sm">
                <ArrowLeft className="h-3.5 w-3.5" />
                Talep listesine dön
              </Link>
              {isReadOnly ? (
                <Link href={PROCUREMENT_TALEP_YENI_HREF} className="pr-btn pr-btn-outline pr-btn-sm">
                  Yeni satın alma talebi
                </Link>
              ) : null}
              {isReadOnly && documentStatus === 'approved' && requisitionId ? (
                <Link
                  href={`${PROCUREMENT_SIPARIS_YENI_HREF}?pr=${encodeURIComponent(requisitionId)}`}
                  prefetch={false}
                  className="pr-btn pr-btn-primary pr-btn-sm shadow-md shadow-[var(--pr-blue)]/20"
                  onClick={(e) => {
                    e.preventDefault();
                    router.push(procurementSiparisYeniHrefWithFreshQuery({ pr: requisitionId }));
                  }}
                >
                  <ShoppingBag className="h-3.5 w-3.5" strokeWidth={2} />
                  Satın alma siparişi
                </Link>
              ) : null}
              {requisitionId &&
              !hasLinkedPurchaseOrder &&
              (documentStatus === 'draft' ||
                documentStatus === 'submitted' ||
                documentStatus === 'approved') ? (
                <BtnProcurement
                  variant="danger"
                  className="!h-9 !px-3 !text-xs"
                  onClick={() => setDeleteConfirmOpen(true)}
                  disabled={deleting || loading}
                >
                  {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  Talebi sil
                </BtnProcurement>
              ) : null}
              {!isReadOnly && documentStatus === 'submitted' ? (
                <BtnProcurement
                  variant="secondary"
                  className="!h-9 !px-3 !text-xs"
                  onClick={() => void saveSubmittedChanges()}
                  disabled={draftSaving || loading}
                >
                  {draftSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FilePenLine className="h-3.5 w-3.5" />}
                  Değişiklikleri kaydet
                </BtnProcurement>
              ) : null}
              {!isReadOnly && documentStatus !== 'submitted' ? (
                <BtnProcurement
                  variant="primary"
                  className="!h-9 !gap-1 !px-4 !text-xs !shadow-md"
                  onClick={() => void sendForApproval()}
                  disabled={
                    submittingReq ||
                    loading ||
                    !branchId.trim() ||
                    !warehouseId.trim() ||
                    !requestDateOk ||
                    validLineCount === 0
                  }
                >
                  {submittingReq ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  Siparişe hazırla
                </BtnProcurement>
              ) : null}
            </div>
          </div>
      <ProcurementErrorDialog
        open={Boolean(error || (reqNotice && !reqNotice.ok))}
        message={error || (reqNotice && !reqNotice.ok ? reqNotice.text : '')}
        onClose={() => {
          setError('');
          if (reqNotice && !reqNotice.ok) setReqNotice(null);
        }}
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
 * Aksi halde client geçişinde eski form state’i kalıyor, talep alanları dolmuyordu.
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
