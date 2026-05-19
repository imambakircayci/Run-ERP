'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, DownloadCloud, Loader2, RefreshCw } from 'lucide-react';
import { getAdminExchangeRates, pullAdminExchangeRates } from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type { ExchangeRateDatePayload } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { AdminHero, ADMIN_SURFACE, C, adminTd, adminTh } from '@/features/admin/adminUi';

function getTodayIsoDate(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

const fieldClass =
  'h-10 w-full rounded-[10px] border bg-white px-3 text-[13px] outline-none transition focus:border-[#0066cc]';
const fieldStyle = { borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 } as const;
const labelClass = 'mb-1 block text-[11px] font-semibold uppercase tracking-wide';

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
    <div className="mx-auto max-w-6xl space-y-3">
      <AdminHero
        eyebrow="Sistem Yönetimi · Uyarlamalar"
        title="Genel kurlar"
        description="TCMB kaynaklı, tenant bağımsız genel kur tablosunu tarih bazında yönetin. Bir tarih seçip TCMB'den güncel veriyi çekebilir veya kayıtlı kurları listeleyebilirsiniz."
      />

      {/* Filtre kartı */}
      <div className="rounded-[16px] px-4 py-4" style={ADMIN_SURFACE}>
        <div className="grid gap-3 md:grid-cols-4">
          <label className="text-[13px]">
            <span className={labelClass} style={{ color: C.ink3 }}>
              Tarih
            </span>
            <div className="relative">
              <input
                type="date"
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
                className={`${fieldClass} pr-9`}
                style={fieldStyle}
              />
              <CalendarDays
                className="pointer-events-none absolute right-3 top-3 h-4 w-4"
                style={{ color: C.ink4 }}
              />
            </div>
          </label>

          <label className="text-[13px]">
            <span className={labelClass} style={{ color: C.ink3 }}>
              Para birimi (opsiyonel)
            </span>
            <input
              value={normalizedCurrencyCode}
              onChange={(event) => setCurrencyCode(event.target.value)}
              maxLength={3}
              placeholder="USD"
              className={`${fieldClass} font-mono uppercase`}
              style={fieldStyle}
            />
          </label>

          <label className="text-[13px]">
            <span className={labelClass} style={{ color: C.ink3 }}>
              Fallback gün sayısı
            </span>
            <input
              type="number"
              min={0}
              max={14}
              value={maxFallbackDays}
              onChange={(event) =>
                setMaxFallbackDays(Math.min(14, Math.max(0, Number(event.target.value) || 0)))
              }
              className={fieldClass}
              style={fieldStyle}
            />
          </label>

          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={() => void fetchRates()}
              disabled={loading || pulling}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[10px] border bg-white px-3 text-[13px] font-semibold transition disabled:opacity-50"
              style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
              Listele
            </button>
            <button
              type="button"
              onClick={() => void handlePull()}
              disabled={loading || pulling}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[13px] font-semibold text-white transition disabled:opacity-50"
              style={{ background: C.primary }}
            >
              {pulling ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <DownloadCloud className="h-4 w-4" aria-hidden />
              )}
              TCMB&apos;den çek
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <div
          className="rounded-[12px] px-4 py-3 text-[13px]"
          style={{ background: C.dangerSoft, color: '#b91c1c', border: `1px solid ${C.borderSoft}` }}
        >
          {error}
        </div>
      ) : null}
      {successMessage ? (
        <div
          className="flex items-center gap-2 rounded-[12px] px-4 py-3 text-[13px]"
          style={{ background: C.successSoft, color: '#15803d', border: `1px solid ${C.borderSoft}` }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          {successMessage}
        </div>
      ) : null}

      {data ? (
        <div
          className="rounded-[12px] px-4 py-3 text-[13px]"
          style={{ background: C.primarySoft, color: C.primaryStrong, border: `1px solid ${C.borderSoft}` }}
        >
          İstenen tarih: <strong>{data.requested_date}</strong> · Kullanılan tarih:{' '}
          <strong>{data.resolved_date}</strong>{' '}
          {data.used_fallback ? '(fallback uygulandı)' : '(doğrudan bulundu)'}
        </div>
      ) : null}

      {/* Kur tablosu */}
      <div className="overflow-hidden rounded-[16px]" style={ADMIN_SURFACE}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: 860, borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
            <thead>
              <tr>
                <th style={adminTh}>Tarih</th>
                <th style={adminTh}>Para</th>
                <th style={adminTh}>Kur tipi</th>
                <th style={{ ...adminTh, textAlign: 'right' }}>Birim</th>
                <th style={{ ...adminTh, textAlign: 'right' }}>Değer</th>
                <th style={adminTh}>Kaynak</th>
                <th style={adminTh}>Güncellendi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7}>
                    <div className="flex items-center justify-center gap-2 py-16 text-[13px]" style={{ color: C.ink3 }}>
                      <Loader2 className="h-5 w-5 animate-spin" style={{ color: C.primary }} />
                      Kur verileri yükleniyor…
                    </div>
                  </td>
                </tr>
              ) : !data || data.rates.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <div className="py-16 text-center text-[13px]" style={{ color: C.ink4 }}>
                      Bu seçim için kayıt bulunamadı.
                    </div>
                  </td>
                </tr>
              ) : (
                data.rates.map((row, i) => (
                  <tr
                    key={`${row.rate_date}-${row.currency_code}-${row.rate_type}`}
                    style={{ background: i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff' }}
                  >
                    <td style={{ ...adminTd, fontFamily: 'monospace', color: C.ink2 }}>{row.rate_date}</td>
                    <td style={adminTd}>
                      <span
                        className="rounded-md px-2 py-0.5 font-mono text-[12px] font-semibold"
                        style={{ background: C.neutralSoft, color: C.ink2 }}
                      >
                        {row.currency_code}
                      </span>
                    </td>
                    <td style={{ ...adminTd, color: C.ink2 }}>{row.rate_type}</td>
                    <td style={{ ...adminTd, textAlign: 'right', fontFamily: 'monospace', color: C.ink3 }}>
                      {row.unit}
                    </td>
                    <td style={{ ...adminTd, textAlign: 'right' }}>
                      <span className="font-mono font-semibold" style={{ color: C.ink }}>
                        {row.value}
                      </span>
                    </td>
                    <td style={{ ...adminTd, maxWidth: 320 }}>
                      <span className="block truncate text-[12px]" style={{ color: C.ink4 }} title={row.source_url}>
                        {row.source_url}
                      </span>
                    </td>
                    <td style={{ ...adminTd, fontSize: 12, color: C.ink3 }}>{row.updated_at ?? '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
