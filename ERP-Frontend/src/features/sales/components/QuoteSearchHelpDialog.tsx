'use client';

import { useMemo, useState, useEffect } from 'react';
import { Search, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { loadQuoteIndex, QUOTE_STATUS_LABELS, type QuoteStatus, type SavedQuoteRecord } from '@/features/sales/utils/quoteStorage';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import type { PartnerResponse } from '@/types';

type Props = {
  open: boolean;
  onClose: () => void;
  partners: PartnerResponse[];
  onSelect: (record: SavedQuoteRecord) => void;
};

export function QuoteSearchHelpDialog({ open, onClose, partners, onSelect }: Props) {
  const [rows, setRows] = useState<SavedQuoteRecord[]>([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<QuoteStatus | 'ALL'>('ALL');

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      setRows(loadQuoteIndex());
      setQ('');
      setStatus('ALL');
    }, 0);
    return () => window.clearTimeout(t);
  }, [open]);

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);

  const filtered = useMemo(() => {
    let list = [...rows];
    if (status !== 'ALL') list = list.filter((r) => r.status === status);
    const t = q.trim().toLowerCase();
    if (t) {
      list = list.filter((r) => {
        const doc = (r.snapshot.document_no ?? r.quote_no ?? '').toLowerCase();
        const name = r.name.toLowerCase();
        const part = r.snapshot.partner_id ? partnerById.get(r.snapshot.partner_id) : undefined;
        const cari = part ? `${part.code} ${partnerDisplayName(part)}`.toLowerCase() : '';
        return doc.includes(t) || name.includes(t) || cari.includes(t);
      });
    }
    return list.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  }, [rows, status, q, partnerById]);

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
        aria-labelledby="quote-search-help-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 id="quote-search-help-title" className="text-lg font-semibold text-text-heading">
              Teklif seç (search help)
            </h2>
            <p className="mt-0.5 text-xs text-text-muted">Yerel teklif listesinden arayın; satır seçince forma aktarılır.</p>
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
                placeholder="Belge no, ad, cari…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <select
              className="h-11 rounded-xl border border-border bg-white px-3 text-sm text-text-body"
              value={status}
              onChange={(e) => setStatus(e.target.value as QuoteStatus | 'ALL')}
            >
              <option value="ALL">Tüm durumlar</option>
              {(Object.keys(QUOTE_STATUS_LABELS) as QuoteStatus[]).map((k) => (
                <option key={k} value={k}>
                  {QUOTE_STATUS_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {filtered.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-text-muted">Kayıt bulunamadı.</p>
          ) : (
            <ul className="divide-y divide-border">
              {filtered.map((r) => {
                const part = r.snapshot.partner_id ? partnerById.get(r.snapshot.partner_id) : undefined;
                const doc = r.snapshot.document_no?.trim() || r.quote_no?.trim() || '—';
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      className="flex w-full flex-col items-start gap-1 px-4 py-3 text-left transition hover:bg-primary-soft/50"
                      onClick={() => {
                        onSelect(r);
                        onClose();
                      }}
                    >
                      <span className="font-mono text-sm font-semibold text-primary">{doc}</span>
                      <span className="text-sm text-text-heading">{r.name}</span>
                      <span className="text-xs text-text-muted">
                        {part ? `${part.code} — ${partnerDisplayName(part)}` : 'Cari yok'} ·{' '}
                        {QUOTE_STATUS_LABELS[r.status]} · {new Date(r.updated_at).toLocaleString('tr-TR')}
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
