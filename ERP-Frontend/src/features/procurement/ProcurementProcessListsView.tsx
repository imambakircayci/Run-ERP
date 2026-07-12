'use client';

import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type MouseEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Calendar,
  Download,
  PackageCheck,
  PanelTop,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  ClipboardList,
} from 'lucide-react';
import { getPartners, getSuppliers } from '@/features/partners/services/partnerApi';
import {
  getProcurementWorkspaceSummary,
  listPurchaseOrders,
  listPurchaseReceipts,
  listPurchaseRequisitions,
  type ProcurementWorkspaceSummary,
  type PurchaseOrderHeaderResponse,
  type PurchaseReceiptHeaderResponse,
  type PurchaseRequisitionHeaderResponse,
} from '@/features/procurement/services/procurementApi';
import type { PartnerResponse } from '@/types';
import {
  PROCUREMENT_FATURA_IADE_YENI_HREF,
  PROCUREMENT_FATURA_YENI_HREF,
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_YENI_HREF,
  procurementSiparisYeniHrefWithFreshQuery,
  PROCUREMENT_TALEP_YENI_HREF,
} from '@/features/procurement/procurementUi';
import PurchaseRequisitionListView from '@/features/procurement/PurchaseRequisitionListView';
import PurchaseOrderListView from '@/features/procurement/PurchaseOrderListView';
import MalKabulReceiptListView from '@/features/procurement/MalKabulReceiptListView';
import ProcurementFaturaBelgeListView from '@/features/procurement/ProcurementFaturaBelgeListView';
import ProcurementReturnInvoiceListView from '@/features/procurement/ProcurementReturnInvoiceListView';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import {
  procurementDefaultDateRange,
  procurementIsoDateInRange,
  procurementNormalizeDateRange,
} from '@/features/procurement/procurementListDateRange';
import {
  type ListelerMakDurum,
  type ListelerSas,
  type ListelerSira,
  buildListelerHref,
  isProcurementStandardMakReceiptKind,
  parseListelerMakDurum,
  parseListelerSas,
  parseListelerSira,
} from '@/features/procurement/procurementListelerQuery';
import { cn } from '@/utils/cn';

export type ProcurementListTur = 'sat' | 'siparis' | 'mak' | 'fatura' | 'iade';

const SEGMENTS: {
  id: ProcurementListTur;
  label: string;
  listTitle: string;
  listSub: string;
  Icon: typeof ClipboardList;
  newHref: string;
  newLabel: string;
}[] = [
    {
      id: 'sat',
      label: 'Talep',
      listTitle: 'Satın alma talepleri',
      listSub:
        'Taslak ve siparişe hazır talepler. Durum ve sıralama için üstteki filtre ve arama alanını kullanın.',
      Icon: ClipboardList,
      newHref: PROCUREMENT_TALEP_YENI_HREF,
      newLabel: 'Yeni satın alma talebi',
    },
    {
      id: 'siparis',
      label: 'Sipariş',
      listTitle: 'Satın alma siparişi listesi',
      listSub: 'Satın alma menüsündeki sipariş listesi ile aynı veriler ve sütunlar kullanılır.',
      Icon: ShoppingBag,
      newHref: PROCUREMENT_SIPARIS_YENI_HREF,
      newLabel: 'Yeni satın alma siparişi',
    },
    {
      id: 'mak',
      label: 'Mal kabul',
      listTitle: 'Mal kabul belgeleri',
      listSub:
        'Stok işlem görmüş, açık, fatura kaydı tamamlanmış veya bekleyen mal kabul belgelerini üstteki Durum alanından süzebilirsiniz.',
      Icon: PackageCheck,
      newHref: PROCUREMENT_MAK_YENI_HREF,
      newLabel: 'Yeni mal kabul belgesi',
    },
    {
      id: 'fatura',
      label: 'Fatura',
      listTitle: 'Tedarikçi alış faturası listesi',
      listSub: 'Mal kabul ile eşleşen tedarikçi faturası kayıtları.',
      Icon: ReceiptText,
      newHref: PROCUREMENT_FATURA_YENI_HREF,
      newLabel: 'Yeni tedarikçi alış faturası',
    },
    {
      id: 'iade',
      label: 'İade faturası',
      listTitle: 'Satın alma iade faturaları',
      listSub:
        'Tedarikçi alış faturalarına bağlı iade kayıtları (SAFI; yeni akışta ayrı MIA yok). Yeni iade için kaynak faturayı seçerek ilerleyebilirsiniz.',
      Icon: RotateCcw,
      newHref: PROCUREMENT_FATURA_IADE_YENI_HREF,
      newLabel: 'Yeni iade faturası',
    },
  ];

const SEARCH_DEBOUNCE_MS = 320;

function downloadListTextFile(filename: string, text: string, mime: string) {
  const blob = new Blob([`﻿${text}`], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function csvEscapeCell(value: string): string {
  if (/[",\n\r;]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function parseTur(raw: string | null): ProcurementListTur {
  const v = (raw || '').toLowerCase();
  if (v === 'siparis' || v === 'mak' || v === 'fatura' || v === 'sat' || v === 'iade') return v;
  return 'sat';
}

function parseDurum(raw: string | null): 'all' | 'converted' | 'approved' {
  const v = (raw || '').toLowerCase();
  if (v === 'converted' || v === 'approved') return v;
  if (v === 'submitted' || v === 'draft') return 'all';
  return 'all';
}

function personnelOptionSubtitle(s: PartnerResponse): string | undefined {
  const legal = s.legal_name?.trim();
  const search = s.search_name?.trim();
  if (search && legal && search !== legal) return search;
  return undefined;
}

function supplierOptionSubtitle(s: PartnerResponse): string | undefined {
  const legal = s.legal_name?.trim();
  const search = s.search_name?.trim();
  if (search && legal && search !== legal) return search;
  return undefined;
}

/* ============================================================
   KPI yardımcıları — her sekme kendi yüklü kayıtlarından hesaplar.
   Tutarlar başlık satırlarından (qty * unit_price) türetilir; tablo
   sütunlarıyla aynı veriden gelir, ek backend çağrısı yoktur.
============================================================ */
function fmtMoneyShort(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 1_000_000) return `₺${(amount / 1_000_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}M`;
  if (abs >= 1_000) return `₺${(amount / 1_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}B`;
  return `₺${amount.toLocaleString('tr-TR', { maximumFractionDigits: 0 })}`;
}

function reqHeaderTotal(r: PurchaseRequisitionHeaderResponse): number {
  return (r.lines ?? []).reduce((sum, ln) => {
    const q = Number(ln.quantity);
    const up = ln.unit_price != null && String(ln.unit_price).trim() !== '' ? Number(ln.unit_price) : 0;
    if (!Number.isFinite(q) || !Number.isFinite(up)) return sum;
    return sum + q * up;
  }, 0);
}

function orderHeaderTotal(o: PurchaseOrderHeaderResponse): number {
  return (o.lines ?? []).reduce((sum, ln) => {
    const q = Number(ln.ordered_quantity);
    const up = ln.unit_price != null && String(ln.unit_price).trim() !== '' ? Number(ln.unit_price) : 0;
    if (!Number.isFinite(q) || !Number.isFinite(up)) return sum;
    return sum + q * up;
  }, 0);
}

function receiptHeaderTotal(r: PurchaseReceiptHeaderResponse): number {
  return (r.lines ?? []).reduce((sum, ln) => {
    const q = Number(ln.quantity) || 0;
    const up = Number(ln.unit_price) || 0;
    const vatPct = Number(ln.vat_rate_percent) || 0;
    const extPct = Number(ln.additional_tax_rate_percent) || 0;
    const net = q * up;
    return sum + net + net * (vatPct / 100) + net * (extPct / 100);
  }, 0);
}

type KpiTone = 'warning' | 'info' | 'success' | 'accent' | 'danger' | 'neutral';
type KpiItem = { key: string; label: string; tone: KpiTone; value: string; sub: string };

const KPI_TONE_CLASS: Record<KpiTone, string> = {
  warning: 'pr-kpi-card--warning',
  info: 'pr-kpi-card--info',
  success: 'pr-kpi-card--success',
  accent: 'pr-kpi-card--accent',
  danger: 'pr-kpi-card--danger',
  neutral: 'pr-kpi-card--neutral',
};

type StatusChip = { id: string; label: string; count?: number };

export default function ProcurementProcessListsView({
  fixedTur,
}: {
  /** Ayrı liste ekranı: tür kilitlenir, üst tür sekme şeridi gizlenir. */
  fixedTur?: ProcurementListTur;
} = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  /**
   * `get()` cevaplarını bağımlı tut: aynı path, farklı query ile client geçişinde
   * `get('tur')` stringi güvenli şekilde yeniden hesaplanır.
   * `tabFlash` — bazı ortamlarda sorgu güncellenmesi gecikirse tıklanan sekmeyi
   * hemen yansıtmak için; URL eşitlenince sıfırlanır.
   */
  const turRaw = searchParams.get('tur');
  const durumRaw = searchParams.get('durum');
  const siraRaw = searchParams.get('sira');
  const sasRaw = searchParams.get('sas');
  const makdurumRaw = searchParams.get('makdurum');
  const turFromUrl = useMemo(() => parseTur(turRaw), [turRaw]);
  const durumFromUrl = useMemo(() => parseDurum(durumRaw), [durumRaw]);
  const siraFromUrl = useMemo(() => parseListelerSira(siraRaw), [siraRaw]);
  const sasFromUrl = useMemo(() => parseListelerSas(sasRaw), [sasRaw]);
  const makDurumFromUrl = useMemo(() => parseListelerMakDurum(makdurumRaw), [makdurumRaw]);
  /**
   * Seçici değeri: URL güncellenene kadar gecikebildiği için (App Router navigation),
   * yalnızca searchParams’a bağlı controlled select sıçrar veya sıkışmış gibi okunur.
   * Yerel durum ile anında tepki verirken geri/tarayıcı ve dış güncellemede URL’den eşitleriz.
   */
  const [durumUi, setDurumUi] = useState<'all' | 'converted' | 'approved'>(durumFromUrl);
  const [siraUi, setSiraUi] = useState<ListelerSira>(siraFromUrl);
  const [sasUi, setSasUi] = useState<ListelerSas>(sasFromUrl);
  const [makDurumUi, setMakDurumUi] = useState<ListelerMakDurum>(makDurumFromUrl);
  useEffect(() => setDurumUi(durumFromUrl), [durumFromUrl]);
  useEffect(() => setSiraUi(siraFromUrl), [siraFromUrl]);
  useEffect(() => setSasUi(sasFromUrl), [sasFromUrl]);
  useEffect(() => setMakDurumUi(makDurumFromUrl), [makDurumFromUrl]);

  /** Eski `durum=submitted` yer imleri artık kullanılmıyor; adresi normalize et. */
  useEffect(() => {
    if (fixedTur) return;
    if ((durumRaw || '').toLowerCase() !== 'submitted') return;
    void router.replace(
      buildListelerHref({
        tur: turFromUrl,
        satDurum: 'all',
        sira: siraFromUrl,
        sas: turFromUrl === 'siparis' ? sasFromUrl : 'all',
        makDurum: turFromUrl === 'mak' ? makDurumFromUrl : undefined,
      }),
      { scroll: false },
    );
  }, [fixedTur, durumRaw, turFromUrl, siraFromUrl, sasFromUrl, makDurumFromUrl, router]);

  const [tabFlash, setTabFlash] = useState<ProcurementListTur | null>(null);
  const tur = fixedTur ?? (tabFlash !== null && tabFlash !== turFromUrl ? tabFlash : turFromUrl);
  useEffect(() => {
    if (tabFlash === null) return;
    if (tabFlash === turFromUrl) setTabFlash(null);
  }, [tabFlash, turFromUrl]);

  /** Eski veya yer imi `/listeler` adreslerinde `tur` yoksa; varsayılanı Talep olarak URL’ye yansıt. */
  useEffect(() => {
    if (fixedTur) return;
    if (turRaw?.trim()) return;
    void router.replace(
      buildListelerHref({
        tur: 'sat',
        satDurum: durumFromUrl,
        sira: siraFromUrl,
        sas: 'all',
      }),
      { scroll: false },
    );
  }, [fixedTur, turRaw, durumFromUrl, siraFromUrl, router]);

  const defDr = useMemo(() => procurementDefaultDateRange(), []);
  const [dateFrom, setDateFrom] = useState(defDr.dateFrom);
  const [dateTo, setDateTo] = useState(defDr.dateTo);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [partnerFilter, setPartnerFilter] = useState('');
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [talepWs, setTalepWs] = useState<ProcurementWorkspaceSummary | null>(null);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const [exportingVisibleCsv, setExportingVisibleCsv] = useState(false);

  /** KPI veri kaynağı — aktif sekmenin yüklü liste kayıtları. */
  const [kpiReqRows, setKpiReqRows] = useState<PurchaseRequisitionHeaderResponse[]>([]);
  const [kpiOrderRows, setKpiOrderRows] = useState<PurchaseOrderHeaderResponse[]>([]);
  const [kpiReceiptRows, setKpiReceiptRows] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [kpiFaturaRows, setKpiFaturaRows] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [kpiIadeRows, setKpiIadeRows] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [kpiLoading, setKpiLoading] = useState(true);

  const goListeler = useCallback(
    (patch: {
      tur?: ProcurementListTur;
      satDurum?: 'all' | 'converted' | 'approved';
      sira?: ListelerSira;
      sas?: ListelerSas;
      makDurum?: ListelerMakDurum;
    }) => {
      // Ayrı liste ekranında URL tab navigasyonu yok; yerel filtre state'i listeyi sürer.
      if (fixedTur) return;
      const t = patch.tur ?? tur;
      const nextSatDurum: 'all' | 'converted' | 'approved' =
        patch.satDurum !== undefined ? patch.satDurum : durumUi;
      const nextSira: ListelerSira = patch.sira !== undefined ? patch.sira : siraUi;
      const nextSas: ListelerSas = patch.sas !== undefined ? patch.sas : t === 'siparis' ? sasUi : 'all';
      const nextMakDurum: ListelerMakDurum =
        patch.makDurum !== undefined ? patch.makDurum : makDurumUi;
      void router.replace(
        buildListelerHref({
          tur: t,
          satDurum: nextSatDurum,
          sira: nextSira,
          sas: nextSas,
          makDurum: t === 'mak' ? nextMakDurum : undefined,
        }),
        { scroll: false },
      );
    },
    [fixedTur, router, tur, durumUi, siraUi, sasUi, makDurumUi],
  );

  const listelerTabHref = useCallback(
    (id: ProcurementListTur) =>
      buildListelerHref({
        tur: id,
        satDurum: id === 'sat' ? durumUi : 'all',
        sira: siraUi,
        sas: id === 'siparis' ? sasUi : 'all',
        makDurum: id === 'mak' ? makDurumUi : undefined,
      }),
    [durumUi, siraUi, sasUi, makDurumUi],
  );

  const talepShellForListeler = useMemo(
    () => ({
      statusFilter: durumUi,
      sortKey: siraUi,
      onStatusFilterChange: (s: 'all' | 'converted' | 'approved') => {
        setDurumUi(s);
        goListeler({ satDurum: s });
      },
      onSortKeyChange: (k: ListelerSira) => {
        setSiraUi(k);
        goListeler({ sira: k });
      },
    }),
    [durumUi, siraUi, goListeler],
  );

  const poShellForListeler = useMemo(
    () => ({
      sas: sasUi,
      sira: siraUi,
      onSasChange: (s: ListelerSas) => {
        setSasUi(s);
        goListeler({ tur: 'siparis', sas: s });
      },
      onSiraChange: (k: ListelerSira) => {
        setSiraUi(k);
        goListeler({ tur: 'siparis', sira: k });
      },
    }),
    [sasUi, siraUi, goListeler],
  );

  const siraOnlyShell = useMemo(
    () => ({
      sira: siraUi,
      onSiraChange: (k: ListelerSira) => {
        setSiraUi(k);
        goListeler({ sira: k });
      },
    }),
    [siraUi, goListeler],
  );

  useEffect(() => {
    if (tur !== 'sat') {
      setTalepWs(null);
      return;
    }
    void getProcurementWorkspaceSummary()
      .then(setTalepWs)
      .catch(() => setTalepWs(null));
  }, [tur, refreshSeq]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    void Promise.all([
      getSuppliers().catch(() => [] as PartnerResponse[]),
      getPartners().catch(() => [] as PartnerResponse[]),
    ]).then(([s, p]) => {
      setSuppliers(s);
      setPartners(p);
    });
  }, []);

  useEffect(() => {
    setPartnerFilter('');
  }, [tur]);

  /**
   * KPI özet kaynağı — aktif sekmenin liste verisini, gömülü ALV ekranıyla
   * aynı uçtan/parametrelerle çeker; sayım ve tutarlar bu kayıtlardan
   * istemci tarafında hesaplanır. Yeni backend ucu yoktur.
   */
  useEffect(() => {
    let cancelled = false;
    setKpiLoading(true);
    const finish = () => {
      if (!cancelled) setKpiLoading(false);
    };
    if (tur === 'sat') {
      void listPurchaseRequisitions({ limit: 500 })
        .then((res) => {
          if (!cancelled) setKpiReqRows(res.items);
        })
        .catch(() => {
          if (!cancelled) setKpiReqRows([]);
        })
        .finally(finish);
    } else if (tur === 'siparis') {
      void listPurchaseOrders({ limit: 500 })
        .then((rows) => {
          if (!cancelled) setKpiOrderRows(rows);
        })
        .catch(() => {
          if (!cancelled) setKpiOrderRows([]);
        })
        .finally(finish);
    } else if (tur === 'mak') {
      void listPurchaseReceipts({ limit: 500 })
        .then((rows) => {
          if (!cancelled) setKpiReceiptRows(rows);
        })
        .catch(() => {
          if (!cancelled) setKpiReceiptRows([]);
        })
        .finally(finish);
    } else if (tur === 'fatura') {
      void listPurchaseReceipts({
        limit: 500,
        status: 'posted',
        has_supplier_purchase_invoice: true,
        kind: 'STANDARD',
      })
        .then((rows) => {
          if (!cancelled) setKpiFaturaRows(rows);
        })
        .catch(() => {
          if (!cancelled) setKpiFaturaRows([]);
        })
        .finally(finish);
    } else {
      void listPurchaseReceipts({ limit: 500, status: 'posted', kind: 'RETURN' })
        .then((rows) => {
          if (!cancelled) setKpiIadeRows(rows);
        })
        .catch(() => {
          if (!cancelled) setKpiIadeRows([]);
        })
        .finally(finish);
    }
    return () => {
      cancelled = true;
    };
  }, [tur, refreshSeq]);

  const personnelSelectOptions = useMemo(
    () =>
      partners
        .filter((p: PartnerResponse) => p.roles?.is_personnel)
        .map((s: PartnerResponse) => ({
          value: s.id,
          prefix: s.code,
          title: (s.legal_name || s.search_name || s.code).trim() || s.id,
          subtitle: personnelOptionSubtitle(s),
        })),
    [partners],
  );

  const supplierSelectOptions = useMemo(
    () =>
      suppliers.map((s: PartnerResponse) => ({
        value: s.id,
        prefix: s.code,
        title: (s.legal_name || s.search_name || s.code).trim() || s.id,
        subtitle: supplierOptionSubtitle(s),
      })),
    [suppliers],
  );

  const partnerFieldLabel = tur === 'sat' ? 'Talep eden' : 'Tedarikçi';
  const partnerOptions = tur === 'sat' ? personnelSelectOptions : supplierSelectOptions;
  const activeMeta = SEGMENTS.find((s) => s.id === tur) ?? SEGMENTS[0];
  const sortDateRowLabel =
    tur === 'sat'
      ? 'Talep'
      : tur === 'siparis'
        ? 'Sipariş'
        : tur === 'fatura'
          ? 'Fatura'
          : tur === 'iade'
            ? 'İade'
            : 'Mal kabul';

  /** Tarih/personel filtresi: KPI kayıtlarını gömülü liste ile aynı şekilde daraltır. */
  const kpiRange = useMemo(
    () => procurementNormalizeDateRange(dateFrom, dateTo),
    [dateFrom, dateTo],
  );

  /**
   * Aktif sekmenin KPI kartları — kayıt sayıları + toplam tutar, tablo
   * verisinden istemci tarafında hesaplanır. Talep sayıları gömülü ALV ile
   * tutarlı olsun diye workspace özetinden alınır.
   */
  const kpiItems = useMemo<KpiItem[]>(() => {
    const inRange = (iso: string | null | undefined) =>
      procurementIsoDateInRange(iso, kpiRange.dateFrom, kpiRange.dateTo);
    if (tur === 'sat') {
      const rows = kpiReqRows.filter(
        (r) => inRange(r.request_date) && (!partnerFilter || r.partner_id === partnerFilter),
      );
      const total = rows.reduce((s, r) => s + reqHeaderTotal(r), 0);
      const orderedCount = rows.filter((r) => r.has_linked_purchase_order).length;
      return [
        {
          key: 'onayli',
          label: 'Siparişe hazır',
          tone: 'info',
          value: talepWs ? String(talepWs.purchase_requisitions_approved) : '—',
          sub: 'Onaylı, PO bekliyor',
        },
        {
          key: 'siparise',
          label: 'Siparişe dönüşen',
          tone: 'success',
          value: String(orderedCount),
          sub: 'Bağlı sipariş var',
        },
        {
          key: 'tutar',
          label: 'Toplam tutar',
          tone: 'accent',
          value: fmtMoneyShort(total),
          sub: 'Listelenen talepler',
        },
      ];
    }
    if (tur === 'siparis') {
      const rows = kpiOrderRows.filter(
        (o) => inRange(o.order_date) && (!partnerFilter || o.partner_id === partnerFilter),
      );
      const st = (o: PurchaseOrderHeaderResponse) => String(o.status ?? '').toLowerCase();
      const open = rows.filter((o) => st(o) === 'open').length;
      const closed = rows.filter((o) => st(o) === 'closed').length;
      const total = rows
        .filter((o) => st(o) !== 'cancelled')
        .reduce((s, o) => s + orderHeaderTotal(o), 0);
      return [
        { key: 'acik', label: 'Açık siparişler', tone: 'info', value: String(open), sub: 'Teslimat bekliyor' },
        { key: 'kapali', label: 'Kapalı', tone: 'success', value: String(closed), sub: 'Tamamlandı' },
        { key: 'tutar', label: 'Toplam hacim', tone: 'accent', value: fmtMoneyShort(total), sub: 'İptal hariç' },
      ];
    }
    if (tur === 'mak') {
      const rows = kpiReceiptRows.filter(
        (r) =>
          isProcurementStandardMakReceiptKind(r.kind) &&
          inRange(r.receipt_date) &&
          (!partnerFilter || r.partner_id === partnerFilter),
      );
      const isDraft = (r: PurchaseReceiptHeaderResponse) =>
        String(r.status ?? '').toLowerCase() === 'draft';
      const hasInvoice = (r: PurchaseReceiptHeaderResponse) =>
        Boolean(String(r.supplier_purchase_invoice_no ?? '').trim());
      const posted = rows.filter((r) => !isDraft(r)).length;
      const invoiced = rows.filter((r) => !isDraft(r) && hasInvoice(r)).length;
      const total = rows.reduce((s, r) => s + receiptHeaderTotal(r), 0);
      return [
        { key: 'kesin', label: 'Kesinleşmiş', tone: 'success', value: String(posted), sub: 'Stoğa girdi' },
        { key: 'faturali', label: 'Faturalı', tone: 'info', value: String(invoiced), sub: '3-yönlü eşleşti' },
        { key: 'tutar', label: 'Toplam hacim', tone: 'accent', value: fmtMoneyShort(total), sub: 'Listelenen belgeler' },
      ];
    }
    if (tur === 'fatura') {
      const groups = new Map<string, PurchaseReceiptHeaderResponse[]>();
      for (const r of kpiFaturaRows) {
        const key = r.supplier_purchase_invoice_group_id?.trim() || r.id;
        const arr = groups.get(key) ?? [];
        arr.push(r);
        groups.set(key, arr);
      }
      const rows = Array.from(groups.values())
        .map((members) => {
          const primary =
            members.find((m) => m.id === m.supplier_purchase_invoice_primary_receipt_id) ?? members[0];
          return { primary, lines: members.flatMap((m) => m.lines ?? []) };
        })
        .filter(
          (g) =>
            inRange(g.primary.supplier_invoice_date || g.primary.receipt_date) &&
            (!partnerFilter || g.primary.partner_id === partnerFilter),
        );
      const total = rows.reduce(
        (s, g) => s + receiptHeaderTotal({ ...g.primary, lines: g.lines }),
        0,
      );
      const eInvoice = rows.filter(
        (g) => g.primary.supplier_invoice_doc_kind === 'E_INVOICE',
      ).length;
      return [
        { key: 'fatura', label: 'Fatura kaydı', tone: 'info', value: String(rows.length), sub: 'Listelenen belgeler' },
        { key: 'einv', label: 'E-fatura', tone: 'accent', value: String(eInvoice), sub: 'Belge türü e-fatura' },
        { key: 'tutar', label: 'Toplam hacim', tone: 'success', value: fmtMoneyShort(total), sub: 'KDV/ÖTV dahil' },
      ];
    }
    const rows = kpiIadeRows.filter(
      (r) => inRange(r.receipt_date) && (!partnerFilter || r.partner_id === partnerFilter),
    );
    const total = rows.reduce((s, r) => s + receiptHeaderTotal(r), 0);
    return [
      { key: 'iade', label: 'İade kaydı', tone: 'danger', value: String(rows.length), sub: 'Listelenen belgeler' },
      { key: 'tutar', label: 'İade hacmi', tone: 'warning', value: fmtMoneyShort(total), sub: 'KDV/ÖTV dahil' },
    ];
  }, [tur, kpiReqRows, kpiOrderRows, kpiReceiptRows, kpiFaturaRows, kpiIadeRows, kpiRange, partnerFilter, talepWs]);

  /** Siparişe dönüşen talep sayısı — KPI kartıyla aynı veri (bağlı sipariş var). */
  const talepConvertedCount = useMemo(
    () =>
      kpiReqRows.filter(
        (r) =>
          r.has_linked_purchase_order === true &&
          procurementIsoDateInRange(r.request_date, kpiRange.dateFrom, kpiRange.dateTo) &&
          (!partnerFilter || r.partner_id === partnerFilter),
      ).length,
    [kpiReqRows, kpiRange, partnerFilter],
  );

  /** Durum filtre çipleri — aktif sekmeye göre, mevcut select mantığını sürer. */
  const statusChips = useMemo<StatusChip[]>(() => {
    if (tur === 'sat') {
      return [
        { id: 'all', label: 'Hepsi', count: talepWs?.purchase_requisitions_total },
        { id: 'converted', label: 'Siparişe dönüşen', count: talepConvertedCount },
        { id: 'approved', label: 'Siparişe hazır', count: talepWs?.purchase_requisitions_approved },
      ];
    }
    if (tur === 'siparis') {
      return [
        { id: 'all', label: 'Hepsi' },
        { id: 'closed', label: 'Kapalı' },
        { id: 'cancelled', label: 'İptal' },
      ];
    }
    if (tur === 'mak') {
      return [
        { id: 'all', label: 'Tümü' },
        { id: 'faturasiz', label: 'Faturasız' },
        { id: 'faturali', label: 'Faturalı' },
      ];
    }
    // fatura / iade: tek durum (kayıtlı/işlendi)
    return [{ id: 'posted', label: 'Kayıtlı / işlendi' }];
  }, [tur, talepWs, talepConvertedCount]);

  const activeStatusChip: string =
    tur === 'sat' ? durumUi : tur === 'siparis' ? sasUi : tur === 'mak' ? makDurumUi : 'posted';
  const statusChipsDisabled = tur === 'fatura' || tur === 'iade';

  const onStatusChip = useCallback(
    (id: string) => {
      if (tur === 'sat') {
        const next = id as 'all' | 'converted' | 'approved';
        setDurumUi(next);
        goListeler({ satDurum: next });
      } else if (tur === 'siparis') {
        const next = id as ListelerSas;
        setSasUi(next);
        goListeler({ tur: 'siparis', sas: next });
      } else if (tur === 'mak') {
        const next = id as ListelerMakDurum;
        setMakDurumUi(next);
        goListeler({ tur: 'mak', makDurum: next });
      }
    },
    [tur, goListeler],
  );

  const exportVisibleTableCsv = useCallback(() => {
    setExportingVisibleCsv(true);
    try {
      const table = document.querySelector<HTMLTableElement>('.pr-listeler-list-slot table');
      if (!table) return;
      const rows = Array.from(table.querySelectorAll('tr'));
      const csvRows = rows
        .map((row) =>
          Array.from(row.querySelectorAll('th,td'))
            .map((cell) => csvEscapeCell((cell.textContent || '').replace(/\s+/g, ' ').trim()))
            .join(';'),
        )
        .filter((row) => row.trim().length > 0);
      if (!csvRows.length) return;
      const stamp = new Date().toISOString().slice(0, 10);
      downloadListTextFile(`satinalma-belge-listesi-${tur}-${stamp}.csv`, csvRows.join('\r\n'), 'text/csv;charset=utf-8');
    } finally {
      window.setTimeout(() => setExportingVisibleCsv(false), 250);
    }
  }, [tur]);

  const ActiveIcon = activeMeta.Icon;

  return (
    <div className="pr-page pr-listeler-compact pr-listeler-modern max-w-full min-w-0 space-y-3 pb-3">
      <section
        className="pr-listeler-hero relative overflow-hidden rounded-[18px] px-4 py-4 text-white shadow-[var(--shadow-card)] sm:px-6 sm:py-5"
        style={{
          background:
            'radial-gradient(circle at top right, rgba(0,168,232,0.26), transparent 32%), linear-gradient(135deg, rgba(0,45,98,0.98), rgba(0,102,204,0.92))',
        }}
        aria-labelledby="proc-list-hero-title"
      >
        <div
          className="pointer-events-none absolute -bottom-16 -right-16 h-48 w-48 rounded-full"
          style={{ background: 'rgba(255,255,255,0.08)' }}
          aria-hidden
        />
        <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/[0.14] text-white sm:flex">
              <ActiveIcon className="h-5 w-5" strokeWidth={2} aria-hidden />
            </div>
            <div className="min-w-0 max-w-2xl">
              <div className="text-[11px] font-semibold uppercase tracking-[0.15em] text-white/70">
                Satınalma · Belge listesi
              </div>
              <h1
                id="proc-list-hero-title"
                className="mt-2 text-2xl font-semibold leading-tight tracking-tight text-white"
              >
                {activeMeta.listTitle}
              </h1>
              <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/85">
                {activeMeta.listSub}
              </p>
            </div>
          </div>
          <div className="shrink-0">
            <Link
              href={activeMeta.newHref}
              prefetch={activeMeta.id === 'siparis' ? false : undefined}
              className="inline-flex w-full min-w-0 items-center justify-center gap-1.5 rounded-[10px] border border-white bg-white px-4 py-2.5 text-xs font-semibold text-[var(--primary-strong)] shadow-sm transition hover:bg-white/90 sm:min-w-[10rem] sm:text-[13px]"
              onClick={
                activeMeta.id === 'siparis'
                  ? (e) => {
                      e.preventDefault();
                      router.push(procurementSiparisYeniHrefWithFreshQuery());
                    }
                  : undefined
              }
            >
              {activeMeta.newLabel}
            </Link>
          </div>
        </div>
      </section>

      {/* KPI kartları — aktif sekmenin verisinden hesaplanır (HTML mockup düzeni) */}
      <section
        className="pr-kpi-grid grid grid-cols-2 gap-2.5"
        data-count={kpiItems.length}
        aria-label={`${activeMeta.label} özet kartları`}
      >
        {kpiItems.map((it) => (
          <div
            key={it.key}
            className={cn('pr-kpi-card', KPI_TONE_CLASS[it.tone])}
            aria-busy={kpiLoading || undefined}
          >
            <div className="pr-kpi-card-head">
              <span className="pr-kpi-dot" aria-hidden />
              <span className="pr-kpi-label">{it.label}</span>
            </div>
            <div className="pr-kpi-value">{kpiLoading ? '…' : it.value}</div>
            <div className="pr-kpi-sub">{it.sub}</div>
          </div>
        ))}
      </section>

      {/* Arama + durum çipleri + kompakt tarih/kişi/sıra kontrolleri (HTML mockup toolbar) */}
      <section
        className="pr-listeler-toolbar rounded-[16px] border border-slate-200/80 bg-white/92 p-2.5 shadow-[0_14px_42px_-30px_rgba(15,23,42,0.38)] ring-1 ring-white/80 backdrop-blur sm:p-3"
        aria-label="Filtre ve arama"
      >
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="pr-listeler-toolbar-search relative w-full lg:max-w-[20rem]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              strokeWidth={2}
              aria-hidden
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setSearchInput(e.target.value)}
              placeholder={
                tur === 'sat'
                  ? 'Talep no, açıklama veya talep eden ara…'
                  : tur === 'siparis'
                    ? 'Sipariş no veya tedarikçi ara…'
                    : 'Belge no, tedarikçi ara…'
              }
              autoComplete="off"
              aria-label="Metin araması"
              className="h-9 w-full rounded-[10px] border border-slate-200 bg-white pl-9 pr-3 text-[13px] text-slate-800 outline-none transition focus:border-[var(--primary)] focus:ring-4 focus:ring-[rgba(0,102,204,0.12)]"
            />
          </div>

          <div className="pr-listeler-chips flex flex-wrap items-center gap-1.5" role="group" aria-label="Durum filtresi">
            {statusChips.map((c) => {
              const active = activeStatusChip === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={statusChipsDisabled}
                  onClick={() => !statusChipsDisabled && onStatusChip(c.id)}
                  aria-pressed={active}
                  className={cn(
                    'pr-listeler-chip inline-flex h-[30px] items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition',
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary-soft)] font-semibold text-[var(--primary-strong)]'
                      : 'border-slate-200 bg-white font-medium text-slate-600 hover:bg-slate-50',
                    statusChipsDisabled && 'cursor-default opacity-90',
                  )}
                >
                  {c.label}
                  {c.count != null ? (
                    <span className="font-mono text-[10.5px] opacity-70">{c.count}</span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="pr-listeler-toolbar-aux flex flex-wrap items-center gap-2 lg:ml-auto">
            <div className="pr-listeler-aux-field" title="Tarih aralığı">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
              <label htmlFor="proc-shell-date-from" className="sr-only">
                Başlangıç
              </label>
              <input
                id="proc-shell-date-from"
                type="date"
                className="pr-listeler-date-input"
                value={dateFrom.slice(0, 10)}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setDateFrom(e.target.value)}
                aria-label="Başlangıç tarihi"
              />
              <span className="text-slate-300" aria-hidden>
                —
              </span>
              <label htmlFor="proc-shell-date-to" className="sr-only">
                Bitiş
              </label>
              <input
                id="proc-shell-date-to"
                type="date"
                className="pr-listeler-date-input"
                value={dateTo.slice(0, 10)}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setDateTo(e.target.value)}
                aria-label="Bitiş tarihi"
              />
            </div>

            <div className="pr-listeler-aux-select min-w-[10rem] max-w-[15rem] flex-1 lg:flex-none">
              <ProcurementSearchableSelect
                value={partnerFilter}
                onChange={setPartnerFilter}
                options={partnerOptions}
                placeholder={tur === 'sat' ? 'Personel (tümü)' : `${partnerFieldLabel} (tümü)`}
                searchPlaceholder={tur === 'sat' ? 'Personel ara…' : 'Tedarikçi ara…'}
                allowEmpty
                emptyLabel="Tümü"
                emptyDescription="Filtre uygulanmaz."
                debounceMs={120}
                searchHelp={
                  tur === 'sat'
                    ? 'Personel kod veya adı; yazdıkça süzülür.'
                    : 'Tedarikçi kod veya unvan; yazdıkça süzülür.'
                }
                presentation="modal"
                modalTitle={tur === 'sat' ? 'Talep eden seçin' : 'Tedarikçi seçin'}
                modalSubtitle={
                  tur === 'sat'
                    ? 'Belge listesini talep eden personele göre daraltın.'
                    : 'Belge listesini tedarikçi carisine göre daraltın.'
                }
                listMaxHeight="min(22rem, 58vh)"
                aria-label={`${partnerFieldLabel} filtresi`}
                className="w-full"
              />
            </div>

            <div className="pr-listeler-aux-field" title="Sıralama">
              <label htmlFor="proc-shell-sort" className="sr-only">
                Sıralama
              </label>
              <select
                id="proc-shell-sort"
                className="pr-listeler-sort-select"
                value={siraUi}
                onChange={(e) => {
                  const next = e.target.value as ListelerSira;
                  setSiraUi(next);
                  if (tur === 'siparis') goListeler({ tur: 'siparis', sira: next });
                  else goListeler({ sira: next });
                }}
                aria-label="Listeleme sırası"
              >
                <option value="date-desc">{sortDateRowLabel} tarihi — önce yeniler</option>
                <option value="date-asc">{sortDateRowLabel} tarihi — önce eskiler</option>
                <option value="updated-desc">Güncellenme — önce yeniler</option>
                <option value="updated-asc">Güncellenme — önce eskiler</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="proc-segments-heading">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-white text-slate-700 shadow-sm">
              {fixedTur ? (
                <ActiveIcon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              ) : (
                <PanelTop className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              )}
            </div>
            <div>
              <h2
                id="proc-segments-heading"
                className="text-xs font-bold tracking-tight text-slate-900 sm:text-[13px]"
              >
                {fixedTur ? 'Kayıtlar' : 'Belge türü'}
              </h2>
              <p className="line-clamp-1 text-[10px] text-slate-500 sm:text-[11px]">
                {fixedTur
                  ? 'Listeyi üstteki arama, durum ve tarih filtreleriyle daraltın.'
                  : 'Sekmeyi seçin; altında doğrudan ALV liste açılır.'}
              </p>
            </div>
          </div>
          <div className="pr-listeler-tools flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-600 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950"
              onClick={() => setRefreshSeq((n) => n + 1)}
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              Yenile
            </button>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-[11px] font-bold text-sky-800 shadow-sm transition hover:border-sky-300 hover:bg-sky-100"
              onClick={exportVisibleTableCsv}
              disabled={exportingVisibleCsv}
            >
              <Download className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              {exportingVisibleCsv ? 'Hazırlanıyor…' : 'CSV'}
            </button>
          </div>
        </div>
        {!fixedTur ? (
        <div
          className="pr-listeler-tabs relative z-20 grid w-full max-w-full min-w-0 grid-cols-2 gap-1 rounded-2xl border border-slate-200/90 bg-white/80 p-1 shadow-sm ring-1 ring-white/80 sm:grid-cols-5"
          role="tablist"
          aria-label="Belge türü"
        >
          {SEGMENTS.map((seg) => {
            const active = tur === seg.id;
            const href = listelerTabHref(seg.id);
            return (
              <a
                key={seg.id}
                href={href}
                role="tab"
                aria-selected={active}
                onClick={(e: MouseEvent<HTMLAnchorElement>) => {
                  e.preventDefault();
                  if (active) return;
                  setTabFlash(seg.id);
                  void router.replace(href, { scroll: false });
                }}
                className={cn(
                  'pr-listeler-tab inline-flex min-h-[40px] min-w-0 cursor-pointer select-none items-center justify-center gap-2 rounded-full border px-3 py-2 text-[12px] font-semibold no-underline transition sm:text-[13px]',
                  active
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-strong)] shadow-sm'
                    : 'border-border bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-950',
                )}
              >
                <seg.Icon
                  className={cn('h-4 w-4 shrink-0', active ? 'text-[var(--primary)]' : 'text-slate-400')}
                  strokeWidth={2}
                  aria-hidden
                />
                <span className="truncate">{seg.label}</span>
              </a>
            );
          })}
        </div>
        ) : null}
      </section>

      <div className="pr-listeler-list-slot min-h-0 min-w-0 rounded-[18px] border border-slate-200/80 bg-white/80 p-1.5 shadow-[0_14px_42px_-32px_rgba(15,23,42,0.48)] ring-1 ring-white/80">
        {tur === 'sat' ? (
          <PurchaseRequisitionListView
            key={`list-sat-${refreshSeq}`}
            embedded
            filterShell
            initialStatusFilter={durumUi}
            shellDateFrom={dateFrom}
            shellDateTo={dateTo}
            shellPartnerFilter={partnerFilter}
            shellDebouncedQ={debouncedQ}
            talepShellFromListelerPage={talepShellForListeler}
          />
        ) : null}
        {tur === 'siparis' ? (
          <PurchaseOrderListView
            key={`list-siparis-${refreshSeq}`}
            embedded
            filterShell
            shellDateFrom={dateFrom}
            shellDateTo={dateTo}
            shellPartnerFilter={partnerFilter}
            shellDebouncedQ={debouncedQ}
            poListelerFromPage={poShellForListeler}
          />
        ) : null}
        {tur === 'mak' ? (
          <MalKabulReceiptListView
            key={`list-mak-${refreshSeq}`}
            embedded
            filterShell
            shellDateFrom={dateFrom}
            shellDateTo={dateTo}
            shellPartnerFilter={partnerFilter}
            shellDebouncedQ={debouncedQ}
            shellMakStatus={makDurumUi}
            listelerSiraFromPage={siraOnlyShell}
          />
        ) : null}
        {tur === 'fatura' ? (
          <ProcurementFaturaBelgeListView
            key={`list-fatura-${refreshSeq}`}
            embedded
            filterShell
            shellDateFrom={dateFrom}
            shellDateTo={dateTo}
            shellPartnerFilter={partnerFilter}
            shellDebouncedQ={debouncedQ}
            listelerSiraFromPage={siraOnlyShell}
          />
        ) : null}
        {tur === 'iade' ? (
          <ProcurementReturnInvoiceListView
            key={`list-iade-${refreshSeq}`}
            embedded
            filterShell
            shellDateFrom={dateFrom}
            shellDateTo={dateTo}
            shellPartnerFilter={partnerFilter}
            shellDebouncedQ={debouncedQ}
            listelerSiraFromPage={siraOnlyShell}
          />
        ) : null}
      </div>
    </div>
  );
}
