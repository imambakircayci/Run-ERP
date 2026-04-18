'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, DownloadCloud, RefreshCw, Settings2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { getAdminExchangeRates, pullAdminExchangeRates } from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type { ExchangeRateDatePayload } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

function getTodayIsoDate(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export default function AdminGeneralExchangeRatesPage() {
  const systemKey = useAdminStore((state) => state.systemKey);
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIsoDate);
  const [currencyCode, setCurrencyCode] = useState('');
  const [maxFallbackDays, setMaxFallbackDays] = useState(7);
  const [data, setData] = useState<ExchangeRateDatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [pulling, setPulling] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const normalizedCurrencyCode = useMemo(
    () => currencyCode.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3),
    [currencyCode],
  );

  const fetchRates = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setError('');
    setSuccessMessage('');
    try {
      const response = await getAdminExchangeRates(systemKey, {
        date: selectedDate,
        currency_code: normalizedCurrencyCode || undefined,
        max_fallback_days: maxFallbackDays,
      });
      setData(response);
    } catch (err) {
      setData(null);
      setError(getAxiosErrorMessage(err, 'Genel kur verileri yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [maxFallbackDays, normalizedCurrencyCode, selectedDate, systemKey]);

  useEffect(() => {
    void fetchRates();
  }, [fetchRates]);

  async function handlePull() {
    if (!systemKey) return;
    setPulling(true);
    setError('');
    setSuccessMessage('');
    try {
      const response = await pullAdminExchangeRates(systemKey, {
        date: selectedDate,
        max_fallback_days: maxFallbackDays,
      });
      setData(response);
      setSuccessMessage(
        response.used_fallback
          ? `TCMB verisi fallback ile ${response.resolved_date} tarihinden güncellendi.`
          : 'TCMB verisi başarıyla güncellendi.',
      );
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'TCMB kur verisi çekilemedi.'));
    } finally {
      setPulling(false);
    }
  }

  return (
    <div className="max-w-6xl space-y-8">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Settings2 className="h-3.5 w-3.5" />
              Uyarlamalar
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Genel kurlar</h1>
              <p className="mt-1 text-sm text-white/80">
                TCMB kaynaklı tenant bağımsız genel kur tablosunu tarih bazında buradan yönetin.
              </p>
            </div>
          </div>
        </div>
      </div>

      <Card className="rounded-[1.6rem] border-slate-200/90 p-5">
        <div className="grid gap-3 md:grid-cols-4">
          <label className="space-y-1 text-sm">
            <span className="text-text-muted">Tarih</span>
            <div className="relative">
              <input
                type="date"
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
                className="h-10 w-full rounded-xl border border-border bg-white px-3 pr-9 text-sm outline-none"
              />
              <CalendarDays className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-text-muted" />
            </div>
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-text-muted">Para birimi (opsiyonel)</span>
            <input
              value={normalizedCurrencyCode}
              onChange={(event) => setCurrencyCode(event.target.value)}
              maxLength={3}
              placeholder="USD"
              className="h-10 w-full rounded-xl border border-border bg-white px-3 font-mono text-sm uppercase outline-none"
            />
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-text-muted">Fallback gün sayısı</span>
            <input
              type="number"
              min={0}
              max={14}
              value={maxFallbackDays}
              onChange={(event) => setMaxFallbackDays(Math.min(14, Math.max(0, Number(event.target.value) || 0)))}
              className="h-10 w-full rounded-xl border border-border bg-white px-3 text-sm outline-none"
            />
          </label>

          <div className="flex items-end justify-end gap-2">
            <Button variant="secondary" onClick={() => void fetchRates()} disabled={loading || pulling}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Listele
            </Button>
            <Button onClick={() => void handlePull()} loading={pulling} disabled={loading}>
              <DownloadCloud className="h-4 w-4" />
              TCMB&apos;den çek
            </Button>
          </div>
        </div>
      </Card>

      {error && <div className="rounded-lg border border-error/20 bg-error/8 px-4 py-3 text-sm text-error">{error}</div>}
      {successMessage && (
        <div className="rounded-lg border border-success/20 bg-success/8 px-4 py-3 text-sm text-success">
          {successMessage}
        </div>
      )}

      {data && (
        <div className="rounded-xl border border-primary/15 bg-primary-soft/30 px-4 py-3 text-sm text-text-body">
          İstenen tarih: <strong>{data.requested_date}</strong> · Kullanılan tarih: <strong>{data.resolved_date}</strong>{' '}
          {data.used_fallback ? '(fallback uygulandı)' : '(doğrudan bulundu)'}
        </div>
      )}

      <Card className="overflow-hidden rounded-[1.6rem] border-slate-200/90 p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="border-b border-border bg-slate-50/80 text-xs text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Tarih</th>
                <th className="px-4 py-3 font-semibold">Para</th>
                <th className="px-4 py-3 font-semibold">Kur tipi</th>
                <th className="px-4 py-3 font-semibold">Unit</th>
                <th className="px-4 py-3 font-semibold">Değer</th>
                <th className="px-4 py-3 font-semibold">Kaynak URL</th>
                <th className="px-4 py-3 font-semibold">Güncellendi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-text-muted">
                    Yükleniyor...
                  </td>
                </tr>
              ) : !data || data.rates.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-text-muted">
                    Bu seçim için kayıt bulunamadı.
                  </td>
                </tr>
              ) : (
                data.rates.map((row) => (
                  <tr key={`${row.rate_date}-${row.currency_code}-${row.rate_type}`} className="border-b border-border/80 hover:bg-slate-50/40">
                    <td className="px-4 py-3 font-mono text-xs">{row.rate_date}</td>
                    <td className="px-4 py-3 font-mono text-xs">{row.currency_code}</td>
                    <td className="px-4 py-3 text-xs">{row.rate_type}</td>
                    <td className="px-4 py-3 text-xs">{row.unit}</td>
                    <td className="px-4 py-3 font-mono text-xs">{row.value}</td>
                    <td className="max-w-[360px] truncate px-4 py-3 text-xs text-text-muted">{row.source_url}</td>
                    <td className="px-4 py-3 text-xs text-text-muted">{row.updated_at ?? '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
