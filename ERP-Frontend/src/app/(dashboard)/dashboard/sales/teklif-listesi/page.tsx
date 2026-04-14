'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Copy, Eye, Pencil } from 'lucide-react';
import Card from '@/components/ui/Card';
import { SALES_QUOTE_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import {
  duplicateQuote,
  loadQuoteIndex,
  QUOTE_STATUS_LABELS,
  type QuoteStatus,
  type SavedQuoteRecord,
} from '@/features/sales/utils/quoteStorage';
import { getPartners } from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';

export default function TeklifListesiPage() {
  const router = useRouter();
  const { hasAllPermissions } = usePermissions();
  const canQuote = hasAllPermissions([SALES_QUOTE_VIEW]);

  const [rows, setRows] = useState<SavedQuoteRecord[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [statusFilter, setStatusFilter] = useState<QuoteStatus | 'ALL'>('ALL');

  useEffect(() => {
    setRows(loadQuoteIndex());
  }, []);

  useEffect(() => {
    void getPartners()
      .then(setPartners)
      .catch(() => setPartners([]));
  }, []);

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);

  const filtered = useMemo(() => {
    if (statusFilter === 'ALL') return rows;
    return rows.filter((r) => r.status === statusFilter);
  }, [rows, statusFilter]);

  if (!canQuote) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/dashboard/sales"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
            aria-label="Geri"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <h1 className="text-2xl font-bold text-text-heading">Teklif listesi</h1>
        </div>
        <Card className="rounded-2xl border-slate-200/90 p-6 text-sm text-text-body leading-relaxed">
          Bu sayfa için satış teklifi görüntüleme yetkisi gerekir.
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/dashboard/sales"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
            aria-label="Geri"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-2xl font-semibold text-[#111]">Teklif listesi</h1>
            <p className="mt-1 text-sm text-[#666]">
              Kayıtlar tarayıcıda saklanır (localStorage). Durumu takip edin; görüntüle veya düzenle.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-semibold text-[#888]">
            Durum
            <select
              className="ml-2 rounded-lg border border-[#e0e0e0] bg-[#fafafa] px-2 py-1.5 text-xs font-medium text-[#333]"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as QuoteStatus | 'ALL')}
            >
              <option value="ALL">Tümü</option>
              {(Object.keys(QUOTE_STATUS_LABELS) as QuoteStatus[]).map((k) => (
                <option key={k} value={k}>
                  {QUOTE_STATUS_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <Link
            href="/dashboard/sales/teklif"
            className="inline-flex h-9 items-center rounded-lg bg-[#534AB7] px-4 text-xs font-semibold text-white hover:bg-[#3C3489]"
          >
            Yeni teklif
          </Link>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#ebebeb] bg-white shadow-sm">
        <div className="border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3">
          <span className="text-[10px] font-bold uppercase tracking-[0.09em] text-[#888]">Kayıtlı teklifler</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#ebebeb] text-[10px] font-bold uppercase tracking-wide text-[#888]">
                <th className="px-3 py-2.5">Güncellendi</th>
                <th className="px-3 py-2.5">Teklif</th>
                <th className="px-3 py-2.5">Teklif no</th>
                <th className="px-3 py-2.5">Cari</th>
                <th className="px-3 py-2.5">Durum</th>
                <th className="px-3 py-2.5 w-[140px]">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-sm text-[#888]">
                    Kayıt yok. <Link className="font-semibold text-[#534AB7] underline" href="/dashboard/sales/teklif">Yeni teklif</Link> oluşturun.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const part = r.snapshot.partner_id ? partnerById.get(r.snapshot.partner_id) : undefined;
                  const cari = part?.code ?? (r.snapshot.partner_id ? r.snapshot.partner_id.slice(0, 8) : '—');
                  const quoteNo = r.quote_no?.trim() || r.snapshot.document_no?.trim() || '—';
                  const d = new Date(r.updated_at);
                  const st = QUOTE_STATUS_LABELS[r.status];
                  return (
                    <tr key={r.id} className="border-b border-[#f4f4f4] transition-colors hover:bg-[#fafafa]">
                      <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-[#666]">
                        {d.toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}
                      </td>
                      <td className="max-w-[200px] px-3 py-2.5 font-medium text-[#111]">
                        <span className="line-clamp-2" title={r.name}>
                          {r.name}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[12px] text-[#444]">{quoteNo}</td>
                      <td className="max-w-[120px] truncate px-3 py-2.5 text-[12px] text-[#444]" title={cari}>
                        {cari}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className="inline-flex rounded-full border border-[#AFA9EC] bg-[#f1f0f8] px-2 py-0.5 text-[11px] font-semibold text-[#3C3489]">
                          {st}
                        </span>
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex flex-wrap gap-1">
                          <Link
                            href={`/dashboard/sales/teklif?id=${encodeURIComponent(r.id)}&mode=view`}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#e0e0e0] bg-white px-2 py-1.5 text-[11px] font-semibold text-[#444] hover:bg-[#f5f5f5] min-w-[88px]"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Görüntüle
                          </Link>
                          <Link
                            href={`/dashboard/sales/teklif?id=${encodeURIComponent(r.id)}`}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#c8c4f0] bg-[#f1f0f8] px-2 py-1.5 text-[11px] font-semibold text-[#534AB7] hover:bg-[#e8e4fc] min-w-[88px]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Düzenle
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              const copied = duplicateQuote(r.id);
                              if (copied) {
                                setRows(loadQuoteIndex());
                                router.push(`/dashboard/sales/teklif?id=${encodeURIComponent(copied.id)}`);
                              }
                            }}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 min-w-[88px]"
                            title="Teklifi kopyala"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Kopyala
                          </button>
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
