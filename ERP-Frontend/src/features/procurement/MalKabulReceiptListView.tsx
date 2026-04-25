'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Calendar, Download, Eye, Info, Loader2, Plus, RefreshCw, Search } from 'lucide-react';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  PROCUREMENT_FATURA_YENI_HREF,
  PROCUREMENT_MAK_HREF,
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_LISTE_HREF,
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

const SEARCH_DEBOUNCE_MS = 320;

function receiptTotalsFromLines(lines: PurchaseReceiptLineResponse[] | undefined): {
  net: number;
  vat: number;
  otv: number;
  gross: number;
} {
  let net = 0;
  let vat = 0;
  let otv = 0;
  for (const line of lines ?? []) {
    const qty = Number(line.quantity) || 0;
    const price = Number(line.unit_price) || 0;
    const vatPct = Number(line.vat_rate_percent) || 0;
    const extPct = Number(line.additional_tax_rate_percent) || 0;
    const n = qty * price;
    net += n;
    vat += n * (vatPct / 100);
    otv += n * (extPct / 100);
  }
  return { net, vat, otv, gross: net + vat + otv };
}

function receiptDateKey(iso: string | undefined): string {
  if (!iso) return '';
  const d = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

function downloadCsv(filename: string, rows: string[][]): void {
  const esc = (s: string) => `"${String(s).replace(/"/g, '""')}"`;
  const body = rows.map((row) => row.map(esc).join(',')).join('\r\n');
  const bom = '\uFEFF';
  const blob = new Blob([bom + body], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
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

function isDraftReceipt(r: PurchaseReceiptHeaderResponse): boolean {
  return String(r.status ?? '').toLowerCase() === 'draft';
}

function faturaOlusturHref(r: PurchaseReceiptHeaderResponse): string {
  const p = new URLSearchParams();
  p.set('mak', r.id);
  return `${PROCUREMENT_FATURA_YENI_HREF}?${p.toString()}`;
}

type MalKabulReceiptListViewProps = {
  embedded?: boolean;
};

export default function MalKabulReceiptListView({ embedded = false }: MalKabulReceiptListViewProps) {
  const defDr = useMemo(() => procurementDefaultDateRange(), []);
  const [receipts, setReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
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
      const [rRows, sRows] = await Promise.all([
        listPurchaseReceipts({ limit: 500 }),
        getSuppliers().catch(() => [] as PartnerResponse[]),
      ]);
      setReceipts(rRows);
      setSuppliers(sRows);
    } catch {
      setReceipts([]);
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

  const postedReceipts = useMemo(() => receipts.filter((r) => !isDraftReceipt(r)), [receipts]);

  const filtered = useMemo(() => {
    let rows = postedReceipts.filter((r) => procurementIsoDateInRange(r.receipt_date, rangeFrom, rangeTo));
    if (partnerFilter) rows = rows.filter((r) => r.partner_id === partnerFilter);
    const q = debouncedQ.toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      const doc = (r.document_no ?? '').toLowerCase();
      const sup = partnerLabel(r.partner_id, suppliers).toLowerCase();
      return doc.includes(q) || sup.includes(q) || r.id.toLowerCase().includes(q);
    });
  }, [postedReceipts, rangeFrom, rangeTo, partnerFilter, debouncedQ, suppliers]);

  const exportCsv = useCallback(() => {
    if (filtered.length === 0) return;
    setExporting(true);
    try {
      const header = ['Belge no', 'Tarih', 'Tedarikçi', 'Net', 'KDV', 'ÖTV', 'Toplam', 'PB'];
      const rows: string[][] = [header];
      for (const r of filtered) {
        const t = receiptTotalsFromLines(r.lines);
        rows.push([
          r.document_no?.trim() || r.id.slice(0, 8),
          receiptDateKey(r.receipt_date) || r.receipt_date?.slice(0, 10) || '',
          partnerLabel(r.partner_id, suppliers),
          fmtMoney(t.net),
          fmtMoney(t.vat),
          fmtMoney(t.otv),
          fmtMoney(t.gross),
          r.currency_code ?? '',
        ]);
      }
      const stamp = new Date().toISOString().slice(0, 10);
      downloadCsv(`mal-kabul-belgeleri-${stamp}.csv`, rows);
    } finally {
      setExporting(false);
    }
  }, [filtered, suppliers]);

  return (
    <div className="pr-page max-w-full">
      {!embedded ? (
        <div className="pr-page-hd">
          <div>
            <div className="pr-page-eyebrow">Satın alma</div>
            <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
              Mal kabul belge listesi
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
              Kesinleşmiş kayıtları belge tarihi aralığı, tedarikçi ve metin araması ile süzebilirsiniz. Yeni giriş için{' '}
              <Link href={PROCUREMENT_MAK_YENI_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                yeni mal kabul
              </Link>{' '}
              ekranına geçin; özet için{' '}
              <Link href={PROCUREMENT_MAK_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                MAK özet
              </Link>
              . Siparişleri{' '}
              <Link href={PROCUREMENT_SIPARIS_LISTE_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                sipariş listesinden
              </Link>{' '}
              takip edin.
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
            <Link href={PROCUREMENT_MAK_YENI_HREF} className="pr-btn pr-btn-primary">
              <Plus strokeWidth={2.2} />
              Yeni mal kabul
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
              <label htmlFor="mak-list-date-from" className="sr-only">
                Başlangıç tarihi
              </label>
              <input
                id="mak-list-date-from"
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
              <label htmlFor="mak-list-date-to" className="sr-only">
                Bitiş tarihi
              </label>
              <input
                id="mak-list-date-to"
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
              searchPlaceholder="Cari kod, unvan veya ad…"
              disabled={loading}
              loading={loading && suppliers.length === 0}
              allowEmpty
              emptyLabel="Tüm tedarikçiler"
              emptyDescription="Süzümü kaldırır; listede tüm işlenmiş belgeler (seçili tarih aralığı) kalır."
              debounceMs={120}
              searchHelp="Kod veya unvan ile listede arayın; sonuç sayısı üstte güncellenir."
              presentation="modal"
              modalTitle="Tedarikçi seçin"
              modalSubtitle="İşlenmiş mal kabul belgelerini tedarikçiye göre daraltın."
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
                placeholder="Belge no, tedarikçi veya kayıt id…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                disabled={loading}
                aria-label="Mal kabul belge listesinde arama"
                aria-describedby="pr-list-search-hint-mak"
              />
            </div>
          </div>

          <div className="pr-talep-toolbar-meta">
            <button
              type="button"
              className="pr-talep-export-btn"
              disabled={exporting || loading || filtered.length === 0}
              onClick={exportCsv}
            >
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" strokeWidth={2} />}
              {exporting ? 'Dışa aktarılıyor…' : 'Dışa aktar (CSV)'}
            </button>
            <span className="pr-talep-count-pill" aria-live="polite">
              {filtered.length} kayıt
            </span>
          </div>
        </div>

        <div id="pr-list-search-hint-mak" className="pr-talep-filters-hint">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <p>
            Henüz kesinleşmemiş belgeler bu listede yer almaz. Belge tarihi aralığı, tedarikçi ve arama kutusu
            yüklenen listeyi süzülür; arama birkaç yüz milisaniye gecikmeyle uygulanır.{' '}
            <strong className="font-semibold text-[var(--pr-ink-2)]">Dışa aktar (CSV)</strong>, o anda tabloda görünen
            satırları indirir.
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
                <th className="pr-c-amt">Net</th>
                <th className="pr-c-amt">KDV</th>
                <th className="pr-c-amt">Toplam</th>
                <th className="pr-c-branch">PB</th>
                <th className="pr-c-act text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]">
                  İşlem
                </th>
                <th className="pr-c-act text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]">
                  Fatura
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9}>
                    <div className="flex flex-col items-center gap-2 py-16 text-[var(--pr-ink-3)]">
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--pr-blue)]" />
                      Veriler yüklenmektedir…
                    </div>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9}>
                    <div className="pr-empty">
                      <p className="mb-1 font-semibold text-[var(--pr-ink)]">
                        {postedReceipts.length === 0 ? 'Kayıt bulunmuyor' : 'Eşleşen belge yok'}
                      </p>
                      <p className="text-sm">
                        {postedReceipts.length === 0
                          ? 'İşlenmiş mal kabul belgesi bulunmamaktadır.'
                          : 'Seçili tarih aralığı, tedarikçi veya arama kriterlerine uygun kayıt yok.'}
                      </p>
                      {postedReceipts.length === 0 ? (
                        <Link href={PROCUREMENT_MAK_YENI_HREF} className="pr-btn pr-btn-primary mt-4 inline-flex">
                          <Plus className="h-4 w-4" strokeWidth={2} />
                          Yeni mal kabul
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
                        <span className="pr-ref pr-mono text-[12px] font-medium text-[var(--pr-blue)]">{docLabel}</span>
                      </td>
                      <td className="pr-c-title pr-cell-title text-[12.5px] text-[var(--pr-ink-2)]">
                        {partnerLabel(r.partner_id, suppliers)}
                      </td>
                      <td className="pr-c-amt text-[12.5px] font-semibold text-[var(--pr-ink)]">{fmtMoney(t.net)}</td>
                      <td className="pr-c-amt text-[12.5px] text-[var(--pr-ink-3)]">{fmtMoney(t.vat)}</td>
                      <td className="pr-c-amt text-[12.5px] font-semibold text-[var(--pr-blue)]">{fmtMoney(t.gross)}</td>
                      <td className="pr-c-branch tabular-nums text-[12.5px] text-[var(--pr-ink-2)]">
                        {r.currency_code ?? '—'}
                      </td>
                      <td className="pr-c-act">
                        <div className="pr-act-cell">
                          <Link
                            href={procurementMakGoruntuleHref(r.id)}
                            className="pr-act-btn pr-act-btn-view"
                            title="Mal kabul formunda belgeyi aç (otomatik doldurulur)"
                            aria-label="Mal kabul formunda belgeyi görüntüle"
                          >
                            <Eye className="h-4 w-4" strokeWidth={2} aria-hidden />
                          </Link>
                        </div>
                      </td>
                      <td className="pr-c-act">
                        <div className="flex justify-end">
                          <Link
                            href={faturaOlusturHref(r)}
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

function partnerOptionSubtitle(s: PartnerResponse): string | undefined {
  const legal = s.legal_name?.trim();
  const search = s.search_name?.trim();
  if (search && legal && search !== legal) return search;
  return undefined;
}
