'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Calendar, Info, Loader2, Plus, RefreshCw, Search } from 'lucide-react';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  PROCUREMENT_FATURA_YENI_HREF,
  PROCUREMENT_MAK_LISTE_HREF,
  procurementMakGoruntuleHref,
} from '@/features/procurement/procurementUi';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import {
  listPurchaseReceipts,
  type PurchaseReceiptHeaderResponse,
  type PurchaseReceiptLineResponse,
} from '@/features/procurement/services/procurementApi';
import type { PartnerResponse } from '@/types';
import {
  procurementDefaultDateRange,
  procurementIsoDateInRange,
  procurementNormalizeDateRange,
} from '@/features/procurement/procurementListDateRange';
import {
  type ListelerSira,
  compareListelerSiraDates,
} from '@/features/procurement/procurementListelerQuery';
import { PROCUREMENT_BELGE_LISTE_PAGE_SIZE } from '@/features/procurement/procurementListelerConstants';
import { ProcurementListelerPagination } from '@/features/procurement/ProcurementListelerPagination';

const SEARCH_DEBOUNCE_MS = 320;

function receiptTotalsFromLines(lines: PurchaseReceiptLineResponse[] | undefined): { net: number; gross: number } {
  let net = 0;
  for (const line of lines ?? []) {
    const v = Number(line.line_amount);
    if (Number.isFinite(v)) net += v;
  }
  return { net, gross: net };
}

function receiptDateKey(iso: string | undefined): string {
  if (!iso) return '';
  const d = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

function fmtMoney(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function partnerLabel(partnerId: string | null, suppliers: PartnerResponse[]): string {
  if (!partnerId) return '—';
  const p = suppliers.find((x) => x.id === partnerId);
  if (!p) return partnerId.slice(0, 8);
  return `${p.code} — ${p.legal_name || p.search_name || p.id}`;
}

function partnerOptionSubtitle(s: PartnerResponse): string | undefined {
  const legal = s.legal_name?.trim();
  const search = s.search_name?.trim();
  if (search && legal && search !== legal) return search;
  return undefined;
}

type ProcurementFaturaBelgeListViewProps = {
  embedded?: boolean;
  filterShell?: boolean;
  shellDateFrom?: string;
  shellDateTo?: string;
  shellPartnerFilter?: string;
  shellDebouncedQ?: string;
  listelerSiraFromPage?: { sira: ListelerSira; onSiraChange: (k: ListelerSira) => void } | null;
};

export default function ProcurementFaturaBelgeListView({
  embedded = false,
  filterShell = false,
  shellDateFrom,
  shellDateTo,
  shellPartnerFilter,
  shellDebouncedQ,
  listelerSiraFromPage = null,
}: ProcurementFaturaBelgeListViewProps) {
  const defDr = useMemo(() => procurementDefaultDateRange(), []);
  const [receipts, setReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState(defDr.dateFrom);
  const [dateTo, setDateTo] = useState(defDr.dateTo);
  const [partnerFilter, setPartnerFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [listPage, setListPage] = useState(0);
  const listPageSize = PROCUREMENT_BELGE_LISTE_PAGE_SIZE;

  const supplierSelectOptions = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s.id,
        prefix: s.code,
        title: (s.legal_name || s.search_name || s.code).trim() || s.id,
        subtitle: partnerOptionSubtitle(s),
      })),
    [suppliers],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rows, sup] = await Promise.all([
        listPurchaseReceipts({
          limit: 500,
          status: 'posted',
          has_supplier_purchase_invoice: true,
        }),
        getSuppliers().catch(() => [] as PartnerResponse[]),
      ]);
      setReceipts(rows);
      setSuppliers(sup);
    } catch {
      setReceipts([]);
      setSuppliers([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (filterShell) return;
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput, filterShell]);

  const effDateFrom = filterShell ? (shellDateFrom ?? defDr.dateFrom) : dateFrom;
  const effDateTo = filterShell ? (shellDateTo ?? defDr.dateTo) : dateTo;
  const effPartnerFilter = filterShell ? (shellPartnerFilter ?? '') : partnerFilter;
  const effDebouncedQ = filterShell ? (shellDebouncedQ ?? '') : debouncedQ;

  const { dateFrom: rangeFrom, dateTo: rangeTo } = useMemo(
    () => procurementNormalizeDateRange(effDateFrom, effDateTo),
    [effDateFrom, effDateTo],
  );

  const filtered = useMemo(() => {
    const q = effDebouncedQ.toLowerCase();
    return receipts.filter((r) => {
      if (!procurementIsoDateInRange(r.receipt_date, rangeFrom, rangeTo)) return false;
      if (effPartnerFilter && r.partner_id !== effPartnerFilter) return false;
      if (!q) return true;
      const inv = (r.supplier_purchase_invoice_no ?? '').trim();
      const blob = [
        r.id,
        r.document_no ?? '',
        inv,
        r.partner_id ?? '',
        partnerLabel(r.partner_id, suppliers),
        r.purchase_order_document_no ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return blob.includes(q);
    });
  }, [receipts, rangeFrom, rangeTo, effPartnerFilter, effDebouncedQ, suppliers]);

  const fromListelerFat = filterShell && listelerSiraFromPage;
  const effFatSira: ListelerSira = fromListelerFat ? listelerSiraFromPage.sira : 'date-desc';
  const displayRows = useMemo(() => {
    const rows = [...filtered];
    rows.sort((a, b) => {
      if (effFatSira === 'updated-desc' || effFatSira === 'updated-asc') {
        return compareListelerSiraDates(a.updated_at, b.updated_at, effFatSira === 'updated-desc');
      }
      return compareListelerSiraDates(
        a.receipt_date || a.created_at,
        b.receipt_date || b.created_at,
        effFatSira === 'date-desc',
      );
    });
    return rows;
  }, [filtered, effFatSira]);

  const pagedDisplayRows = useMemo(
    () => displayRows.slice(listPage * listPageSize, (listPage + 1) * listPageSize),
    [displayRows, listPage, listPageSize],
  );
  const fatListTotalPages = Math.max(1, Math.ceil(displayRows.length / listPageSize));

  useEffect(() => {
    setListPage(0);
  }, [rangeFrom, rangeTo, effPartnerFilter, effDebouncedQ, effFatSira]);

  useEffect(() => {
    const maxIdx = fatListTotalPages - 1;
    if (listPage > maxIdx) setListPage(Math.max(0, maxIdx));
  }, [fatListTotalPages, listPage]);

  const faturaHrefForReceipt = (r: PurchaseReceiptHeaderResponse) => {
    const p = new URLSearchParams();
    p.set('mak', r.id);
    return `${PROCUREMENT_FATURA_YENI_HREF}?${p.toString()}`;
  };

  return (
    <div className="pr-page max-w-full">
      {!embedded ? (
        <div className="pr-page-hd">
          <div>
            <div className="pr-page-eyebrow">Satın alma</div>
            <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
              Satınalma faturası · belge listesi
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
              Yalnızca sistemde <strong className="font-semibold text-[var(--pr-ink-2)]">tedarikçi satınalma faturası
              girişi</strong> oluşturulmuş, kesinleşmiş mal kabul kayıtları listelenir. Sadece mal kabul (MAK) yapılmış
              ve faturalaşmamış belgeler burada görünmez. Tüm mal kabul belgeleri:{' '}
              <Link href={PROCUREMENT_MAK_LISTE_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                mal kabul listesi
              </Link>
              .
            </p>
          </div>
          <div className="pr-hd-actions">
            <button
              type="button"
              className="pr-btn pr-btn-outline pr-btn-sm"
              onClick={() => void load()}
              disabled={loading}
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Verileri yenile
            </button>
            <Link href={PROCUREMENT_FATURA_YENI_HREF} className="pr-btn pr-btn-primary">
              <Plus strokeWidth={2.2} />
              Yeni tedarikçi alış faturası
            </Link>
          </div>
        </div>
      ) : (
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          {filterShell ? (
            <span className="pr-talep-count-pill" aria-live="polite">
              {displayRows.length} kayıt
            </span>
          ) : null}
          <button
            type="button"
            className="pr-btn pr-btn-outline pr-btn-sm"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Verileri yenile
          </button>
        </div>
      )}

      {!filterShell ? (
      <div className="pr-talep-filters-shell">
        <div className="pr-talep-filters-main">
          <div className="pr-talep-filter-field pr-talep-filter-field--dates">
            <div className="pr-talep-filter-label-row">
              <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Belge tarihi</span>
            </div>
            <div className="pr-talep-date-range-wrap">
              <label htmlFor="fatura-belge-date-from" className="sr-only">
                Başlangıç tarihi
              </label>
              <input
                id="fatura-belge-date-from"
                type="date"
                className="pr-talep-date-input"
                value={dateFrom.slice(0, 10)}
                onChange={(e) => setDateFrom(e.target.value)}
                disabled={loading}
                aria-label="Belge tarihi başlangıç"
              />
              <span className="pr-talep-date-sep" aria-hidden>
                —
              </span>
              <label htmlFor="fatura-belge-date-to" className="sr-only">
                Bitiş tarihi
              </label>
              <input
                id="fatura-belge-date-to"
                type="date"
                className="pr-talep-date-input"
                value={dateTo.slice(0, 10)}
                onChange={(e) => setDateTo(e.target.value)}
                disabled={loading}
                aria-label="Belge tarihi bitiş"
              />
            </div>
          </div>

          <div className="pr-talep-filter-field pr-talep-filter-field--personnel">
            <div className="pr-talep-filter-label-row">
              <span className="inline-block h-1 w-1 rounded-full bg-[var(--pr-blue)] opacity-70" aria-hidden />
              <span>Tedarikçi</span>
            </div>
            <ProcurementSearchableSelect
              value={partnerFilter}
              onChange={setPartnerFilter}
              options={supplierSelectOptions}
              placeholder="Tümü"
              searchPlaceholder="Cari kodu, unvan veya ticari ad…"
              disabled={loading}
              loading={loading && suppliers.length === 0}
              allowEmpty
              emptyLabel="Tüm cariler"
              emptyDescription="Tedarikçi filtresi uygulanmaz."
              debounceMs={120}
              searchHelp="Kod veya unvan ile listede arayın."
              presentation="modal"
              modalTitle="Tedarikçi filtresi"
              modalSubtitle="Listeyi tedarikçi carisine göre daraltın."
              aria-label="Tedarikçi filtresi"
              className="w-full"
            />
          </div>

          <div className="pr-talep-filter-field pr-talep-filter-field--search">
            <div className="pr-talep-filter-label-row">
              <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
              <span>Arama</span>
            </div>
            <div className="pr-talep-search-wrap">
              <Search className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              <input
                type="search"
                autoComplete="off"
                placeholder="Belge no, kayıt id veya tedarikçi…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                disabled={loading}
                aria-label="Fatura belge listesinde arama"
                aria-describedby="pr-list-search-hint-fatura-belge"
              />
            </div>
          </div>

          <div className="pr-talep-toolbar-meta">
            <span className="pr-talep-count-pill" aria-live="polite">
              {displayRows.length} kayıt
            </span>
          </div>
        </div>

        <div id="pr-list-search-hint-fatura-belge" className="pr-talep-filters-hint">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <p>
            Bu listede yalnızca <strong className="font-semibold text-[var(--pr-ink-2)]">sistemde satınalma (tedarikçi) faturası
            girişi</strong> oluşturulmuş, kesinleşmiş mal kabul belgeleri yer alır; yalnızca mal kabul (MAK) yapmış
            tedarikçi faturaları burada görünmez. Belge tarihi, tedarikçi ve arama kutusu (MAK no, tedarikçi fatura no) ile
            daraltılabilir. <strong className="font-semibold text-[var(--pr-ink-2)]">Net (MAK)</strong> KDV/ÖTV hariç
            toplam özetidir. Hızlı aç: satır <strong className="font-semibold text-[var(--pr-ink-2)]">Faturayı aç</strong> ile
            tedarikçi alış faturası ekranına.
          </p>
        </div>
      </div>
      ) : null}

      <div className="pr-tbl-wrap">
        <div className="pr-tbl-scroll">
          <table className="pr-tbl">
            <thead>
              <tr>
                <th className="pr-c-date">Tarih</th>
                <th className="pr-c-no" title="Bir önceki adım: mal kabul (iç) belge numarası; tıklayarak formda açın">
                  Mal kabul
                </th>
                <th className="pr-c-no" title="Tedarikçinin faturasında yazan veya kayda alınan numara">
                  Tedar. fatura no
                </th>
                <th className="pr-c-title pr-th-wrap">Tedarikçi</th>
                <th className="pr-c-amt" title="Mal kabul satır tutarları toplamı, KDV ve ÖTV hariç">
                  Net (MAK)
                </th>
                <th className="pr-c-branch">PB</th>
                <th className="pr-c-act text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]">
                  Aç
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7}>
                    <div className="flex flex-col items-center gap-2 py-16 text-[var(--pr-ink-3)]">
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--pr-blue)]" />
                      Veriler yüklenmektedir…
                    </div>
                  </td>
                </tr>
              ) : displayRows.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <div className="pr-empty">
                      <p className="mb-1 font-semibold text-[var(--pr-ink)]">
                        {receipts.length === 0 ? 'Kayıt bulunmuyor' : 'Eşleşen belge yok'}
                      </p>
                      <p className="text-sm">
                        {receipts.length === 0
                          ? 'Sistemde satınalma faturası (tedarikçi) kaydı açılmış mal kabul eşleşmesi yok. Kayıt, fatura girişi tamamlandığında burada görünür; mal kabul ekranlarından tüm belgeler için ayrı listelere gidebilirsiniz.'
                          : 'Seçili tarih aralığı, tedarikçi veya arama kriterlerine uygun belge yok.'}
                      </p>
                      {receipts.length === 0 ? (
                        <Link href={PROCUREMENT_MAK_LISTE_HREF} className="pr-btn pr-btn-outline mt-3 inline-flex">
                          Mal kabul belge listesi
                        </Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                pagedDisplayRows.map((r) => {
                  const t = receiptTotalsFromLines(r.lines);
                  const docLabel =
                    r.purchase_invoice_document_no?.trim() || r.document_no?.trim() || r.id.slice(0, 8);
                  const dKey = receiptDateKey(r.receipt_date) || r.receipt_date?.slice(0, 10) || '—';
                  const invNo = (r.supplier_purchase_invoice_no ?? '').trim() || '—';
                  return (
                    <tr key={r.id}>
                      <td className="pr-c-date text-[var(--pr-ink-3)]">
                        {dKey}
                      </td>
                      <td className="pr-c-no">
                        <Link
                          href={procurementMakGoruntuleHref(r.id)}
                          className="pr-ref pr-mono pr-prev-belge font-medium underline-offset-2"
                        >
                          {docLabel}
                        </Link>
                      </td>
                      <td className="pr-c-no pr-mono pr-belge-no">{invNo}</td>
                      <td className="pr-c-title pr-cell-title text-[var(--pr-ink-2)]">
                        {partnerLabel(r.partner_id, suppliers)}
                      </td>
                      <td className="pr-c-amt pr-amt text-[var(--pr-ink)]">{fmtMoney(t.net)}</td>
                      <td className="pr-c-branch tabular-nums text-[var(--pr-ink-2)]">
                        {r.currency_code ?? '—'}
                      </td>
                      <td className="pr-c-act">
                        <div className="flex justify-end">
                          <Link
                            href={faturaHrefForReceipt(r)}
                            className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                          >
                            Faturayı aç
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {!loading && displayRows.length > 0 ? (
          <ProcurementListelerPagination
            page={listPage}
            total={displayRows.length}
            pageSize={listPageSize}
            onPageChange={setListPage}
          />
        ) : null}
      </div>
    </div>
  );
}
