'use client';

import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type MouseEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Calendar,
  ClipboardList,
  ListFilter,
  PackageCheck,
  PanelTop,
  ReceiptText,
  Search,
  ShoppingBag,
} from 'lucide-react';
import { getPartners, getSuppliers } from '@/features/partners/services/partnerApi';
import {
  getProcurementWorkspaceSummary,
  type ProcurementWorkspaceSummary,
} from '@/features/procurement/services/procurementApi';
import type { PartnerResponse } from '@/types';
import {
  PROCUREMENT_FATURA_YENI_HREF,
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_YENI_HREF,
  PROCUREMENT_TALEP_YENI_HREF,
} from '@/features/procurement/procurementUi';
import PurchaseRequisitionListView from '@/features/procurement/PurchaseRequisitionListView';
import PurchaseOrderListView from '@/features/procurement/PurchaseOrderListView';
import MalKabulReceiptListView from '@/features/procurement/MalKabulReceiptListView';
import ProcurementFaturaBelgeListView from '@/features/procurement/ProcurementFaturaBelgeListView';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import { procurementDefaultDateRange } from '@/features/procurement/procurementListDateRange';
import {
  type ListelerMakDurum,
  type ListelerSas,
  type ListelerSira,
  buildListelerHref,
  parseListelerMakDurum,
  parseListelerSas,
  parseListelerSira,
} from '@/features/procurement/procurementListelerQuery';
import { cn } from '@/utils/cn';

export type ProcurementListTur = 'sat' | 'siparis' | 'mak' | 'fatura';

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
        'Hazırlık, onay bekliyor ve onaylı talepler. Durum ve sıralama için üstteki filtre ve arama alanını kullanın.',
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
  ];

const SEARCH_DEBOUNCE_MS = 320;

function parseTur(raw: string | null): ProcurementListTur {
  const v = (raw || '').toLowerCase();
  if (v === 'siparis' || v === 'mak' || v === 'fatura' || v === 'sat') return v;
  return 'sat';
}

function parseDurum(raw: string | null): 'all' | 'draft' | 'submitted' | 'approved' {
  const v = (raw || '').toLowerCase();
  if (v === 'draft' || v === 'submitted' || v === 'approved') return v;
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

export default function ProcurementProcessListsView() {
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
  const [durumUi, setDurumUi] = useState<'all' | 'draft' | 'submitted' | 'approved'>(durumFromUrl);
  const [siraUi, setSiraUi] = useState<ListelerSira>(siraFromUrl);
  const [sasUi, setSasUi] = useState<ListelerSas>(sasFromUrl);
  const [makDurumUi, setMakDurumUi] = useState<ListelerMakDurum>(makDurumFromUrl);
  useEffect(() => setDurumUi(durumFromUrl), [durumFromUrl]);
  useEffect(() => setSiraUi(siraFromUrl), [siraFromUrl]);
  useEffect(() => setSasUi(sasFromUrl), [sasFromUrl]);
  useEffect(() => setMakDurumUi(makDurumFromUrl), [makDurumFromUrl]);

  const [tabFlash, setTabFlash] = useState<ProcurementListTur | null>(null);
  const tur = tabFlash !== null && tabFlash !== turFromUrl ? tabFlash : turFromUrl;
  useEffect(() => {
    if (tabFlash === null) return;
    if (tabFlash === turFromUrl) setTabFlash(null);
  }, [tabFlash, turFromUrl]);

  /** Eski veya yer imi `/listeler` adreslerinde `tur` yoksa; varsayılanı Talep olarak URL’ye yansıt. */
  useEffect(() => {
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
  }, [turRaw, durumFromUrl, siraFromUrl, router]);

  const defDr = useMemo(() => procurementDefaultDateRange(), []);
  const [dateFrom, setDateFrom] = useState(defDr.dateFrom);
  const [dateTo, setDateTo] = useState(defDr.dateTo);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [partnerFilter, setPartnerFilter] = useState('');
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [talepWs, setTalepWs] = useState<ProcurementWorkspaceSummary | null>(null);
  const [talepWsLoading, setTalepWsLoading] = useState(true);

  const goListeler = useCallback(
    (patch: {
      tur?: ProcurementListTur;
      satDurum?: 'all' | 'draft' | 'submitted' | 'approved';
      sira?: ListelerSira;
      sas?: ListelerSas;
      makDurum?: ListelerMakDurum;
    }) => {
      const t = patch.tur ?? tur;
      const nextSatDurum: 'all' | 'draft' | 'submitted' | 'approved' =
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
    [router, tur, durumUi, siraUi, sasUi, makDurumUi],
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
      onStatusFilterChange: (s: 'all' | 'draft' | 'submitted' | 'approved') => {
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
      setTalepWsLoading(false);
      return;
    }
    setTalepWsLoading(true);
    void getProcurementWorkspaceSummary()
      .then(setTalepWs)
      .catch(() => setTalepWs(null))
      .finally(() => setTalepWsLoading(false));
  }, [tur]);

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
    tur === 'sat' ? 'Talep' : tur === 'siparis' ? 'Sipariş' : tur === 'fatura' ? 'Fatura' : 'Belge';

  return (
    <div className="pr-page pr-listeler-compact max-w-full space-y-2 pb-3">
      <section
        className="relative overflow-hidden rounded-xl border border-slate-200/90 bg-gradient-to-br from-slate-50 via-white to-sky-50/40 p-2.5 shadow-md shadow-slate-200/40 sm:p-3"
        aria-labelledby="proc-list-hero-title"
      >
        <div
          className="pointer-events-none absolute -right-12 -top-12 h-24 w-24 rounded-full bg-sky-200/25 blur-2xl"
          aria-hidden
        />
        <div className="relative flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="min-w-0 max-w-3xl space-y-1">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex h-5 items-center rounded border border-sky-200/80 bg-white/90 px-1.5 text-[9px] font-bold uppercase tracking-[0.18em] text-sky-800/90">
                Satın alma
              </span>
            </div>
            <h1
              id="proc-list-hero-title"
              className="text-lg font-bold leading-tight tracking-tight text-slate-900 sm:text-[1.15rem]"
            >
              {activeMeta.listTitle}
            </h1>
            <p className="line-clamp-2 text-[11px] leading-snug text-slate-500 sm:text-xs">
              {activeMeta.listSub}
            </p>
          </div>
          <div className="shrink-0">
            <Link
              href={activeMeta.newHref}
              className="inline-flex w-full min-w-0 items-center justify-center gap-1.5 rounded-lg border border-slate-800/10 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-slate-900/15 transition hover:bg-slate-800 active:scale-[0.99] sm:min-w-[9rem] sm:text-[13px]"
            >
              {activeMeta.newLabel}
            </Link>
          </div>
        </div>
      </section>

      <section
        className="rounded-2xl border border-slate-200/80 bg-gradient-to-b from-white via-slate-50/40 to-sky-50/25 p-2.5 shadow-[0_8px_30px_-12px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/60 sm:p-3"
        aria-labelledby="proc-filters-heading"
      >
        <div className="mb-1 flex flex-col gap-0.5 sm:mb-1.5 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-100 to-sky-200/60 text-sky-900 shadow-sm">
              <ListFilter className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            </div>
            <div>
              <h2
                id="proc-filters-heading"
                className="text-xs font-bold tracking-tight text-slate-800 sm:text-[13px]"
              >
                Filtre ve arama
              </h2>
              <p className="text-[10px] leading-tight text-slate-500 sm:text-[11px]">
                Tarih, kişi, metin araması, durum ve sıra; belge türü için aşağıdaki sekmeleri kullanın.
              </p>
            </div>
          </div>
        </div>
        <div className="pr-talep-filters-main flex flex-wrap items-end gap-3">
          <div className="pr-talep-filter-field pr-talep-filter-field--dates min-w-[12rem]">
            <div className="pr-talep-filter-label-row">
              <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Tarih aralığı</span>
            </div>
            <div className="pr-talep-date-range-wrap">
              <label htmlFor="proc-shell-date-from" className="sr-only">
                Başlangıç
              </label>
              <input
                id="proc-shell-date-from"
                type="date"
                className="pr-talep-date-input"
                value={dateFrom.slice(0, 10)}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setDateFrom(e.target.value)}
                aria-label="Başlangıç tarihi"
              />
              <span className="pr-talep-date-sep" aria-hidden>
                —
              </span>
              <label htmlFor="proc-shell-date-to" className="sr-only">
                Bitiş
              </label>
              <input
                id="proc-shell-date-to"
                type="date"
                className="pr-talep-date-input"
                value={dateTo.slice(0, 10)}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setDateTo(e.target.value)}
                aria-label="Bitiş tarihi"
              />
            </div>
          </div>

          <div className="pr-talep-filter-field pr-talep-filter-field--personnel min-w-[10rem] max-w-md flex-1">
            <div className="pr-talep-filter-label-row">
              <span className="inline-block h-1 w-1 rounded-full bg-sky-500/80" aria-hidden />
              <span>{partnerFieldLabel}</span>
            </div>
            <ProcurementSearchableSelect
              value={partnerFilter}
              onChange={setPartnerFilter}
              options={partnerOptions}
              placeholder={tur === 'sat' ? 'Personel (tümü)' : 'Tümü'}
              searchPlaceholder={tur === 'sat' ? 'Personel ara…' : 'Tedarikçi ara…'}
              allowEmpty
              emptyLabel="Tümü"
              emptyDescription="Filtre uygulanmaz."
              debounceMs={120}
              aria-label={`${partnerFieldLabel} filtresi`}
              className="w-full"
            />
          </div>

          <div className="pr-talep-filter-field pr-talep-filter-field--search w-full min-w-0 sm:max-w-[15rem]">
            <div className="pr-talep-filter-label-row">
              <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
              <span>Arama</span>
            </div>
            <div className="pr-talep-search-wrap pr-talep-search-wrap--compact">
              <Search className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              <input
                type="search"
                value={searchInput}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setSearchInput(e.target.value)}
                placeholder="Belge, no…"
                autoComplete="off"
                aria-label="Metin araması"
              />
            </div>
          </div>

          {tur === 'sat' ? (
            <>
              <div className="pr-talep-filter-field pr-talep-filter-field--sort w-full min-w-[8.5rem] sm:w-auto sm:min-w-[9.5rem]">
                <div className="pr-talep-filter-label-row">
                  <span className="inline-block h-1 w-1 rounded-full bg-violet-500/80" aria-hidden />
                  <span className="text-[10px] font-bold uppercase tracking-wider">Durum</span>
                </div>
                <select
                  className="pr-talep-sort-select w-full min-w-0"
                  value={durumUi}
                  onChange={(e) => {
                    const next = e.target.value as 'all' | 'draft' | 'submitted' | 'approved';
                    setDurumUi(next);
                    goListeler({ satDurum: next });
                  }}
                  aria-label="Talep durumu"
                >
                  <option value="all">
                    Tüm kayıtlar (
                    {talepWsLoading ? '…' : talepWs ? talepWs.purchase_requisitions_total : '—'})
                  </option>
                  <option value="draft">
                    Hazırlanıyor (
                    {talepWsLoading ? '…' : talepWs ? talepWs.purchase_requisitions_draft : '—'})
                  </option>
                  <option value="submitted">
                    Onay bekliyor (
                    {talepWsLoading ? '…' : talepWs ? talepWs.purchase_requisitions_submitted : '—'})
                  </option>
                  <option value="approved">
                    Onaylandı (
                    {talepWsLoading ? '…' : talepWs ? talepWs.purchase_requisitions_approved : '—'})
                  </option>
                </select>
              </div>
              <div className="pr-talep-filter-field pr-talep-filter-field--sort w-full min-w-0 sm:w-auto sm:min-w-[10.5rem]">
                <div className="pr-talep-filter-label-row">
                  <span className="inline-block h-1 w-1 rounded-full bg-slate-400/80" aria-hidden />
                  <span className="text-[10px] font-bold uppercase tracking-wider">Sıralama</span>
                </div>
                <select
                  className="pr-talep-sort-select w-full min-w-0"
                  value={siraUi}
                  onChange={(e) => {
                    const next = e.target.value as ListelerSira;
                    setSiraUi(next);
                    goListeler({ sira: next });
                  }}
                  aria-label="Listeleme sırası"
                >
                  <option value="date-desc">
                    {sortDateRowLabel} tarihi — önce yeniler
                  </option>
                  <option value="date-asc">
                    {sortDateRowLabel} tarihi — önce eskiler
                  </option>
                  <option value="updated-desc">Güncellenme — önce yeniler</option>
                  <option value="updated-asc">Güncellenme — önce eskiler</option>
                </select>
              </div>
            </>
          ) : null}

          {tur === 'siparis' ? (
            <>
              <div className="pr-talep-filter-field pr-talep-filter-field--sort w-full min-w-0 sm:w-auto sm:min-w-[8.5rem]">
                <div className="pr-talep-filter-label-row">
                  <span className="inline-block h-1 w-1 rounded-full bg-violet-500/80" aria-hidden />
                  <span className="text-[10px] font-bold uppercase tracking-wider">Durum</span>
                </div>
                <select
                  className="pr-talep-sort-select w-full min-w-0"
                  value={sasUi}
                  onChange={(e) => {
                    const next = e.target.value as ListelerSas;
                    setSasUi(next);
                    goListeler({ tur: 'siparis', sas: next });
                  }}
                  aria-label="Sipariş durumu (SAS)"
                >
                  <option value="all">Tümü</option>
                  <option value="open">Açık</option>
                  <option value="partial">Kısmi</option>
                  <option value="closed">Kapalı</option>
                  <option value="cancelled">İptal</option>
                </select>
              </div>
              <div className="pr-talep-filter-field pr-talep-filter-field--sort w-full min-w-0 sm:w-auto sm:min-w-[10.5rem]">
                <div className="pr-talep-filter-label-row">
                  <span className="inline-block h-1 w-1 rounded-full bg-slate-400/80" aria-hidden />
                  <span className="text-[10px] font-bold uppercase tracking-wider">Sıralama</span>
                </div>
                <select
                  className="pr-talep-sort-select w-full min-w-0"
                  value={siraUi}
                  onChange={(e) => {
                    const next = e.target.value as ListelerSira;
                    setSiraUi(next);
                    goListeler({ tur: 'siparis', sira: next });
                  }}
                  aria-label="Listeleme sırası"
                >
                  <option value="date-desc">
                    {sortDateRowLabel} tarihi — önce yeniler
                  </option>
                  <option value="date-asc">
                    {sortDateRowLabel} tarihi — önce eskiler
                  </option>
                  <option value="updated-desc">Güncellenme — önce yeniler</option>
                  <option value="updated-asc">Güncellenme — önce eskiler</option>
                </select>
              </div>
            </>
          ) : null}

          {tur === 'mak' || tur === 'fatura' ? (
            <>
              <div className="pr-talep-filter-field pr-talep-filter-field--sort w-full min-w-0 sm:w-auto sm:min-w-[8.5rem]">
                <div className="pr-talep-filter-label-row">
                  <span className="inline-block h-1 w-1 rounded-full bg-violet-500/80" aria-hidden />
                  <span className="text-[10px] font-bold uppercase tracking-wider">Durum</span>
                </div>
                {tur === 'mak' ? (
                  <select
                    className="pr-talep-sort-select w-full min-w-0"
                    value={makDurumUi}
                    onChange={(e) => {
                      const next = e.target.value as ListelerMakDurum;
                      setMakDurumUi(next);
                      goListeler({ tur: 'mak', makDurum: next });
                    }}
                    aria-label="Mal kabul süreç durumu"
                  >
                    <option value="all">Tümü</option>
                    <option value="acik">Mal kabul açık (stoğa işlenmedi)</option>
                    <option value="kesin">Kesinleşmiş (stoğa işlendi, tümü)</option>
                    <option value="faturasiz">Tedarikçi faturası girilmedi</option>
                    <option value="faturali">Tedarikçi faturası girildi</option>
                  </select>
                ) : (
                  <select
                    className="pr-talep-sort-select w-full min-w-0"
                    value="posted"
                    disabled
                    aria-label="Fatura durumu"
                  >
                    <option value="posted">Kayıtlı / işlendi (liste)</option>
                  </select>
                )}
              </div>
              <div className="pr-talep-filter-field pr-talep-filter-field--sort w-full min-w-0 sm:w-auto sm:min-w-[10.5rem]">
                <div className="pr-talep-filter-label-row">
                  <span className="inline-block h-1 w-1 rounded-full bg-slate-400/80" aria-hidden />
                  <span className="text-[10px] font-bold uppercase tracking-wider">Sıralama</span>
                </div>
                <select
                  className="pr-talep-sort-select w-full min-w-0"
                  value={siraUi}
                  onChange={(e) => {
                    const next = e.target.value as ListelerSira;
                    setSiraUi(next);
                    goListeler({ sira: next });
                  }}
                  aria-label="Listeleme sırası"
                >
                  <option value="date-desc">
                    {sortDateRowLabel} tarihi — önce yeniler
                  </option>
                  <option value="date-asc">
                    {sortDateRowLabel} tarihi — önce eskiler
                  </option>
                  <option value="updated-desc">Güncellenme — önce yeniler</option>
                  <option value="updated-asc">Güncellenme — önce eskiler</option>
                </select>
              </div>
            </>
          ) : null}
        </div>
      </section>

      <section className="space-y-1" aria-labelledby="proc-segments-heading">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200/90 bg-slate-50/90 text-slate-700">
            <PanelTop className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
          </div>
          <div>
            <h2
              id="proc-segments-heading"
              className="text-xs font-bold tracking-tight text-slate-900 sm:text-[13px]"
            >
              Belge türü
            </h2>
            <p className="line-clamp-1 text-[10px] text-slate-500 sm:text-[11px]">
              Sekme ile listeyi seçin; yukarıdaki filtreler aynen uygulanır.
            </p>
          </div>
        </div>
        <div
          className="relative z-20 flex w-full max-w-full min-w-0 flex-wrap gap-0.5 rounded-lg border border-slate-300/80 bg-slate-100/80 p-0.5 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)]"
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
                  'inline-flex min-h-[32px] min-w-0 flex-1 cursor-pointer select-none items-center justify-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold no-underline transition sm:px-2.5 sm:py-1.5 sm:text-[13px]',
                  active
                    ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-300/50'
                    : 'text-slate-600 hover:bg-white/70 hover:text-slate-900',
                )}
              >
                <seg.Icon
                  className={cn('h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4', active ? 'text-sky-700' : 'opacity-75')}
                  strokeWidth={2}
                  aria-hidden
                />
                <span className="truncate">{seg.label}</span>
              </a>
            );
          })}
        </div>
      </section>

      <div className="pr-listeler-list-slot min-h-0">
        {tur === 'sat' ? (
          <PurchaseRequisitionListView
            key="list-sat"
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
            key="list-siparis"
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
            key="list-mak"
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
            key="list-fatura"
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
