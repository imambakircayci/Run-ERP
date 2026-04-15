'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { FileSpreadsheet, RefreshCw, Search } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { CARI_FIS_LIST } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listVoucherEntries, type VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import type { PartnerResponse } from '@/types';

const VOUCHER_LABEL: Record<string, string> = {
  PARTNER_DEBIT: 'Cari borç',
  PARTNER_CREDIT: 'Cari alacak',
  CASH_RECEIPT: 'Kasa',
  BANK_PAYMENT: 'Banka',
  EXPENSE: 'Gider',
  VIRMAN_CASH_BANK: 'Virman',
};

function formatTrAmount(value: string | undefined): string {
  if (value == null || value === '') return '—';
  const n = Number(value);
  if (Number.isNaN(n)) return value;
  return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function CariFisKayitlariInner() {
  const searchParams = useSearchParams();
  const partnerFilterId = searchParams.get('partner_id')?.trim() ?? '';
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([CARI_FIS_LIST]);

  const [rows, setRows] = useState<VoucherEntryResponse[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      const [v, p] = await Promise.all([
        listVoucherEntries({
          status: 'APPROVED',
          only_with_partner: true,
          limit: 500,
          skip: 0,
          ...(partnerFilterId ? { partner_id: partnerFilterId } : {}),
        }),
        getPartners(),
      ]);
      setRows(v);
      setPartners(p);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [canView, partnerFilterId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      const pr = r.partner_id ? partnerById.get(r.partner_id) : undefined;
      const code = pr?.code?.toLowerCase() ?? '';
      const name = pr ? partnerDisplayName(pr).toLowerCase() : '';
      const num = r.document_number_10?.toLowerCase() ?? '';
      return code.includes(q) || name.includes(q) || num.includes(q);
    });
  }, [rows, query, partnerById]);

  const filterPartner = partnerFilterId ? partnerById.get(partnerFilterId) : undefined;

  if (!canView) {
    return (
      <p className="text-sm text-text-muted">Bu ekran için gerekli yetkiler tanımlı değil.</p>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-text-heading">Fiş kayıtları</h1>
        <p className="mt-1 text-sm text-text-muted">Cari bağlantılı fiş dökümü.</p>
      </div>

      <Card className="rounded-2xl border-slate-200/90 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-nowrap items-center gap-2">
            <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Yenile
            </Button>
            <Link
              href={
                partnerFilterId
                  ? `/dashboard/fis-giris?context=cari&partner_id=${encodeURIComponent(partnerFilterId)}`
                  : '/dashboard/fis-giris?context=cari'
              }
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white shadow-sm transition hover:opacity-95"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden />
              Fiş oluştur
            </Link>
          </div>
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
              placeholder="Cari kodu, ünvan veya belge no ile süz"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Kayıtlarda ara"
            />
          </div>
        </div>
        {partnerFilterId ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-text-muted">Seçili cari:</span>
            <span className="font-medium text-text-heading">
              {filterPartner ? `${filterPartner.code} — ${partnerDisplayName(filterPartner)}` : partnerFilterId}
            </span>
            <Link href="/dashboard/cari/fis-kayitlari" className="text-primary hover:underline">
              Tüm cariler
            </Link>
          </div>
        ) : null}
      </Card>

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Tarih</th>
                <th className="px-4 py-3 font-semibold">Belge no</th>
                <th className="px-4 py-3 font-semibold">Fiş türü</th>
                <th className="px-4 py-3 font-semibold">Cari</th>
                <th className="px-4 py-3 font-semibold text-right">Tutar</th>
                <th className="px-4 py-3 font-semibold">Para birimi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-text-muted">
                    Kayıt bulunamadı.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const pr = r.partner_id ? partnerById.get(r.partner_id) : undefined;
                  return (
                    <tr key={r.id} className="border-b border-slate-100/90">
                      <td className="px-4 py-2 tabular-nums text-text-body">{r.document_date}</td>
                      <td className="px-4 py-2 font-mono text-xs">
                        {r.fiscal_year} / {r.document_number_10 ?? '—'}
                      </td>
                      <td className="px-4 py-2">{VOUCHER_LABEL[r.voucher_type] ?? r.voucher_type}</td>
                      <td className="px-4 py-2">
                        {pr ? (
                          <Link
                            href={`/dashboard/cari/goruntule/${pr.id}`}
                            className="font-medium text-primary hover:underline"
                          >
                            {pr.code} — {partnerDisplayName(pr)}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">{formatTrAmount(r.amount_local)}</td>
                      <td className="px-4 py-2 font-mono text-xs">{r.currency_code}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

export default function CariFisKayitlariPage() {
  return (
    <Suspense fallback={<p className="text-sm text-text-muted">Yükleniyor…</p>}>
      <CariFisKayitlariInner />
    </Suspense>
  );
}
