'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { getPartners } from '@/features/partners/services/partnerApi';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import { listSalesOrders, type SalesOrderHeaderResponse } from '@/features/sales/services/salesApi';
import { getApiErrorMessage } from '@/utils/apiError';
import type { PartnerResponse } from '@/types';

type Props = {
  open: boolean;
  onClose: () => void;
  /** Seçilen satış siparişi UUID */
  onSelect: (salesOrderId: string) => void;
};

function toTrDate(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('tr-TR');
}

function toTrDateTime(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('tr-TR');
}

export function SalesOrderPlanSearchHelpDialog({ open, onClose, onSelect }: Props) {
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [partnerQuery, setPartnerQuery] = useState('');
  const [partnerId, setPartnerId] = useState<string | null>(null);
  const [documentNo, setDocumentNo] = useState('');
  const [orderDateFrom, setOrderDateFrom] = useState('');
  const [orderDateTo, setOrderDateTo] = useState('');
  const [createdAtFrom, setCreatedAtFrom] = useState('');
  const [createdAtTo, setCreatedAtTo] = useState('');
  const [rows, setRows] = useState<SalesOrderHeaderResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [listErr, setListErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPartnerQuery('');
    setPartnerId(null);
    setDocumentNo('');
    setOrderDateFrom('');
    setOrderDateTo('');
    setCreatedAtFrom('');
    setCreatedAtTo('');
    setRows([]);
    setListErr(null);
    void (async () => {
      try {
        const list = await getPartners('ACTIVE');
        setPartners(list);
      } catch {
        setPartners([]);
      }
    })();
  }, [open]);

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);

  const filteredPartners = useMemo(() => {
    const q = partnerQuery.trim().toLowerCase();
    const list = !q
      ? partners
      : partners.filter((p) => {
          const blob = `${p.code} ${partnerDisplayName(p)} ${(p.search_name ?? '').toLowerCase()}`.toLowerCase();
          return blob.includes(q);
        });
    return list.slice(0, 80);
  }, [partners, partnerQuery]);

  const selectedPartnerLabel = partnerId ? partnerById.get(partnerId) : undefined;

  const canSearch = useMemo(() => {
    if (documentNo.trim().length >= 2) return true;
    if (partnerId) return true;
    if (orderDateFrom.trim() || orderDateTo.trim()) return true;
    if (createdAtFrom.trim() || createdAtTo.trim()) return true;
    return false;
  }, [documentNo, partnerId, orderDateFrom, orderDateTo, createdAtFrom, createdAtTo]);

  const runSearch = useCallback(async () => {
    if (!canSearch) {
      setListErr(
        'En az bir kriter girin: belge no (≥2 karakter), müşteri, sipariş belge tarihi aralığı veya sipariş yaratılma (kayıt) tarihi aralığı.',
      );
      return;
    }
    setLoading(true);
    setListErr(null);
    try {
      const data = await listSalesOrders({
        limit: 100,
        skip: 0,
        document_no: documentNo.trim() || undefined,
        order_date_from: orderDateFrom.trim() || undefined,
        order_date_to: orderDateTo.trim() || undefined,
        created_at_from: createdAtFrom.trim() || undefined,
        created_at_to: createdAtTo.trim() || undefined,
        partner_id: partnerId ?? undefined,
      });
      setRows(data);
    } catch (e: unknown) {
      setRows([]);
      setListErr(getApiErrorMessage(e, 'Sipariş listesi alınamadı.'));
    } finally {
      setLoading(false);
    }
  }, [canSearch, documentNo, orderDateFrom, orderDateTo, createdAtFrom, createdAtTo, partnerId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <Card
        noPadding
        className="flex max-h-[min(90vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-[1.5rem] border border-[#E2E8F0] bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="so-plan-search-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4">
          <div>
            <h2 id="so-plan-search-title" className="text-lg font-semibold text-[#1E293B]">
              Satış siparişi ara ve seç
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Liste satış siparişi API’sinden gelir. Satıra tıklayınca sipariş UUID plan alanına yazılır.
            </p>
          </div>
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E8F0] text-[#64748B] hover:bg-[#F5F7FA]"
            aria-label="Kapat"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-4">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Belge no (içerir)</label>
              <Input
                value={documentNo}
                onChange={(e) => setDocumentNo(e.target.value)}
                placeholder="Sipariş belge numarası"
                className="w-full"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Müşteri adı / kodu</label>
              {partnerId && selectedPartnerLabel ? (
                <div className="flex items-center gap-2">
                  <div className="min-h-11 flex-1 truncate rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm text-[#1E293B]">
                    <span className="font-mono text-xs text-[#64748B]">{selectedPartnerLabel.code}</span>{' '}
                    {partnerDisplayName(selectedPartnerLabel)}
                  </div>
                  <button
                    type="button"
                    className="shrink-0 rounded-xl border border-[#E2E8F0] px-3 py-2 text-xs font-medium text-[#1B6CF2] hover:bg-[#F5F7FA]"
                    onClick={() => setPartnerId(null)}
                  >
                    Değiştir
                  </button>
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    value={partnerQuery}
                    onChange={(e) => setPartnerQuery(e.target.value)}
                    placeholder="Liste için yazın; satırdan müşteri seçin"
                    className="h-11 w-full rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
                  />
                  {partnerQuery.trim().length > 0 && filteredPartners.length > 0 && (
                    <ul className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-[#E2E8F0] bg-white text-sm shadow-sm">
                      {filteredPartners.map((p) => (
                        <li key={p.id}>
                          <button
                            type="button"
                            className="w-full px-3 py-2 text-left hover:bg-[#EBF3FF]"
                            onClick={() => {
                              setPartnerId(p.id);
                              setPartnerQuery('');
                            }}
                          >
                            <span className="font-mono text-xs text-[#64748B]">{p.code}</span>{' '}
                            <span className="text-[#1E293B]">{partnerDisplayName(p)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Sipariş belge tarihi — başlangıç</label>
              <input
                type="date"
                value={orderDateFrom}
                onChange={(e) => setOrderDateFrom(e.target.value)}
                className="h-11 w-full rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Sipariş belge tarihi — bitiş</label>
              <input
                type="date"
                value={orderDateTo}
                onChange={(e) => setOrderDateTo(e.target.value)}
                className="h-11 w-full rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Yaratılma (kayıt) tarihi — başlangıç</label>
              <input
                type="date"
                value={createdAtFrom}
                onChange={(e) => setCreatedAtFrom(e.target.value)}
                className="h-11 w-full rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Yaratılma (kayıt) tarihi — bitiş</label>
              <input
                type="date"
                value={createdAtTo}
                onChange={(e) => setCreatedAtTo(e.target.value)}
                className="h-11 w-full rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button type="button" onClick={() => void runSearch()} disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
              Ara
            </Button>
            {!canSearch && (
              <span className="text-xs text-[#94A3B8]">En az bir kriter gerekir (belge no en az 2 karakter veya diğer alanlar).</span>
            )}
          </div>
          {listErr && <p className="mt-2 text-sm text-red-700">{listErr}</p>}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {loading ? (
            <p className="py-10 text-center text-sm text-[#64748B]">Yükleniyor…</p>
          ) : rows.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-[#94A3B8]">
              {canSearch ? 'Kayıt bulunamadı. Kriterleri değiştirip tekrar arayın.' : 'Aramak için kriter girip «Ara»ya basın.'}
            </p>
          ) : (
            <ul className="divide-y divide-[#E2E8F0]">
              {rows.map((r) => {
                const part = partnerById.get(r.partner_id);
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      className="flex w-full flex-col items-start gap-1 px-4 py-3 text-left transition hover:bg-[#EBF3FF]/60"
                      onClick={() => {
                        onSelect(r.id);
                        onClose();
                      }}
                    >
                      <span className="font-mono text-sm font-semibold text-[#1B6CF2]">{r.document_no?.trim() || '—'}</span>
                      <span className="text-xs text-[#64748B]">
                        Müşteri:{' '}
                        {part ? `${part.code} — ${partnerDisplayName(part)}` : '—'} · Belge tarihi: {toTrDate(r.order_date)} · Durum:{' '}
                        {r.status}
                      </span>
                      <span className="text-xs text-[#94A3B8]">
                        Kayıt: {toTrDateTime(r.created_at)} · UUID: <span className="font-mono">{r.id}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-[#E2E8F0] px-5 py-3 text-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            Kapat
          </Button>
        </div>
      </Card>
    </div>
  );
}
