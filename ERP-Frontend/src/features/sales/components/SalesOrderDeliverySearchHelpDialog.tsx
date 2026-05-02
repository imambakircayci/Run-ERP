'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import {
  DELIVERY_LIST_ORDER_STATUS,
  filterFlowSummariesForDeliveryPickerKind,
  flowSummaryRowIsReturnOrder,
  type DeliveryPickerKindFilter,
  orderFlowSummaryEligibleForDeliveryPicker,
} from '@/features/sales/utils/salesOrderDeliveryComplete';
import { listSalesOrdersFlowSummary, type SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';
import type { PartnerResponse } from '@/types';

type Props = {
  open: boolean;
  onClose: () => void;
  onSelect: (row: SalesOrderFlowSummaryItem) => void;
  partners: PartnerResponse[];
  /** flow-summary satırları (teslimat_step ile backend ile uyumlu) */
  cachedSummaries: SalesOrderFlowSummaryItem[];
  listLoading?: boolean;
  onOpen?: () => void;
  currentOrderId?: string;
};

/** Arama kutusunda "Belge no — müşteri" biçiminden yalnızca belge kısmını API'ye gönder */
function orderSearchDocumentFragment(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  const first = t.split(/\s*[—–\-]\s*/)[0]?.trim() ?? t;
  return first || t;
}

function toTrDate(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('tr-TR');
}

export function SalesOrderDeliverySearchHelpDialog({
  open,
  onClose,
  onSelect,
  partners,
  cachedSummaries,
  listLoading = false,
  onOpen,
  currentOrderId,
}: Props) {
  const [q, setQ] = useState('');
  const [kindFilter, setKindFilter] = useState<DeliveryPickerKindFilter>('all');
  const [remoteRows, setRemoteRows] = useState<SalesOrderFlowSummaryItem[]>([]);
  const [serverBusy, setServerBusy] = useState(false);

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);

  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  useEffect(() => {
    if (!open) return;
    setQ('');
    setKindFilter('all');
    setRemoteRows([]);
    setServerBusy(false);
    onOpenRef.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnızca açılışta; onOpen referansı stabil değil
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = q.trim();
    if (t.length < 2) {
      setRemoteRows([]);
      setServerBusy(false);
      return;
    }
    let cancelled = false;
    setServerBusy(true);
    const docFrag = orderSearchDocumentFragment(t);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const byDoc =
            docFrag.length >= 2
              ? await listSalesOrdersFlowSummary({
                  limit: 120,
                  status: DELIVERY_LIST_ORDER_STATUS,
                  document_no: docFrag,
                })
              : [];

          const qNorm = t.toLocaleLowerCase('tr-TR');
          const matchingPartnerIds = partners
            .filter((p) => {
              const blob = `${p.code} ${partnerDisplayName(p)} ${p.search_name ?? ''} ${p.legal_name ?? ''}`.toLocaleLowerCase(
                'tr-TR',
              );
              return blob.includes(qNorm);
            })
            .map((p) => p.id)
            .slice(0, 8);

          const byPartnerNested =
            matchingPartnerIds.length > 0
              ? await Promise.all(
                  matchingPartnerIds.map((partner_id) =>
                    listSalesOrdersFlowSummary({
                      limit: 80,
                      status: DELIVERY_LIST_ORDER_STATUS,
                      partner_id,
                    }),
                  ),
                )
              : [];
          const byPartner = byPartnerNested.flat();

          const merged = new Map<string, SalesOrderFlowSummaryItem>();
          for (const o of [...byDoc, ...byPartner]) {
            merged.set(o.id, o);
          }
          const eligible = [...merged.values()].filter(orderFlowSummaryEligibleForDeliveryPicker);
          if (!cancelled) setRemoteRows(eligible);
        } catch {
          if (!cancelled) setRemoteRows([]);
        } finally {
          if (!cancelled) setServerBusy(false);
        }
      })();
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, q, partners]);

  const mergedCatalog = useMemo(() => {
    const m = new Map<string, SalesOrderFlowSummaryItem>();
    for (const o of cachedSummaries) m.set(o.id, o);
    for (const o of remoteRows) m.set(o.id, o);
    return [...m.values()].filter(orderFlowSummaryEligibleForDeliveryPicker);
  }, [cachedSummaries, remoteRows]);

  const kindFilteredCatalog = useMemo(
    () => filterFlowSummariesForDeliveryPickerKind(mergedCatalog, kindFilter),
    [mergedCatalog, kindFilter],
  );

  const filteredRows = useMemo(() => {
    const t = q.trim().toLocaleLowerCase('tr-TR');
    if (!t) {
      return [...kindFilteredCatalog].sort((a, b) => (a.document_no ?? a.id).localeCompare(b.document_no ?? b.id, 'tr'));
    }
    return kindFilteredCatalog
      .filter((o) => {
        const doc = (o.document_no ?? '').toLocaleLowerCase('tr-TR');
        const p = partnerById.get(o.partner_id);
        const pname = p ? `${p.code} ${partnerDisplayName(p)}`.toLocaleLowerCase('tr-TR') : '';
        const st = (o.status ?? '').toLocaleLowerCase('tr-TR');
        return doc.includes(t) || pname.includes(t) || o.id.toLowerCase().includes(t) || st.includes(t);
      })
      .sort((a, b) => (a.document_no ?? a.id).localeCompare(b.document_no ?? b.id, 'tr'));
  }, [kindFilteredCatalog, q, partnerById]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <Card
        noPadding
        className="flex max-h-[min(90vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-[1.5rem] border border-border bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="so-delivery-sh-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 id="so-delivery-sh-title" className="text-lg font-semibold text-text-heading">
              Sipariş seç (search help)
            </h2>
            <p className="mt-0.5 text-xs text-text-muted">
              Normal satış siparişleri ile iade siparişleri listelenir; irsaliye politikası REQUIRED ve teslimatı süren
              belgeler (akış özeti). İade teslimatında kayıtta stok girişi (603) oluşur; satış teslimatındaki çıkış / rezerv
              kontrolü uygulanmaz. En az 2 karakter yazınca sunucuda da aranır.
            </p>
          </div>
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-border text-text-muted hover:bg-slate-50"
            aria-label="Kapat"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="border-b border-border bg-slate-50/80 px-5 py-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <label className="text-[10px] font-extrabold uppercase tracking-wide text-text-muted" htmlFor="delivery-picker-kind">
              Liste
            </label>
            <select
              id="delivery-picker-kind"
              className="h-9 min-w-[180px] rounded-lg border border-border bg-white px-2 text-xs font-semibold text-text-heading shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as DeliveryPickerKindFilter)}
            >
              <option value="all">Tümü</option>
              <option value="orders">Siparişler</option>
              <option value="returns">İade siparişleri</option>
            </select>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <Input
              className="pl-9"
              placeholder="Sipariş no, müşteri, durum… (liste içi süz + 2+ karakterde sunucu)"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoFocus
            />
          </div>
          {listLoading ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-text-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Önbellek listesi yükleniyor…
            </p>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {serverBusy ? (
            <div className="flex items-center gap-2 border-b border-border px-4 py-2 text-xs text-text-muted">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
              Sunucuda aranıyor…
            </div>
          ) : null}
          {filteredRows.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-text-muted">
              {mergedCatalog.length === 0 && !listLoading && !serverBusy
                ? 'Uygun belge yok. En az 2 karakter yazarak belge no veya müşteri ile sunucuda arayın veya liste filtresini (Tümü) kontrol edin.'
                : 'Filtre sonucu boş.'}
            </p>
          ) : (
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="sticky top-0 z-[1] border-b border-border bg-slate-50/95 text-[10px] font-bold uppercase tracking-wide text-text-muted backdrop-blur-sm">
                <tr>
                  <th className="px-4 py-2.5">Sipariş no</th>
                  <th className="px-4 py-2.5">Tür</th>
                  <th className="px-4 py-2.5">Sipariş tarihi</th>
                  <th className="px-4 py-2.5">Termin</th>
                  <th className="px-4 py-2.5">Müşteri</th>
                  <th className="px-4 py-2.5">Durum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredRows.map((o) => {
                  const p = partnerById.get(o.partner_id);
                  const cari = p ? `${p.code} — ${partnerDisplayName(p)}` : o.partner_id.slice(0, 8);
                  const active = currentOrderId && o.id === currentOrderId;
                  return (
                    <tr key={o.id} className={active ? 'bg-primary-soft/40' : 'hover:bg-primary-soft/25'}>
                      <td className="px-4 py-2.5 align-top">
                        <button
                          type="button"
                          className="w-full text-left font-mono text-xs font-semibold text-primary hover:underline"
                          onClick={() => {
                            onSelect(o);
                            onClose();
                          }}
                        >
                          {o.document_no ?? o.id.slice(0, 8)}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 align-top text-xs">
                        {flowSummaryRowIsReturnOrder(o) ? (
                          <span className="rounded-md border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-teal-900">
                            İade
                          </span>
                        ) : (
                          <span className="text-text-muted">Satış</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 align-top text-xs text-text-body">{toTrDate(o.order_date)}</td>
                      <td className="px-4 py-2.5 align-top text-xs text-text-body">{toTrDate(o.due_date)}</td>
                      <td className="max-w-[220px] px-4 py-2.5 align-top text-xs text-text-body" title={cari}>
                        <span className="line-clamp-2">{cari}</span>
                      </td>
                      <td className="px-4 py-2.5 align-top text-xs font-medium text-text-heading">{o.status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="border-t border-border px-5 py-3 text-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
        </div>
      </Card>
    </div>
  );
}
