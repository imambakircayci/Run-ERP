'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RefreshCw, RotateCcw, ShoppingCart } from 'lucide-react';

import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { SalesFlowStepsRowModalTrigger } from '@/features/sales/components/SalesFlowStepsRow';
import { SalesHubFilterGrid } from '@/features/sales/components/hub/SalesHubFilterGrid';
import { SalesHubListCard } from '@/features/sales/components/hub/SalesHubListCard';
import { SalesHubListFooter } from '@/features/sales/components/hub/SalesHubListFooter';
import { SalesHubResponsiveTable } from '@/features/sales/components/hub/SalesHubResponsiveTable';
import { SalesHubRowCardShell } from '@/features/sales/components/hub/SalesHubRowCardShell';
import { withSalesHubPriority } from '@/features/sales/components/hub/salesHubColumnPriority';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import type { SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';
import { salesOrderFlowRowDeletable } from '@/features/sales/utils/salesOrderFlowDeletable';
import {
  ORDER_ACTIVE_STATUSES,
  ORDER_STATUS_FILTER_OPTIONS,
  ORDER_STATUS_LOGISTICS_ALLOWED,
} from '@/features/sales/utils/salesHubOrderConstants';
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

const hubOrderActionPrimary =
  'inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft';
const hubOrderActionEdit =
  'inline-flex h-8 items-center rounded-lg border border-primary/25 bg-primary-soft px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft/80';
const hubOrderActionTeal =
  'inline-flex h-8 items-center rounded-lg border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-3 text-xs font-semibold text-[var(--teal)] shadow-sm hover:brightness-[0.97]';
const hubOrderActionGreen =
  'inline-flex h-8 items-center rounded-lg border border-[var(--green-bd)] bg-[var(--green-lt)] px-3 text-xs font-semibold text-[var(--green)] shadow-sm hover:brightness-[0.97]';
const hubOrderActionDanger =
  'inline-flex h-8 items-center rounded-lg border border-error/25 bg-error/5 px-3 text-xs font-semibold text-error shadow-sm hover:bg-error/10';
const hubOrderActionPassive =
  'inline-flex cursor-not-allowed h-8 items-center rounded-lg border border-border bg-[#f3f4f6] px-3 text-xs font-semibold text-text-muted opacity-65';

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
  onMaterialSearchHelp?: () => void;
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
  onMaterialSearchHelp,
}: SalesOrderHubOrderTabProps) {
  const router = useRouter();
  const [orderPage, setOrderPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const activePage = Math.min(orderPage, totalPages);
  const pagedRows = useMemo(() => {
    const start = (activePage - 1) * PAGE_SIZE;
    return filteredOrders.slice(start, start + PAGE_SIZE);
  }, [activePage, filteredOrders]);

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
    let start = Math.max(1, activePage - 1);
    const end = Math.min(totalPages, start + windowSize - 1);
    if (end - start + 1 < windowSize) start = Math.max(1, end - windowSize + 1);
    const out: number[] = [];
    for (let i = start; i <= end; i += 1) out.push(i);
    return out;
  }, [activePage, totalPages]);

  const renderOrderActions = useCallback(
    (r: SalesOrderFlowSummaryItem) => {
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
      const logisticsNavOk = ORDER_STATUS_LOGISTICS_ALLOWED.has(r.status);
      const editable = hubOrderRowEditable(r);
      const deletable = salesOrderFlowRowDeletable(r);

      const viewHref = `/dashboard/sales/siparis?id=${encodeURIComponent(r.id)}&mode=view`;
      const editHref = `/dashboard/sales/siparis?id=${encodeURIComponent(r.id)}&editing=1`;

      return (
        <div
          className="ml-auto flex w-full max-w-[360px] flex-wrap justify-end gap-1.5"
          role="group"
          aria-label="Sipariş işlemleri"
          onClick={(e) => e.stopPropagation()}
        >
          <Link
            href={editable ? editHref : viewHref}
            className={editable ? hubOrderActionEdit : hubOrderActionPrimary}
          >
            {editable ? 'Düzenle' : 'Görüntüle'}
          </Link>
          {showTeslimatAktarLink ? (
            logisticsNavOk ? (
              <Link href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(orderReturnHref)}`} className={hubOrderActionTeal}>
                Teslimata aktar
              </Link>
            ) : (
              <span className={hubOrderActionPassive} title="Teslimat için siparişin onaylanmış olması gerekir.">
                Teslimata aktar
              </span>
            )
          ) : null}
          {showFaturayaAktar ? (
            logisticsNavOk ? (
              <Link href={`/dashboard/sales/fatura?orderId=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(orderReturnHref)}`} className={hubOrderActionGreen}>
                Faturaya aktar
              </Link>
            ) : (
              <span className={hubOrderActionPassive} title="Faturalama için siparişin onaylanmış olması gerekir.">
                Faturaya aktar
              </span>
            )
          ) : null}
          {deletable ? (
            <button type="button" className={hubOrderActionDanger} onClick={() => setOrderDeleteId(r.id)}>
              Siparişi sil
            </button>
          ) : null}
        </div>
      );
    },
    [orderReturnHref, setOrderDeleteId],
  );

  return (
    <div className="overflow-hidden">
      <SalesHubListCard
        title="Sipariş listesi"
        actions={
          <>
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
          </>
        }
        filterArea={
          <div className="space-y-3">
        {orderError ? (
          <p className="rounded-lg border border-error/25 bg-error/5 px-3 py-2 text-xs text-error">{orderError}</p>
        ) : null}
            <SalesHubFilterGrid className="items-end">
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
              <div className="min-w-[180px] sm:min-w-[220px] xl:col-span-2">
            <span className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
              Ara (no, referans, teklif ref, cari, malzeme)
            </span>
            <div className="flex gap-1.5">
            <Input
              className="h-[34px] flex-1 rounded-lg border-[1.5px] text-[13px]"
              value={oSearch}
              onChange={(e) => setOSearch(e.target.value)}
              placeholder="İstemci tarafı süzme…"
            />
            {onMaterialSearchHelp ? (
              <button
                type="button"
                className="inline-flex h-[34px] shrink-0 items-center justify-center rounded-lg border border-primary/45 bg-primary-soft px-2.5 text-[10px] font-bold tracking-tight text-primary hover:bg-primary-soft/80"
                title="Malzeme search help — listeden seç"
                onClick={onMaterialSearchHelp}
              >
                SH
              </button>
            ) : null}
            </div>
              </div>
            </SalesHubFilterGrid>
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
        }
        body={
          <SalesHubResponsiveTable
            rows={pagedRows}
            getRowKey={(r) => r.id}
            loading={orderLoading}
            emptyText="Kayıt yok veya filtre sonucu boş. Filtreleri temizleyip yenileyin."
            columns={[
              {
                id: 'order',
                label: 'Sipariş',
                priority: 'always',
                headerClassName: 'px-4 py-3',
                cellClassName: 'align-top px-4 py-3',
                renderCell: (r) => {
                  const isReturnListRow = (r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN';
                  return (
                    <>
                      <div className="font-mono text-[13px] font-bold text-[var(--text-heading)]">{r.document_no ?? '—'}</div>
                      <div className="mt-1">
                        <span
                          className={cn(
                            'inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                            isReturnListRow
                              ? 'border border-[var(--teal-bd)] bg-[var(--teal-lt)] text-[var(--teal)]'
                              : 'border border-[var(--brand-mid)] bg-[var(--brand-lt)] text-[var(--brand)]',
                          )}
                        >
                          {isReturnListRow ? 'İade siparişi' : 'Sipariş'}
                        </span>
                      </div>
                    </>
                  );
                },
              },
              {
                id: 'date',
                label: 'Tarih / Termin',
                priority: 'lg',
                headerClassName: withSalesHubPriority('px-4 py-3', 'lg'),
                cellClassName: withSalesHubPriority('whitespace-nowrap px-4 py-3 align-top', 'lg'),
                renderCell: (r) => {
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
                  return (
                    <>
                      <div className="text-[12px] font-medium text-[var(--text-body)]">{formatTrDateCompact(r.order_date)}</div>
                      <div className={cn('mt-0.5 text-[10.5px]', terminClass)}>{terminLine}</div>
                    </>
                  );
                },
              },
              {
                id: 'partner',
                label: 'Cari',
                priority: 'always',
                headerClassName: 'px-4 py-3',
                cellClassName: 'max-w-[180px] px-4 py-3 align-top',
                renderCell: (r) => {
                  const part = partnerById.get(r.partner_id);
                  const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : r.partner_id.slice(0, 8);
                  const partnerCode = part?.code ?? '—';
                  return (
                    <>
                      <div className="truncate text-[12.5px] font-semibold text-[var(--text-heading)]" title={cari}>
                        {cari}
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">{partnerCode}</div>
                    </>
                  );
                },
              },
              {
                id: 'amount',
                label: 'Tutar',
                priority: 'xl',
                headerClassName: withSalesHubPriority('whitespace-nowrap px-4 py-3 text-right', 'xl'),
                cellClassName: withSalesHubPriority('whitespace-nowrap px-4 py-3 text-right align-top', 'xl'),
                renderCell: (r) => {
                  const grand = parseFlowGrandTotal(r);
                  const currency = (r.currency_code || 'TRY').toUpperCase();
                  return (
                    <>
                      <div className="text-[13px] font-bold text-[var(--text-heading)] tabular-nums">
                        {grand != null ? formatMoneyTr(grand, currency) : '—'}
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">{currency}</div>
                    </>
                  );
                },
              },
              {
                id: 'status',
                label: 'Durum',
                priority: 'always',
                headerClassName: 'whitespace-nowrap px-4 py-3',
                cellClassName: 'whitespace-nowrap px-4 py-3 align-top',
                renderCell: (r) => <StatusPill label={statusLabels[r.status] ?? r.status} tone={orderStatusTone(r.status)} />,
              },
              {
                id: 'flow',
                label: 'Süreç akışı',
                priority: 'xl',
                headerClassName: withSalesHubPriority('px-4 py-3', 'xl'),
                cellClassName: withSalesHubPriority('px-4 py-3 align-top', 'xl'),
                renderCell: (r) => <SalesFlowStepsRowModalTrigger row={r} returnTo={orderReturnHref} />,
              },
              {
                id: 'actions',
                label: 'İşlem',
                priority: 'always',
                headerClassName: 'w-[220px] min-w-[200px] whitespace-nowrap px-4 py-3',
                cellClassName: 'px-4 py-3 align-top',
                renderCell: (r) => renderOrderActions(r),
              },
            ]}
            rowClassName={(r) => {
              const isReturnListRow = (r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN';
              return cn(
                'hover:bg-primary-soft/35',
                isReturnListRow && 'hover:bg-teal-50/50',
                selectedFlowId === r.id && 'bg-primary-soft/55',
              );
            }}
            onRowClick={(r) => setSelectedFlowId(r.id)}
            renderMobileCard={(r) => {
              const part = partnerById.get(r.partner_id);
              const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : r.partner_id.slice(0, 8);
              const grand = parseFlowGrandTotal(r);
              const currency = (r.currency_code || 'TRY').toUpperCase();
              const stLabel = statusLabels[r.status] ?? r.status;
              const isReturnListRow = (r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN';
              return (
                <SalesHubRowCardShell
                  selected={selectedFlowId === r.id}
                  onClick={() => setSelectedFlowId(r.id)}
                  title={r.document_no ?? '—'}
                  subtitle={isReturnListRow ? 'İade siparişi' : 'Sipariş'}
                  status={<StatusPill label={stLabel} tone={orderStatusTone(r.status)} />}
                  keyFacts={
                    <>
                      <div>
                        <span className="text-[10px] uppercase text-text-muted">Cari</span>
                        <p className="truncate">{cari}</p>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] uppercase text-text-muted">Tutar</span>
                        <p className="font-semibold tabular-nums">{grand != null ? formatMoneyTr(grand, currency) : '—'}</p>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase text-text-muted">Tarih</span>
                        <p>{formatTrDateCompact(r.order_date)}</p>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] uppercase text-text-muted">PB</span>
                        <p>{currency}</p>
                      </div>
                    </>
                  }
                  actions={renderOrderActions(r)}
                />
              );
            }}
          />
        }
        footer={
          <SalesHubListFooter
            summary={
              <>
                <span className="font-semibold text-[var(--text-body)]">{filteredOrders.length}</span> sipariş ·{' '}
                <span className="font-semibold text-[var(--text-body)]">{returnCount}</span> iade siparişi ·{' '}
                <span className="font-semibold text-[var(--text-body)]">{normalCount}</span> normal sipariş
              </>
            }
            pagination={{
              page: activePage,
              totalPages,
              pageButtons,
              onPrev: () => setOrderPage((p) => Math.max(1, p - 1)),
              onNext: () => setOrderPage((p) => Math.min(totalPages, p + 1)),
              onSelect: (p) => setOrderPage(p),
            }}
          />
        }
      />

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
