'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Copy,
  Eye,
  Pencil,
  RefreshCw,
  FileSpreadsheet,
  ShoppingCart,
  ReceiptText,
  Trash2,
} from 'lucide-react';
import type { AxiosError } from 'axios';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import { getPartners } from '@/features/partners/services/partnerApi';
import {
  deleteQuote,
  duplicateQuote,
  loadQuoteIndex,
  QUOTE_STATUS_LABELS,
  type QuoteStatus,
  type SavedQuoteRecord,
} from '@/features/sales/utils/quoteStorage';
import { formatMoneyTr } from '@/features/sales/utils/salesTotals';
import { computeQuoteSnapshotTotals, countQuoteLinesWithMaterial } from '@/features/sales/utils/quoteSnapshotTotals';
import {
  isInvoiceFlowRow,
  listSalesOrdersFlowSummary,
  type SalesOrderFlowSummaryItem,
} from '@/features/sales/services/salesApi';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import { SalesFlowStepsRow } from '@/features/sales/components/SalesFlowStepsRow';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

const ORDER_ACTIVE_STATUSES = 'CONFIRMED,PARTIALLY_DELIVERED,DELIVERED,PARTIALLY_INVOICED';
const QUOTE_ACTIVE_STATUSES: QuoteStatus[] = ['DRAFT', 'SENT', 'FOLLOW_UP'];

const ORDER_STATUS_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Tümü' },
  { value: 'DRAFT', label: 'Taslak' },
  { value: ORDER_ACTIVE_STATUSES, label: 'Aktif (onaylı / teslim / kısmi fatura)' },
  { value: 'CONFIRMED', label: 'Onaylı' },
  { value: 'PARTIALLY_DELIVERED', label: 'Kısmen teslim' },
  { value: 'DELIVERED', label: 'Teslim' },
  { value: 'PARTIALLY_INVOICED', label: 'Kısmen faturalı' },
  { value: 'INVOICED', label: 'Faturalı' },
  { value: 'CANCELLED', label: 'İptal' },
];

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Taslak',
  CONFIRMED: 'Onaylı',
  PARTIALLY_DELIVERED: 'Kısmen teslim',
  DELIVERED: 'Teslim',
  PARTIALLY_INVOICED: 'Kısmen faturalı',
  INVOICED: 'Faturalı',
  CANCELLED: 'İptal',
};

function todayIsoDate(): string {
  const x = new Date();
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

function partnerDisplayLabel(p: PartnerResponse): string {
  if (p.search_name?.trim()) return p.search_name.trim();
  if (p.legal_name?.trim()) return p.legal_name.trim();
  const person = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  if (person) return person;
  return p.code;
}

function quoteStatusTone(status: QuoteStatus): 'default' | 'info' | 'success' | 'warning' | 'danger' {
  switch (status) {
    case 'WON':
    case 'CONVERTED':
      return 'success';
    case 'LOST':
      return 'danger';
    case 'EXPIRED':
      return 'warning';
    case 'SENT':
    case 'FOLLOW_UP':
      return 'info';
    default:
      return 'default';
  }
}

function orderStatusTone(status: string): 'default' | 'info' | 'success' | 'warning' | 'danger' {
  switch (status) {
    case 'CONFIRMED':
      return 'info';
    case 'DELIVERED':
    case 'PARTIALLY_DELIVERED':
    case 'INVOICED':
    case 'PARTIALLY_INVOICED':
      return 'success';
    case 'CANCELLED':
      return 'danger';
    default:
      return 'warning';
  }
}

export function TeklifSiparisHubScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<'quote' | 'order' | 'invoice'>('quote');

  const [quoteRows, setQuoteRows] = useState<SavedQuoteRecord[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [quoteDeleteId, setQuoteDeleteId] = useState<string | null>(null);

  const [qStatus, setQStatus] = useState<QuoteStatus | 'ALL'>('ALL');
  const [qPartnerId, setQPartnerId] = useState('');
  const [qDateFrom, setQDateFrom] = useState('');
  const [qDateTo, setQDateTo] = useState('');
  const [qValidity, setQValidity] = useState<'all' | 'active' | 'expired'>('all');
  const [qSearch, setQSearch] = useState('');
  const [qSort, setQSort] = useState<'updated_desc' | 'updated_asc' | 'valid_asc' | 'name'>('updated_desc');

  const [flowRows, setFlowRows] = useState<SalesOrderFlowSummaryItem[]>([]);
  const [orderLoading, setOrderLoading] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [oDoc, setODoc] = useState('');
  const [oStatus, setOStatus] = useState('');
  const [oPartnerId, setOPartnerId] = useState('');
  const [oDateFrom, setODateFrom] = useState('');
  const [oDateTo, setODateTo] = useState('');
  const [oCurrency, setOCurrency] = useState('');
  const [oSearch, setOSearch] = useState('');

  const [activeOrderKpi, setActiveOrderKpi] = useState<number | null>(null);

  const refreshQuotes = useCallback(() => {
    setQuoteRows(loadQuoteIndex());
  }, []);

  useEffect(() => {
    refreshQuotes();
  }, [refreshQuotes]);

  useEffect(() => {
    void getPartners()
      .then(setPartners)
      .catch(() => setPartners([]));
  }, []);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshQuotes();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [refreshQuotes]);

  useEffect(() => {
    void listSalesOrdersFlowSummary({ status: ORDER_ACTIVE_STATUSES, limit: 500 })
      .then((r) => setActiveOrderKpi(r.length))
      .catch(() => setActiveOrderKpi(null));
  }, []);

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);
  const customers = useMemo(() => partners.filter((p) => p.roles?.is_customer), [partners]);

  const activeQuoteCount = useMemo(
    () => quoteRows.filter((r) => QUOTE_ACTIVE_STATUSES.includes(r.status)).length,
    [quoteRows],
  );

  const filteredQuotes = useMemo(() => {
    const today = todayIsoDate();
    let list = [...quoteRows];

    if (qStatus !== 'ALL') list = list.filter((r) => r.status === qStatus);
    if (qPartnerId) list = list.filter((r) => r.snapshot.partner_id === qPartnerId);

    if (qDateFrom) {
      const from = new Date(qDateFrom).getTime();
      list = list.filter((r) => new Date(r.updated_at).getTime() >= from);
    }
    if (qDateTo) {
      const to = new Date(qDateTo);
      to.setHours(23, 59, 59, 999);
      list = list.filter((r) => new Date(r.updated_at).getTime() <= to.getTime());
    }

    if (qValidity !== 'all') {
      list = list.filter((r) => {
        const v = r.snapshot.quote_valid_until?.trim() ?? '';
        if (!v) return qValidity === 'active';
        if (qValidity === 'expired') return v < today;
        return v >= today;
      });
    }

    const q = qSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((r) => {
        const part = r.snapshot.partner_id ? partnerById.get(r.snapshot.partner_id) : undefined;
        const cari = `${part?.code ?? ''} ${part ? partnerDisplayLabel(part) : ''}`.toLowerCase();
        const hay = `${r.name} ${r.quote_no ?? ''} ${r.snapshot.document_no ?? ''} ${cari}`.toLowerCase();
        return hay.includes(q);
      });
    }

    list.sort((a, b) => {
      if (qSort === 'name') return a.name.localeCompare(b.name, 'tr');
      if (qSort === 'valid_asc') {
        const va = a.snapshot.quote_valid_until || '9999-12-31';
        const vb = b.snapshot.quote_valid_until || '9999-12-31';
        return va.localeCompare(vb);
      }
      const ta = new Date(a.updated_at).getTime();
      const tb = new Date(b.updated_at).getTime();
      return qSort === 'updated_asc' ? ta - tb : tb - ta;
    });

    return list;
  }, [quoteRows, qStatus, qPartnerId, qDateFrom, qDateTo, qValidity, qSearch, qSort, partnerById]);

  const loadOrders = useCallback(async () => {
    setOrderLoading(true);
    setOrderError('');
    try {
      const rows = await listSalesOrdersFlowSummary({
        skip: 0,
        limit: 200,
        status: oStatus || undefined,
        partner_id: oPartnerId || undefined,
        order_date_from: oDateFrom || undefined,
        order_date_to: oDateTo || undefined,
        document_no: oDoc.trim() || undefined,
        currency_code: oCurrency.trim().toUpperCase() || undefined,
      });
      setFlowRows(rows);
    } catch (e) {
      setOrderError(getAxiosErrorMessage(e as AxiosError));
      setFlowRows([]);
    } finally {
      setOrderLoading(false);
    }
  }, [oStatus, oPartnerId, oDateFrom, oDateTo, oDoc, oCurrency]);

  useEffect(() => {
    if (tab === 'order' || tab === 'invoice') void loadOrders();
  }, [tab, loadOrders]);

  const searchedFlowRows = useMemo(() => {
    const q = oSearch.trim().toLowerCase();
    if (!q) return flowRows;
    return flowRows.filter((r) => {
      const part = partnerById.get(r.partner_id);
      const cari = `${part?.code ?? ''} ${part ? partnerDisplayLabel(part) : ''}`.toLowerCase();
      const hay = `${r.document_no ?? ''} ${r.reference_no ?? ''} ${r.quote_reference ?? ''} ${cari}`.toLowerCase();
      return hay.includes(q);
    });
  }, [flowRows, oSearch, partnerById]);

  const filteredOrders = useMemo(() => searchedFlowRows, [searchedFlowRows]);
  const filteredInvoices = useMemo(
    () => searchedFlowRows.filter((row) => isInvoiceFlowRow(row)),
    [searchedFlowRows],
  );

  const clearQuoteFilters = () => {
    setQStatus('ALL');
    setQPartnerId('');
    setQDateFrom('');
    setQDateTo('');
    setQValidity('all');
    setQSearch('');
    setQSort('updated_desc');
  };

  const clearOrderFilters = () => {
    setODoc('');
    setOStatus('');
    setOPartnerId('');
    setODateFrom('');
    setODateTo('');
    setOCurrency('');
    setOSearch('');
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/dashboard/sales"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-white text-text-body shadow-sm transition hover:bg-primary-soft hover:text-primary"
            aria-label="Geri"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-2xl font-semibold text-text-heading">Belge listesi</h1>
            <p className="mt-1 max-w-2xl text-sm text-text-muted">
              Teklifler tarayıcıda saklanır; siparişler ve süreç akışı sunucudan gelir. Filtreleyin, akışı satırda izleyin.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="primary"
            className="rounded-xl"
            onClick={() => router.push('/dashboard/sales/teklif')}
          >
            <FileSpreadsheet className="h-4 w-4" />
            Yeni teklif
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="rounded-xl"
            onClick={() => router.push('/dashboard/sales/siparis')}
          >
            <ShoppingCart className="h-4 w-4" />
            Yeni sipariş
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Card className="rounded-2xl border-border bg-gradient-to-br from-primary-soft/90 to-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Aktif teklif</p>
          <p className="mt-1 text-3xl font-bold tabular-nums text-primary">{activeQuoteCount}</p>
          <p className="mt-1 text-xs text-text-muted">Taslak, gönderildi veya takipte (tüm kayıtlar)</p>
        </Card>
        <Card className="rounded-2xl border-border bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Aktif sipariş</p>
          <p className="mt-1 text-3xl font-bold tabular-nums text-text-heading">
            {activeOrderKpi === null ? '—' : activeOrderKpi}
          </p>
          <p className="mt-1 text-xs text-text-muted">Onaylı / teslim / kısmi fatura (API, en fazla 500 kayıt)</p>
        </Card>
        <Card className="rounded-2xl border-border bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Liste</p>
          <p className="mt-1 text-3xl font-bold tabular-nums text-text-heading">
            {tab === 'quote' ? filteredQuotes.length : tab === 'order' ? filteredOrders.length : filteredInvoices.length}
          </p>
          <p className="mt-1 text-xs text-text-muted">Seçili sekmeye göre filtrelenmiş satır sayısı</p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2 rounded-2xl border border-border bg-white/90 p-1.5 shadow-sm">
        <button
          type="button"
          onClick={() => setTab('quote')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition min-w-[140px]',
            tab === 'quote' ? 'bg-primary text-white shadow-sm' : 'text-text-body hover:bg-slate-50',
          )}
        >
          <FileSpreadsheet className="h-4 w-4" />
          Teklif
        </button>
        <button
          type="button"
          onClick={() => setTab('order')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition min-w-[140px]',
            tab === 'order' ? 'bg-primary text-white shadow-sm' : 'text-text-body hover:bg-slate-50',
          )}
        >
          <ShoppingCart className="h-4 w-4" />
          Sipariş
        </button>
        <button
          type="button"
          onClick={() => setTab('invoice')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition min-w-[140px]',
            tab === 'invoice' ? 'bg-primary text-white shadow-sm' : 'text-text-body hover:bg-slate-50',
          )}
        >
          <ReceiptText className="h-4 w-4" />
          Fatura
        </button>
      </div>

      {tab === 'quote' ? (
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <div className="border-b border-border bg-slate-50/80 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-text-muted">Teklif filtreleri</span>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="ghost" className="text-xs" onClick={clearQuoteFilters}>
                  Temizle
                </Button>
              </div>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <label className="text-xs font-medium text-text-muted">
                Durum
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={qStatus}
                  onChange={(e) => setQStatus(e.target.value as QuoteStatus | 'ALL')}
                >
                  <option value="ALL">Tümü</option>
                  {(Object.keys(QUOTE_STATUS_LABELS) as QuoteStatus[]).map((k) => (
                    <option key={k} value={k}>
                      {QUOTE_STATUS_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Cari
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={qPartnerId}
                  onChange={(e) => setQPartnerId(e.target.value)}
                >
                  <option value="">Tümü</option>
                  {customers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {partnerDisplayLabel(p)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Güncelleme başlangıç
                <Input
                  type="date"
                  className="mt-1 rounded-xl"
                  value={qDateFrom}
                  onChange={(e) => setQDateFrom(e.target.value)}
                />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Güncelleme bitiş
                <Input
                  type="date"
                  className="mt-1 rounded-xl"
                  value={qDateTo}
                  onChange={(e) => setQDateTo(e.target.value)}
                />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Geçerlilik
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={qValidity}
                  onChange={(e) => setQValidity(e.target.value as 'all' | 'active' | 'expired')}
                >
                  <option value="all">Tümü</option>
                  <option value="active">Geçerli / süresiz</option>
                  <option value="expired">Süresi dolmuş (tarih)</option>
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Sırala
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={qSort}
                  onChange={(e) => setQSort(e.target.value as typeof qSort)}
                >
                  <option value="updated_desc">Güncelleme (yeni)</option>
                  <option value="updated_asc">Güncelleme (eski)</option>
                  <option value="valid_asc">Geçerlilik tarihi</option>
                  <option value="name">Ad (A-Z)</option>
                </select>
              </label>
              <div className="sm:col-span-2 lg:col-span-3 xl:col-span-6">
                <label className="text-xs font-medium text-text-muted">Ara (ad, no, cari)</label>
                <Input
                  className="mt-1 rounded-xl"
                  placeholder="Metin ara…"
                  value={qSearch}
                  onChange={(e) => setQSearch(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1280px] border-separate border-spacing-0 text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="whitespace-nowrap px-3 py-3 pl-4">Güncellendi</th>
                  <th className="min-w-[140px] px-2 py-3">Teklif</th>
                  <th className="whitespace-nowrap px-2 py-3">No</th>
                  <th className="whitespace-nowrap px-2 py-3">Sürüm</th>
                  <th className="min-w-[180px] px-2 py-3">Cari</th>
                  <th className="whitespace-nowrap px-2 py-3">PB</th>
                  <th className="whitespace-nowrap px-2 py-3 text-right">Kalem</th>
                  <th className="whitespace-nowrap px-2 py-3 text-right">Net (hariç)</th>
                  <th className="whitespace-nowrap px-2 py-3 text-right">ÖTV</th>
                  <th className="whitespace-nowrap px-2 py-3 text-right">KDV</th>
                  <th className="min-w-[100px] whitespace-nowrap px-2 py-3 text-right">Genel toplam</th>
                  <th className="whitespace-nowrap px-2 py-3">Geçerlilik</th>
                  <th className="whitespace-nowrap px-2 py-3">Durum</th>
                  <th className="w-[1%] min-w-[280px] whitespace-nowrap px-3 py-3 pr-4 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {filteredQuotes.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="px-6 py-14 text-center text-sm text-text-muted">
                      Kayıt yok.{' '}
                      <Link className="font-semibold text-primary underline" href="/dashboard/sales/teklif">
                        Yeni teklif
                      </Link>{' '}
                      oluşturun veya filtreleri temizleyin.
                    </td>
                  </tr>
                ) : (
                  filteredQuotes.map((r) => {
                    const part = r.snapshot.partner_id ? partnerById.get(r.snapshot.partner_id) : undefined;
                    const cariName = part
                      ? partnerDisplayLabel(part)
                      : r.snapshot.partner_id
                        ? 'Bilinmeyen cari'
                        : '—';
                    const cariCode = part?.code?.trim() || (r.snapshot.partner_id ? r.snapshot.partner_id.slice(0, 8) : '');
                    const cariTitle = [cariName, cariCode && `Kod: ${cariCode}`].filter(Boolean).join(' · ');
                    const quoteNo = r.quote_no?.trim() || r.snapshot.document_no?.trim() || '—';
                    const d = new Date(r.updated_at);
                    const validUntil = r.snapshot.quote_valid_until?.trim() || '';
                    const todayIso = todayIsoDate();
                    const validityExpired = Boolean(validUntil && validUntil < todayIso);
                    const rootId = r.parent_quote_id ?? r.id;
                    const chainLen = quoteRows.filter((x) => x.id === rootId || x.parent_quote_id === rootId).length;
                    const cur = (r.snapshot.currency || 'TRY').toUpperCase();
                    const lineCount = countQuoteLinesWithMaterial(r.snapshot);
                    const totals = computeQuoteSnapshotTotals(r.snapshot);
                    const actionBtnClass =
                      'inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition-colors';
                    return (
                      <tr key={r.id} className="border-b border-border/80 align-top transition-colors hover:bg-primary-soft/40">
                        <td className="whitespace-nowrap px-3 py-3 pl-4 text-xs text-text-muted">
                          {d.toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}
                        </td>
                        <td className="max-w-[200px] px-2 py-3 font-medium text-text-heading">
                          <span className="line-clamp-2" title={r.name}>
                            {r.name}
                          </span>
                        </td>
                        <td className="px-2 py-3 font-mono text-xs text-text-body">{quoteNo}</td>
                        <td className="whitespace-nowrap px-2 py-3 text-xs">
                          <span className="font-mono font-semibold text-primary">v{r.version ?? 1}</span>
                          {chainLen > 1 ? (
                            <span className="ml-1 text-[10px] text-text-muted" title="Aynı köke bağlı sürümler">
                              ({chainLen})
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2 py-3">
                          <div className="max-w-[200px]">
                            <div
                              className="truncate text-sm font-medium text-text-heading"
                              title={cariTitle}
                            >
                              {cariName}
                            </div>
                            {cariCode ? (
                              <div
                                className="truncate text-[11px] font-mono text-text-muted"
                                title={cariCode}
                              >
                                {cariCode}
                              </div>
                            ) : null}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-xs font-semibold text-text-body">
                          {cur}
                        </td>
                        <td className="px-2 py-3 text-right text-xs font-medium tabular-nums text-text-body">
                          {lineCount}
                        </td>
                        <td className="px-2 py-3 text-right text-xs tabular-nums text-text-body">
                          {lineCount > 0 ? formatMoneyTr(totals.netExAfterHeader, cur) : '—'}
                        </td>
                        <td className="px-2 py-3 text-right text-xs tabular-nums text-text-body">
                          {lineCount > 0 ? formatMoneyTr(totals.otvTotal, cur) : '—'}
                        </td>
                        <td className="px-2 py-3 text-right text-xs tabular-nums text-text-body">
                          {lineCount > 0 ? formatMoneyTr(totals.vatTotal, cur) : '—'}
                        </td>
                        <td className="px-2 py-3 text-right text-sm font-semibold tabular-nums text-text-heading">
                          {lineCount > 0 ? formatMoneyTr(totals.grandIncVat, cur) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-xs">
                          {validUntil ? (
                            <span className={validityExpired ? 'font-semibold text-error' : 'text-text-body'}>
                              {validUntil}
                              {validityExpired ? (
                                <span className="ml-1.5 inline-flex rounded-md bg-error/10 px-1.5 py-0.5 text-[10px] font-bold text-error">
                                  Süresi doldu
                                </span>
                              ) : null}
                            </span>
                          ) : (
                            <span className="text-text-muted">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-3">
                          <StatusPill label={QUOTE_STATUS_LABELS[r.status]} tone={quoteStatusTone(r.status)} />
                        </td>
                        <td className="px-3 py-2.5 pr-4 text-right">
                          <div
                            className="ml-auto flex w-full max-w-[400px] flex-col items-stretch justify-end gap-1.5 sm:ml-0 sm:inline-flex sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end"
                            role="group"
                            aria-label="Teklif işlemleri"
                          >
                            <Link
                              href={`/dashboard/sales/teklif?id=${encodeURIComponent(r.id)}&mode=view`}
                              className={cn(
                                actionBtnClass,
                                'border border-border bg-white text-text-body shadow-sm hover:bg-slate-50',
                              )}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Görüntüle
                            </Link>
                            {r.status !== 'CONVERTED' ? (
                              <Link
                                href={`/dashboard/sales/teklif?id=${encodeURIComponent(r.id)}`}
                                className={cn(
                                  actionBtnClass,
                                  'border border-primary/25 bg-primary-soft text-primary hover:bg-primary-soft/80',
                                )}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Düzenle
                              </Link>
                            ) : null}
                            {QUOTE_ACTIVE_STATUSES.includes(r.status) && !validityExpired ? (
                              <Link
                                href={`/dashboard/sales/siparis?quoteId=${encodeURIComponent(r.id)}`}
                                className={cn(
                                  actionBtnClass,
                                  'border border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100',
                                )}
                              >
                                <ShoppingCart className="h-3.5 w-3.5" />
                                Siparişe dön
                              </Link>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                const copied = duplicateQuote(r.id);
                                if (copied) {
                                  refreshQuotes();
                                  router.push(`/dashboard/sales/teklif?id=${encodeURIComponent(copied.id)}`);
                                }
                              }}
                              className={cn(actionBtnClass, 'border border-border bg-white text-text-body hover:bg-slate-50')}
                              title="Teklifi kopyala"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              Kopyala
                            </button>
                            {r.status !== 'CONVERTED' ? (
                              <button
                                type="button"
                                onClick={() => setQuoteDeleteId(r.id)}
                                className={cn(
                                  actionBtnClass,
                                  'border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100',
                                )}
                                title="Teklifi sil"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Sil
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <div className="border-b border-border bg-slate-50/80 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-text-muted">
                {tab === 'order' ? 'Sipariş filtreleri' : 'Fatura filtreleri'}
              </span>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-xl text-xs"
                  onClick={() => {
                    setOStatus(ORDER_ACTIVE_STATUSES);
                  }}
                >
                  Aktif siparişler
                </Button>
                <Button type="button" variant="ghost" className="text-xs" onClick={clearOrderFilters}>
                  Temizle
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-xl text-xs"
                  disabled={orderLoading}
                  onClick={() => void loadOrders()}
                >
                  <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', orderLoading && 'animate-spin')} />
                  Yenile
                </Button>
              </div>
            </div>
            {orderError ? (
              <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {orderError}
              </p>
            ) : null}
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <label className="text-xs font-medium text-text-muted">
                Belge no
                <Input className="mt-1 rounded-xl" value={oDoc} onChange={(e) => setODoc(e.target.value)} placeholder="İçerir…" />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Durum
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={oStatus}
                  onChange={(e) => setOStatus(e.target.value)}
                >
                  {ORDER_STATUS_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value || 'all'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Müşteri
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={oPartnerId}
                  onChange={(e) => setOPartnerId(e.target.value)}
                >
                  <option value="">Tümü</option>
                  {customers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {partnerDisplayLabel(p)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Sipariş tarihi (başlangıç)
                <Input type="date" className="mt-1 rounded-xl" value={oDateFrom} onChange={(e) => setODateFrom(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Sipariş tarihi (bitiş)
                <Input type="date" className="mt-1 rounded-xl" value={oDateTo} onChange={(e) => setODateTo(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Para birimi
                <Input
                  className="mt-1 rounded-xl uppercase"
                  value={oCurrency}
                  onChange={(e) => setOCurrency(e.target.value)}
                  placeholder="TRY"
                  maxLength={3}
                />
              </label>
              <div className="sm:col-span-2 lg:col-span-3 xl:col-span-6 flex flex-wrap items-end gap-2">
                <div className="min-w-[200px] flex-1">
                  <label className="text-xs font-medium text-text-muted">Ara (no, referans, teklif ref, cari)</label>
                  <Input className="mt-1 rounded-xl" value={oSearch} onChange={(e) => setOSearch(e.target.value)} placeholder="İstemci tarafı süzme…" />
                </div>
                <Button type="button" variant="primary" className="rounded-xl" disabled={orderLoading} onClick={() => void loadOrders()}>
                  Filtrele
                </Button>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="px-4 py-3">Sipariş</th>
                  <th className="px-4 py-3">Tarih</th>
                  <th className="px-4 py-3">Cari</th>
                  <th className="px-4 py-3">Durum</th>
                  <th className="px-4 py-3 min-w-[280px]">Süreç akışı</th>
                  {tab === 'invoice' ? <th className="px-4 py-3">Fatura</th> : null}
                  <th className="px-4 py-3 w-[220px]">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {orderLoading && flowRows.length === 0 ? (
                  <tr>
                    <td colSpan={tab === 'invoice' ? 7 : 6} className="px-6 py-12 text-center text-sm text-text-muted">
                      Yükleniyor…
                    </td>
                  </tr>
                ) : (tab === 'invoice' ? filteredInvoices.length : filteredOrders.length) === 0 ? (
                  <tr>
                    <td colSpan={tab === 'invoice' ? 7 : 6} className="px-6 py-14 text-center text-sm text-text-muted">
                      {tab === 'invoice'
                        ? 'Fatura akışına düşen kayıt yok veya filtre sonucu boş.'
                        : 'Kayıt yok veya filtre sonucu boş. Filtreleri temizleyip yenileyin.'}
                    </td>
                  </tr>
                ) : (
                  (tab === 'invoice' ? filteredInvoices : filteredOrders).map((r) => {
                    const part = partnerById.get(r.partner_id);
                    const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : r.partner_id.slice(0, 8);
                    const stLabel = STATUS_LABELS[r.status] ?? r.status;
                    const hasPostedInvoice = r.posted_invoice_count > 0 || r.fatura_step === 'done';
                    return (
                      <tr key={r.id} className="border-b border-border/80 transition-colors hover:bg-primary-soft/35">
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-semibold text-text-heading">{r.document_no ?? '—'}</div>
                          {r.quote_reference ? (
                            <div className="mt-0.5 text-[11px] text-text-muted">Teklif: {r.quote_reference}</div>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted">{r.order_date}</td>
                        <td className="max-w-[200px] truncate px-4 py-3 text-xs text-text-body" title={cari}>
                          {cari}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <StatusPill label={stLabel} tone={orderStatusTone(r.status)} />
                        </td>
                        <td className="px-4 py-3 align-top">
                          <SalesFlowStepsRow row={r} />
                        </td>
                        {tab === 'invoice' ? (
                          <td className="px-4 py-3 text-xs text-text-muted">
                            <div>Kesilen: {r.posted_invoice_count}</div>
                            <div>{r.e_invoice_status ? `e-Fatura: ${r.e_invoice_status}` : 'e-Fatura: —'}</div>
                          </td>
                        ) : null}
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {tab === 'invoice' ? (
                              <Link
                                href={`/dashboard/sales/fatura?orderId=${encodeURIComponent(r.id)}`}
                                className="inline-flex rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft"
                              >
                                Fatura görüntüle
                              </Link>
                            ) : (
                              <>
                                <Link
                                  href={`/dashboard/sales/siparis?id=${encodeURIComponent(r.id)}`}
                                  className="inline-flex rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft"
                                >
                                  Siparişe git
                                </Link>
                                {!hasPostedInvoice ? (
                                  <Link
                                    href={`/dashboard/sales/fatura?orderId=${encodeURIComponent(r.id)}`}
                                    className="inline-flex rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 shadow-sm hover:bg-emerald-100"
                                  >
                                    Faturaya aktar
                                  </Link>
                                ) : null}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={quoteDeleteId != null}
        title="Teklifi sil"
        description="Bu teklif listeden kaldırılacak. Siparişe dönüşmemiş teklifler silinebilir. Emin misiniz?"
        confirmLabel="Sil"
        cancelLabel="Vazgeç"
        tone="danger"
        onConfirm={() => {
          if (quoteDeleteId) {
            deleteQuote(quoteDeleteId);
            refreshQuotes();
          }
          setQuoteDeleteId(null);
        }}
        onClose={() => setQuoteDeleteId(null)}
      />
    </div>
  );
}
