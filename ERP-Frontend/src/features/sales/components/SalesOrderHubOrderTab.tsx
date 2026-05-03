'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MoreVertical, Pencil, RefreshCw, RotateCcw, ShoppingCart, Trash2 } from 'lucide-react';

import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { SalesFlowStepsRow } from '@/features/sales/components/SalesFlowStepsRow';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import type { SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';
import { salesOrderFlowRowDeletable } from '@/features/sales/utils/salesOrderFlowDeletable';
import { ORDER_ACTIVE_STATUSES, ORDER_STATUS_FILTER_OPTIONS } from '@/features/sales/utils/salesHubOrderConstants';
import { hubOrderRowEditable } from '@/features/sales/utils/salesHubOrderRow';
import { formatMoneyTr } from '@/features/sales/utils/salesTotals';
import type { PartnerResponse } from '@/types';
import { cn } from '@/utils/cn';

const PAGE_SIZE = 12;

type LoadOrdersOverrides = Partial<{
  status: string;
  partner_id: string;
  order_date_from: string;
  order_date_to: string;
  document_no: string;
  currency_code: string;
}>;

function todayIsoDate(): string {
  const x = new Date();
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

function formatTrDateCompact(iso: string | null | undefined): string {
  if (!iso?.trim()) return '—';
  const s = iso.trim().slice(0, 10);
  const [y, m, d] = s.split('-');
  if (!y || !m || !d) return iso;
  return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
}

function daysFromTodayToIso(dueIso: string): number {
  const t = new Date(todayIsoDate() + 'T12:00:00').getTime();
  const d = new Date(dueIso.slice(0, 10) + 'T12:00:00').getTime();
  return Math.round((d - t) / 86400000);
}

function parseFlowGrandTotal(row: SalesOrderFlowSummaryItem): number | null {
  const v = row.grand_total_inc_vat;
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export type SalesOrderHubOrderTabProps = {
  filteredOrders: SalesOrderFlowSummaryItem[];
  orderLoading: boolean;
  orderError: string;
  loadOrders: (overrides?: LoadOrdersOverrides) => void | Promise<void>;
  clearOrderFilters: () => void;
  customers: PartnerResponse[];
  partnerById: Map<string, PartnerResponse>;
  partnerDisplayLabel: (p: PartnerResponse) => string;
  oDoc: string;
  setODoc: (v: string) => void;
  oStatus: string;
  setOStatus: (v: string) => void;
  oPartnerId: string;
  setOPartnerId: (v: string) => void;
  oDateFrom: string;
  setODateFrom: (v: string) => void;
  oDateTo: string;
  setODateTo: (v: string) => void;
  oCurrency: string;
  setOCurrency: (v: string) => void;
  oSearch: string;
  setOSearch: (v: string) => void;
  orderReturnHref: string;
  selectedFlowId: string | null;
  setSelectedFlowId: (id: string | null) => void;
  setOrderDeleteId: (id: string | null) => void;
  statusLabels: Record<string, string>;
  orderStatusTone: (status: string) => 'default' | 'info' | 'success' | 'warning' | 'danger';
};

export function SalesOrderHubOrderTab({
  filteredOrders,
  orderLoading,
  orderError,
  loadOrders,
  clearOrderFilters,
  customers,
  partnerById,
  partnerDisplayLabel,
  oDoc,
  setODoc,
  oStatus,
  setOStatus,
  oPartnerId,
  setOPartnerId,
  oDateFrom,
  setODateFrom,
  oDateTo,
  setODateTo,
  oCurrency,
  setOCurrency,
  oSearch,
  setOSearch,
  orderReturnHref,
  selectedFlowId,
  setSelectedFlowId,
  setOrderDeleteId,
  statusLabels,
  orderStatusTone,
}: SalesOrderHubOrderTabProps) {
  const router = useRouter();
  const [orderPage, setOrderPage] = useState(1);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const pagedRows = useMemo(() => {
    const start = (orderPage - 1) * PAGE_SIZE;
    return filteredOrders.slice(start, start + PAGE_SIZE);
  }, [filteredOrders, orderPage]);

  useEffect(() => {
    if (orderPage > totalPages) setOrderPage(totalPages);
  }, [orderPage, totalPages]);

  useEffect(() => {
    if (!menuOpenId) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpenId(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpenId]);

  const applyQuick = useCallback(
    (key: 'active' | 'all' | 'invoiced') => {
      const status = key === 'active' ? ORDER_ACTIVE_STATUSES : key === 'all' ? '' : 'INVOICED';
      setOStatus(status);
      void loadOrders({ status });
    },
    [loadOrders, setOStatus],
  );

  const quickChipActive = useMemo(() => {
    if (oStatus === ORDER_ACTIVE_STATUSES) return 'active' as const;
    if (oStatus === '') return 'all' as const;
    if (oStatus === 'INVOICED') return 'invoiced' as const;
    return 'custom' as const;
  }, [oStatus]);

  const returnCount = useMemo(
    () => filteredOrders.filter((r) => (r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN').length,
    [filteredOrders],
  );
  const normalCount = filteredOrders.length - returnCount;

  const pageButtons = useMemo(() => {
    const windowSize = 3;
    let start = Math.max(1, orderPage - 1);
    let end = Math.min(totalPages, start + windowSize - 1);
    if (end - start + 1 < windowSize) start = Math.max(1, end - windowSize + 1);
    const out: number[] = [];
    for (let i = start; i <= end; i += 1) out.push(i);
    return out;
  }, [orderPage, totalPages]);

  return (
    <div className="overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
        <div className="text-[13px] font-bold text-[var(--text-heading)]">Sipariş Listesi</div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            className="h-[34px] rounded-lg px-3.5 text-xs font-semibold"
            disabled={orderLoading}
            onClick={() => void loadOrders()}
          >
            <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', orderLoading && 'animate-spin')} />
            Yenile
          </Button>
          <button
            type="button"
            onClick={() => router.push('/dashboard/sales/siparis?newReturn=1')}
            className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border-[1.5px] border-[var(--teal-bd)] bg-[var(--teal-lt)] px-3.5 text-xs font-semibold text-[var(--teal)] transition hover:brightness-[0.97]"
          >
            <RotateCcw className="h-4 w-4" />
            İade siparişi
          </button>
          <Button
            type="button"
            variant="primary"
            className="h-[34px] rounded-lg px-3.5 text-xs font-semibold"
            onClick={() => router.push('/dashboard/sales/siparis')}
          >
            <ShoppingCart className="h-4 w-4" />
            Sipariş yarat
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-3 border-b border-[var(--border)] bg-[var(--bg)] px-4 py-3">
        {orderError ? (
          <p className="rounded-lg border border-error/25 bg-error/5 px-3 py-2 text-xs text-error">{orderError}</p>
        ) : null}
        <div className="flex flex-wrap items-end gap-2.5 gap-y-3">
          <div className="flex min-w-[100px] flex-col gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Belge no</span>
            <Input
              className="h-[34px] rounded-lg border-[1.5px] text-[13px]"
              value={oDoc}
              onChange={(e) => setODoc(e.target.value)}
              placeholder="İçerir…"
            />
          </div>
          <div className="flex min-w-[130px] flex-col gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Durum</span>
            <select
              className="h-[34px] w-full min-w-[130px] rounded-lg border-[1.5px] border-[var(--border)] bg-white px-2.5 text-[13px] text-[var(--text-heading)] outline-none focus:border-[var(--brand)]"
              value={oStatus}
              onChange={(e) => setOStatus(e.target.value)}
            >
              {ORDER_STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value || 'all'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-[140px] flex-col gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Müşteri</span>
            <select
              className="h-[34px] w-full min-w-[140px] rounded-lg border-[1.5px] border-[var(--border)] bg-white px-2.5 text-[13px] text-[var(--text-heading)] outline-none focus:border-[var(--brand)]"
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
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
              Tarih (başlangıç)
            </span>
            <Input type="date" className="h-[34px] rounded-lg border-[1.5px] text-[13px]" value={oDateFrom} onChange={(e) => setODateFrom(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Tarih (bitiş)</span>
            <Input type="date" className="h-[34px] rounded-lg border-[1.5px] text-[13px]" value={oDateTo} onChange={(e) => setODateTo(e.target.value)} />
          </div>
          <div className="flex min-w-[80px] flex-col gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Para birimi</span>
            <Input
              className="h-[34px] rounded-lg border-[1.5px] text-[13px] uppercase"
              value={oCurrency}
              onChange={(e) => setOCurrency(e.target.value)}
              placeholder="TRY"
              maxLength={3}
            />
          </div>
          <div className="min-w-[180px] flex-1 flex-col gap-1 sm:min-w-[220px]">
            <span className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
              Ara (no, referans, teklif ref, cari)
            </span>
            <Input
              className="h-[34px] rounded-lg border-[1.5px] text-[13px]"
              value={oSearch}
              onChange={(e) => setOSearch(e.target.value)}
              placeholder="İstemci tarafı süzme…"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => applyQuick('active')}
            className={cn(
              'h-[34px] rounded-lg border-[1.5px] px-2.5 text-xs font-semibold transition',
              quickChipActive === 'active'
                ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                : 'border-[var(--border)] bg-white text-[var(--text-body)] hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]',
            )}
          >
            Aktif siparişler
          </button>
          <button
            type="button"
            onClick={() => applyQuick('all')}
            className={cn(
              'h-[34px] rounded-lg border-[1.5px] px-2.5 text-xs font-semibold transition',
              quickChipActive === 'all'
                ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                : 'border-[var(--border)] bg-white text-[var(--text-body)] hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]',
            )}
          >
            Tümü
          </button>
          <button
            type="button"
            onClick={() => applyQuick('invoiced')}
            className={cn(
              'h-[34px] rounded-lg border-[1.5px] px-2.5 text-xs font-semibold transition',
              quickChipActive === 'invoiced'
                ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                : 'border-[var(--border)] bg-white text-[var(--text-body)] hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]',
            )}
          >
            Faturalılar
          </button>
          <Button type="button" variant="secondary" className="h-[34px] rounded-lg text-xs" onClick={() => clearOrderFilters()}>
            Temizle
          </Button>
          <Button type="button" variant="primary" className="h-[34px] rounded-lg text-xs" disabled={orderLoading} onClick={() => void loadOrders()}>
            Filtrele
          </Button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1100px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b-[1.5px] border-[var(--border)] bg-[var(--bg)] text-[10.5px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
              <th className="sticky top-0 z-[1] whitespace-nowrap px-3.5 py-2.5">Sipariş</th>
              <th className="sticky top-0 z-[1] whitespace-nowrap px-3.5 py-2.5">Tarih / Termin</th>
              <th className="sticky top-0 z-[1] px-3.5 py-2.5">Cari</th>
              <th className="sticky top-0 z-[1] whitespace-nowrap px-3.5 py-2.5 text-right">Tutar</th>
              <th className="sticky top-0 z-[1] whitespace-nowrap px-3.5 py-2.5">Durum</th>
              <th className="sticky top-0 z-[1] min-w-[340px] px-3.5 py-2.5">Süreç akışı</th>
              <th className="sticky top-0 z-[1] w-[120px] whitespace-nowrap px-3.5 py-2.5 text-right">İşlem</th>
            </tr>
          </thead>
          <tbody>
            {orderLoading && filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-12 text-center text-sm text-[var(--text-muted)]">
                  Yükleniyor…
                </td>
              </tr>
            ) : filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-14 text-center text-sm text-[var(--text-muted)]">
                  Kayıt yok veya filtre sonucu boş. Filtreleri temizleyip yenileyin.
                </td>
              </tr>
            ) : (
              pagedRows.map((r) => {
                const part = partnerById.get(r.partner_id);
                const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : r.partner_id.slice(0, 8);
                const partnerCode = part?.code ?? '—';
                const stLabel = statusLabels[r.status] ?? r.status;
                const isReturnListRow = (r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN';
                const hasPostedInvoice = r.posted_invoice_count > 0 || r.fatura_step === 'done';
                const pol = (r.delivery_note_policy || 'REQUIRED').trim().toUpperCase();
                const isIrsaliyePolicy = pol === 'REQUIRED';
                const isDirectInvoicePolicy = pol === 'NOT_USED';
                const orderFullyDelivered = r.teslimat_step === 'done' || r.delivery_ratio >= 0.999;
                const showTeslimatAktarLink =
                  !isReturnListRow &&
                  !hasPostedInvoice &&
                  isIrsaliyePolicy &&
                  r.status !== 'CANCELLED' &&
                  !orderFullyDelivered;
                const showFaturayaAktar =
                  !isReturnListRow && !hasPostedInvoice && isDirectInvoicePolicy && r.status !== 'CANCELLED';

                const dueRaw = r.due_date?.trim() ? r.due_date.trim().slice(0, 10) : '';
                let terminClass = 'text-[var(--text-muted)]';
                let terminLine = `Termin: ${dueRaw ? formatTrDateCompact(dueRaw) : '—'}`;
                if (dueRaw && r.status !== 'CANCELLED' && r.status !== 'INVOICED') {
                  const days = daysFromTodayToIso(dueRaw);
                  if (days < 0) terminClass = 'font-semibold text-red-600';
                  else if (days >= 0 && days <= 3) {
                    terminClass = 'font-semibold text-amber-700';
                    terminLine = `⚠ Termin: ${formatTrDateCompact(dueRaw)}`;
                  }
                }

                const grand = parseFlowGrandTotal(r);
                const currency = (r.currency_code || 'TRY').toUpperCase();

                const editable = hubOrderRowEditable(r);
                const deletable = salesOrderFlowRowDeletable(r);
                const menuOpen = menuOpenId === r.id;
                const hasMenuExtras =
                  editable || showTeslimatAktarLink || showFaturayaAktar || deletable;

                return (
                  <tr
                    key={r.id}
                    className={cn(
                      'cursor-pointer border-b border-[var(--border)] transition-colors hover:bg-primary-soft/35',
                      isReturnListRow && 'hover:bg-teal-50/50',
                      selectedFlowId === r.id && 'bg-primary-soft/55',
                    )}
                    onClick={() => setSelectedFlowId(r.id)}
                  >
                    <td className="align-top px-3.5 py-3">
                      <div className="font-mono text-[13px] font-bold text-[var(--text-heading)]">{r.document_no ?? '—'}</div>
                      {isReturnListRow ? (
                        <div className="mt-1">
                          <span className="inline-flex rounded-md border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--teal)]">
                            İade siparişi
                          </span>
                        </div>
                      ) : (
                        <div className="mt-1">
                          <span className="inline-flex rounded-md border border-[var(--brand-mid)] bg-[var(--brand-lt)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--brand)]">
                            Sipariş
                          </span>
                        </div>
                      )}
                      {isReturnListRow ? (
                        <div className="mt-1 text-[10.5px] text-[var(--text-muted)]">
                          Ref: {r.source_invoice_id ? `${r.source_invoice_id.slice(0, 8)}…` : '—'}
                        </div>
                      ) : r.quote_reference ? (
                        <div className="mt-1 text-[10.5px] text-[var(--text-muted)]">Teklif: {r.quote_reference}</div>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3 align-top">
                      <div className="text-[12px] font-medium text-[var(--text-body)]">{formatTrDateCompact(r.order_date)}</div>
                      <div className={cn('mt-0.5 text-[10.5px]', terminClass)}>{terminLine}</div>
                    </td>
                    <td className="max-w-[180px] px-3.5 py-3 align-top">
                      <div className="truncate text-[12.5px] font-semibold text-[var(--text-heading)]" title={cari}>
                        {cari}
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">{partnerCode}</div>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3 text-right align-top">
                      <div className="text-[13px] font-bold text-[var(--text-heading)] tabular-nums">
                        {grand != null ? formatMoneyTr(grand, currency) : '—'}
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">{currency}</div>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3 align-top">
                      <StatusPill label={stLabel} tone={orderStatusTone(r.status)} />
                    </td>
                    <td className="px-3.5 py-3 align-top">
                      <SalesFlowStepsRow row={r} returnTo={orderReturnHref} className="min-w-0 max-w-[520px]" />
                    </td>
                    <td className="px-3.5 py-3 align-top text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        {editable ? (
                          <Link
                            href={`/dashboard/sales/siparis?id=${encodeURIComponent(r.id)}&editing=1`}
                            className="inline-flex h-[30px] items-center gap-1 rounded-lg border-[1.5px] border-[var(--brand-mid)] bg-[var(--brand-lt)] px-3 text-xs font-semibold text-[var(--brand)] transition hover:bg-[var(--brand)] hover:text-white"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Düzenle
                          </Link>
                        ) : (
                          <Link
                            href={`/dashboard/sales/siparis?id=${encodeURIComponent(r.id)}&mode=view`}
                            className="inline-flex h-[30px] items-center gap-1 rounded-lg border-[1.5px] border-[var(--border)] bg-white px-3 text-xs font-semibold text-[var(--text-body)] transition hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
                          >
                            Görüntüle
                          </Link>
                        )}
                        {hasMenuExtras ? (
                          <div className="relative" ref={menuOpenId === r.id ? menuRef : null}>
                            <button
                              type="button"
                              aria-expanded={menuOpen}
                              aria-haspopup="menu"
                              className={cn(
                                'grid h-[30px] w-[30px] place-items-center rounded-lg border-[1.5px] border-[var(--border)] bg-white text-[var(--text-muted)] transition hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]',
                                menuOpen && 'border-[var(--brand-mid)] bg-[var(--brand-lt)] text-[var(--brand)]',
                              )}
                              onClick={() => setMenuOpenId(menuOpen ? null : r.id)}
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>
                            {menuOpen ? (
                              <div
                                role="menu"
                                className="absolute right-0 top-[calc(100%+4px)] z-50 min-w-[170px] overflow-hidden rounded-xl border-[1.5px] border-[var(--border)] bg-white py-1 shadow-lg"
                              >
                                {editable ? (
                                  <Link
                                    role="menuitem"
                                    href={`/dashboard/sales/siparis?id=${encodeURIComponent(r.id)}&mode=view`}
                                    className="flex w-full px-3.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-body)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
                                    onClick={() => setMenuOpenId(null)}
                                  >
                                    Görüntüle
                                  </Link>
                                ) : null}
                                {showTeslimatAktarLink ? (
                                  <Link
                                    role="menuitem"
                                    href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(orderReturnHref)}`}
                                    className="flex w-full px-3.5 py-2 text-left text-[12.5px] font-medium text-[var(--teal)] hover:bg-teal-50"
                                    onClick={() => setMenuOpenId(null)}
                                  >
                                    Teslimata aktar
                                  </Link>
                                ) : null}
                                {showFaturayaAktar ? (
                                  <Link
                                    role="menuitem"
                                    href={`/dashboard/sales/fatura?orderId=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(orderReturnHref)}`}
                                    className="flex w-full px-3.5 py-2 text-left text-[12.5px] font-medium text-[var(--green)] hover:bg-[var(--green-lt)]"
                                    onClick={() => setMenuOpenId(null)}
                                  >
                                    Faturaya aktar
                                  </Link>
                                ) : null}
                                {deletable ? (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="flex w-full px-3.5 py-2 text-left text-[12.5px] font-medium text-error hover:bg-error/5"
                                    onClick={() => {
                                      setMenuOpenId(null);
                                      setOrderDeleteId(r.id);
                                    }}
                                  >
                                    <Trash2 className="mr-2 inline h-3.5 w-3.5" />
                                    Siparişi sil
                                  </button>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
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

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--bg)] px-4 py-2.5">
        <p className="text-[12px] text-[var(--text-muted)]">
          <span className="font-semibold text-[var(--text-body)]">{filteredOrders.length}</span> sipariş ·{' '}
          <span className="font-semibold text-[var(--text-body)]">{returnCount}</span> iade siparişi ·{' '}
          <span className="font-semibold text-[var(--text-body)]">{normalCount}</span> normal sipariş
        </p>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            disabled={orderPage <= 1}
            className="grid h-[30px] w-[30px] place-items-center rounded-lg border-[1.5px] border-[var(--border)] bg-white text-sm font-semibold text-[var(--text-body)] disabled:opacity-40 hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
            onClick={() => setOrderPage((p) => Math.max(1, p - 1))}
            aria-label="Önceki sayfa"
          >
            ‹
          </button>
          {pageButtons.map((p) => (
            <button
              key={p}
              type="button"
              className={cn(
                'grid h-[30px] min-w-[30px] place-items-center rounded-lg border-[1.5px] px-1.5 text-sm font-semibold',
                p === orderPage
                  ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                  : 'border-[var(--border)] bg-white text-[var(--text-body)] hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]',
              )}
              onClick={() => setOrderPage(p)}
            >
              {p}
            </button>
          ))}
          <button
            type="button"
            disabled={orderPage >= totalPages}
            className="grid h-[30px] w-[30px] place-items-center rounded-lg border-[1.5px] border-[var(--border)] bg-white text-sm font-semibold text-[var(--text-body)] disabled:opacity-40 hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
            onClick={() => setOrderPage((p) => Math.min(totalPages, p + 1))}
            aria-label="Sonraki sayfa"
          >
            ›
          </button>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-x-4 gap-y-2 px-4 pb-4 pt-3 text-[11px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-md border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">tamamlandı</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-md border border-yellow-400 bg-yellow-50 px-1.5 py-0.5 text-[10px] font-semibold text-yellow-950">kısmi</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">bekliyor</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-md border border-border bg-white px-1.5 py-0.5 text-[10px] font-semibold text-text-muted">henüz yok</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-md border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-text-muted opacity-80">uygulanmaz</span>
        </span>
      </div>
    </div>
  );
}
