'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Calendar, Info, Loader2, Plus, RefreshCw, Search } from 'lucide-react';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  PROCUREMENT_FATURA_YENI_HREF,
  PROCUREMENT_MAK_LISTE_HREF,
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
};

export default function ProcurementFaturaBelgeListView({ embedded = false }: ProcurementFaturaBelgeListViewProps) {
  const defDr = useMemo(() => procurementDefaultDateRange(), []);
  const [receipts, setReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState(defDr.dateFrom);
  const [dateTo, setDateTo] = useState(defDr.dateTo);
  const [partnerFilter, setPartnerFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');

  const { dateFrom: rangeFrom, dateTo: rangeTo } = useMemo(
    () => procurementNormalizeDateRange(dateFrom, dateTo),
    [dateFrom, dateTo],
  );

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
        listPurchaseReceipts({ limit: 500 }),
        getSuppliers().catch(() => [] as PartnerResponse[]),
      ]);
      setReceipts(rows.filter((r) => String(r.status ?? '').toLowerCase() === 'posted'));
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
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const filtered = useMemo(() => {
    const q = debouncedQ.toLowerCase();
    return receipts.filter((r) => {
      if (!procurementIsoDateInRange(r.receipt_date, rangeFrom, rangeTo)) return false;
      if (partnerFilter && r.partner_id !== partnerFilter) return false;
      if (!q) return true;
      const blob = [r.id, r.document_no ?? '', r.partner_id ?? '', partnerLabel(r.partner_id, suppliers)]
        .join(' ')
        .toLowerCase();
      return blob.includes(q);
    });
  }, [receipts, rangeFrom, rangeTo, partnerFilter, debouncedQ, suppliers]);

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
              Fatura girişi · belge listesi
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
              Stok ve muhasebe işlemleri tamamlanmış kayıtları belge tarihi, tedarikçi ve arama ile süzebilirsiniz; fatura
              girişinde satır seçerek referans bağlarsınız. Mal kabul akışı için{' '}
              <Link href={PROCUREMENT_MAK_LISTE_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                mal kabul belge listesi
              </Link>{' '}
              kullanılabilir.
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
              Yeni fatura
            </Link>
          </div>
        </div>
      ) : (
        <div className="mb-3 flex flex-wrap justify-end gap-2">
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
              {filtered.length} kayıt
            </span>
          </div>
        </div>

        <div id="pr-list-search-hint-fatura-belge" className="pr-talep-filters-hint">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <p>
            Yalnızca işlenmiş (kesinleşmiş) kayıtlar listelenir. Belge tarihi aralığı, tedarikçi ve arama kutusu listeyi
            süzülür; arama birkaç yüz milisaniye gecikmeyle uygulanır.{' '}
            <strong className="font-semibold text-[var(--pr-ink-2)]">Fatura eşlemesi</strong> ile seçilen satır, tedarikçi
            alış faturası giriş ekranına aktarılır.{' '}
            <strong className="font-semibold text-[var(--pr-ink-2)]">Net (MAK)</strong> sütunu, mal kabul satırlarının{' '}
            <span className="whitespace-nowrap">KDV hariç</span> toplamıdır; KDV dahil tutar belge satırlarında ayrıca
            hesaplanır.
          </p>
        </div>
      </div>

      <div className="pr-tbl-wrap">
        <div className="pr-tbl-scroll">
          <table className="pr-tbl">
            <thead>
              <tr>
                <th className="pr-c-date">Tarih</th>
                <th className="pr-c-no">Belge</th>
                <th className="pr-c-title pr-th-wrap">Tedarikçi</th>
                <th className="pr-c-amt" title="Mal kabul satır tutarları toplamı, KDV ve ÖTV hariç">
                  Net (MAK)
                </th>
                <th className="pr-c-branch">PB</th>
                <th className="pr-c-act text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]">
                  Fatura
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6}>
                    <div className="flex flex-col items-center gap-2 py-16 text-[var(--pr-ink-3)]">
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--pr-blue)]" />
                      Veriler yüklenmektedir…
                    </div>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className="pr-empty">
                      <p className="mb-1 font-semibold text-[var(--pr-ink)]">
                        {receipts.length === 0 ? 'Kayıt bulunmuyor' : 'Eşleşen belge yok'}
                      </p>
                      <p className="text-sm">
                        {receipts.length === 0
                          ? 'Görüntülenecek işlenmiş kayıt bulunmamaktadır.'
                          : 'Seçili tarih aralığı, tedarikçi veya arama kriterlerine uygun kayıt yok.'}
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
                filtered.map((r) => {
                  const t = receiptTotalsFromLines(r.lines);
                  const docLabel = r.document_no?.trim() || r.id.slice(0, 8);
                  const dKey = receiptDateKey(r.receipt_date) || r.receipt_date?.slice(0, 10) || '—';
                  return (
                    <tr key={r.id}>
                      <td className="pr-c-date text-[var(--pr-ink-3)]" style={{ fontSize: '12px' }}>
                        {dKey}
                      </td>
                      <td className="pr-c-no">
                        <span className="pr-ref pr-mono text-[12px] font-medium text-[var(--pr-ink-2)]">{docLabel}</span>
                      </td>
                      <td className="pr-c-title pr-cell-title text-[12.5px] text-[var(--pr-ink-2)]">
                        {partnerLabel(r.partner_id, suppliers)}
                      </td>
                      <td className="pr-c-amt text-[12.5px] font-semibold text-[var(--pr-ink)]">{fmtMoney(t.net)}</td>
                      <td className="pr-c-branch tabular-nums text-[12.5px] text-[var(--pr-ink-2)]">
                        {r.currency_code ?? '—'}
                      </td>
                      <td className="pr-c-act">
                        <div className="flex justify-end">
                          <Link
                            href={faturaHrefForReceipt(r)}
                            className="text-[11px] font-semibold text-[var(--pr-blue)] underline-offset-2 hover:underline"
                          >
                            Eşleştir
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
      </div>
    </div>
  );
}
