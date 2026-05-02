'use client';

import { useMemo, useState, useEffect, useCallback } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import { listSalesInvoices, type SalesInvoiceListItem } from '@/features/sales/services/salesApi';
import type { PartnerResponse } from '@/types';

type ReturnCoverageFilter = 'ALL' | 'NONE' | 'PARTIAL';

const RETURN_COVERAGE_LABEL: Record<string, string> = {
  NONE: 'İade yok',
  PARTIAL: 'Kısmen iade',
  FULL: 'Tam iade',
};

function formatInvoiceDate(raw: string): string {
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? raw : d.toLocaleDateString('tr-TR');
}

type Props = {
  open: boolean;
  onClose: () => void;
  partners: PartnerResponse[];
  onSelect: (invoice: SalesInvoiceListItem) => void;
};

export function ReturnableInvoiceSearchHelpDialog({ open, onClose, partners, onSelect }: Props) {
  const [rowsremote, setRows] = useState<SalesInvoiceListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [q, setQ] = useState('');
  const [coverageFilter, setCoverageFilter] = useState<ReturnCoverageFilter>('ALL');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const list = await listSalesInvoices({
        status: 'POSTED',
        invoice_kind: 'STANDARD',
        limit: 200,
      });
      setRows(list);
    } catch {
      setRows([]);
      setLoadError('Faturalar yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setCoverageFilter('ALL');
    void load();
  }, [open, load]);

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);

  const eligibleBase = useMemo(() => {
    return rowsremote.filter((inv) => {
      const sid = (inv.sales_order_id ?? '').trim();
      if (!sid) return false;
      const cov = (inv.return_coverage ?? 'NONE').toUpperCase();
      if (cov === 'FULL') return false;
      return true;
    });
  }, [rowsremote]);

  const filtered = useMemo(() => {
    let list = [...eligibleBase];
    if (coverageFilter !== 'ALL') {
      list = list.filter((inv) => (inv.return_coverage ?? 'NONE').toUpperCase() === coverageFilter);
    }
    const t = q.trim().toLowerCase();
    if (t) {
      list = list.filter((inv) => {
        const doc = (inv.document_no ?? '').toLowerCase();
        const oid = (inv.order_document_no ?? '').toLowerCase();
        const part = partnerById.get(inv.partner_id);
        const cari = part ? `${part.code} ${partnerDisplayName(part)}`.toLowerCase() : '';
        return doc.includes(t) || oid.includes(t) || cari.includes(t) || inv.id.toLowerCase().includes(t);
      });
    }
    return list.sort((a, b) => {
      const da = new Date(a.invoice_date).getTime();
      const db = new Date(b.invoice_date).getTime();
      return db - da;
    });
  }, [eligibleBase, coverageFilter, q, partnerById]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <Card
        noPadding
        className="flex max-h-[min(88vh,640px)] w-full max-w-3xl flex-col overflow-hidden rounded-[1.5rem] border border-border bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="return-inv-search-help-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 id="return-inv-search-help-title" className="text-lg font-semibold text-text-heading">
              Sipariş seç (iade kaynağı)
            </h2>
            <p className="mt-0.5 text-xs text-text-muted">
              Siparişe bağlı kayıtlı normal faturalardan arayın; satır seçilince iade siparişi taslağı oluşturulur.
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
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <Input
                className="pl-9"
                placeholder="Belge no, sipariş no, cari…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <select
              className="h-11 rounded-xl border border-border bg-white px-3 text-sm text-text-body"
              value={coverageFilter}
              onChange={(e) => setCoverageFilter(e.target.value as ReturnCoverageFilter)}
            >
              <option value="ALL">Tüm iade durumları</option>
              <option value="NONE">İade yok</option>
              <option value="PARTIAL">Kısmen iade</option>
            </select>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {loading ? (
            <div className="flex items-center justify-center gap-2 px-4 py-14 text-sm text-text-muted">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              Faturalar yükleniyor…
            </div>
          ) : loadError ? (
            <p className="px-4 py-10 text-center text-sm text-red-700">{loadError}</p>
          ) : filtered.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-text-muted">
              İade siparişi için uygun fatura bulunamadı (siparişe bağlı, kayıtlı normal ve tam iade tamamlanmamış olmalı).
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {filtered.map((inv) => {
                const part = partnerById.get(inv.partner_id);
                const doc = inv.document_no?.trim() || inv.id;
                const cov = (inv.return_coverage ?? 'NONE').toUpperCase();
                const covLabel = RETURN_COVERAGE_LABEL[cov] ?? cov;
                const sub = `Fatura ${doc}`;
                return (
                  <li key={inv.id}>
                    <button
                      type="button"
                      className="flex w-full flex-col items-start gap-1 px-4 py-3 text-left transition hover:bg-primary-soft/50"
                      onClick={() => {
                        onSelect(inv);
                        onClose();
                      }}
                    >
                      <span className="font-mono text-sm font-semibold text-primary">{doc}</span>
                      <span className="text-sm text-text-heading">{sub}</span>
                      <span className="text-xs text-text-muted">
                        {part ? `${part.code} — ${partnerDisplayName(part)}` : 'Cari'} · {covLabel} ·{' '}
                        {formatInvoiceDate(inv.invoice_date)}
                        {inv.order_document_no ? ` · Sipariş: ${inv.order_document_no}` : ''}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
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
