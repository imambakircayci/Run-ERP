'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, RefreshCw, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  getAdminFinanceCalendar,
  getAdminFinanceDayDetail,
} from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type {
  AdminFinanceCalendarDayCell,
  AdminFinanceCalendarResponse,
  AdminFinanceDayDetailResponse,
  AdminFinanceRangeTotals,
  AdminFinanceTenantDayRow,
} from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

const WEEKDAYS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pa'];

const YEAR_RANGE_BACK = 8;
const YEAR_RANGE_FORWARD = 1;

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function formatMoney(n: number, currency: string, compact = false) {
  if (compact && Math.abs(n) >= 1000) {
    return `${(n / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}k ${currency}`;
  }
  return (
    n.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ` ${currency}`
  );
}

function formatRangeTotalsLine(totals: AdminFinanceRangeTotals | undefined): string {
  if (!totals?.amounts?.length) return '—';
  return totals.amounts.map((a) => formatMoney(a.amount, a.currency)).join(' · ');
}

function userCountLine(totals: AdminFinanceRangeTotals | undefined): string {
  if (!totals) return '—';
  return `${totals.seat_count} kullanıcı`;
}

function sumCurrency(amounts: { currency: string; amount: number }[], cur: string): number {
  return amounts.filter((a) => a.currency === cur).reduce((s, a) => s + a.amount, 0);
}

function primaryAmount(amounts: { currency: string; amount: number }[]): { amount: number; currency: string } {
  if (!amounts.length) return { amount: 0, currency: 'TRY' };
  const trySum = sumCurrency(amounts, 'TRY');
  if (trySum !== 0 || amounts.some((a) => a.currency === 'TRY')) {
    return { amount: trySum, currency: 'TRY' };
  }
  const [first] = amounts;
  return { amount: first.amount, currency: first.currency };
}

type GridCell = { key: string; inMonth: boolean; label: number };

function buildCalendarGrid(year: number, month: number): GridCell[] {
  const mondayFirst = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const prevLast = new Date(year, month - 1, 0).getDate();
  const out: GridCell[] = [];

  for (let i = 0; i < mondayFirst; i++) {
    const dayNum = prevLast - mondayFirst + i + 1;
    const dt = new Date(year, month - 2, dayNum);
    out.push({ key: isoDate(dt), inMonth: false, label: dayNum });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month - 1, d);
    out.push({ key: isoDate(dt), inMonth: true, label: d });
  }
  let n = 1;
  while (out.length % 7 !== 0) {
    const dt = new Date(year, month, n++);
    out.push({ key: isoDate(dt), inMonth: false, label: dt.getDate() });
  }
  return out;
}

export default function AdminFinancePage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const now = new Date();
  const currentYear = now.getFullYear();
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [calendar, setCalendar] = useState<AdminFinanceCalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedIso, setSelectedIso] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminFinanceDayDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const yearOptions = useMemo(() => {
    const out: number[] = [];
    for (let y = currentYear - YEAR_RANGE_BACK; y <= currentYear + YEAR_RANGE_FORWARD; y++) {
      out.push(y);
    }
    return out;
  }, [currentYear]);

  const load = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setError('');
    try {
      setCalendar(await getAdminFinanceCalendar(systemKey, { year, month }));
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Takvim yüklenemedi.'));
      setCalendar(null);
    } finally {
      setLoading(false);
    }
  }, [systemKey, year, month]);

  useEffect(() => {
    void load();
  }, [load]);

  const grid = useMemo(() => buildCalendarGrid(year, month), [year, month]);
  const monthNameOnly = useMemo(
    () =>
      new Date(year, month - 1, 1).toLocaleDateString('tr-TR', {
        month: 'long',
      }),
    [year, month],
  );

  const todayIso = isoDate(new Date());

  const openDay = useCallback(
    async (iso: string, inMonth: boolean) => {
      if (!inMonth) return;
      setSelectedIso(iso);
      setDetail(null);
      if (!systemKey) return;
      setDetailLoading(true);
      try {
        setDetail(await getAdminFinanceDayDetail(systemKey, iso));
      } catch {
        setDetail(null);
      } finally {
        setDetailLoading(false);
      }
    },
    [systemKey],
  );

  function shiftMonth(delta: number) {
    const d = new Date(year, month - 1 + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth() + 1);
  }

  const ms = calendar?.month_summary;
  const ys = calendar?.year_summary;
  const hasPeriodSummaries = Boolean(ms && ys);

  return (
    <div className="min-h-screen bg-slate-50/90 px-4 py-8 text-slate-900">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Finans</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-text-heading">Tahsilat takvimi</h1>
            <p className="mt-2 max-w-xl text-sm text-slate-600">
              Takvimde yeşil tutar o gün tahsil edileni, sarı tutar o gün oluşup henüz tahsil edilmeyen (bekleyen)
              toplamı gösterir. Güne tıklayınca şirket kırılımı açılır; alttaki tablo ay/yıl özetidir.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <span className="whitespace-nowrap font-medium">Yıl</span>
              <select
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 shadow-sm outline-none ring-primary/20 focus:ring-2"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
            <Button type="button" variant="secondary" size="sm" onClick={() => void load()} loading={loading}>
              <RefreshCw className="h-4 w-4" />
              Yenile
            </Button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>
        )}

        {/* Takvim önce */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 sm:px-5">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              aria-label="Önceki ay"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <h2 className="text-base font-semibold capitalize text-slate-900 sm:text-lg">{monthNameOnly}</h2>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              aria-label="Sonraki ay"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-100 px-4 py-2 text-xs text-slate-600 sm:px-5">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
              Tahsil edilen
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
              Bekleyen (tahsil edilmemiş)
            </span>
          </div>

          <div className="grid grid-cols-7 gap-px bg-slate-200/80 p-2">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {w}
              </div>
            ))}
            {loading && !calendar ? (
              <div className="col-span-7 py-16 text-center text-sm text-slate-500">Yükleniyor...</div>
            ) : (
              grid.map((cell) => (
                <CalendarDay
                  key={`${cell.key}-${cell.inMonth}-${cell.label}`}
                  cell={cell}
                  data={calendar?.days[cell.key]}
                  isToday={cell.key === todayIso}
                  isSelected={selectedIso === cell.key}
                  onSelect={() => void openDay(cell.key, cell.inMonth)}
                />
              ))
            )}
          </div>
        </section>

        {/* Özet: tek tablo (kurumsal panel tarzı) */}
        {hasPeriodSummaries && ms && ys && (
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-4 py-3 sm:px-5">
              <h2 className="text-sm font-semibold text-slate-900">Dönem özeti</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Tahsil: ödeme onayı seçilen dönemde. Yeni bekleyen: oluşturulma tarihi o dönemde ve hâlâ onaysız.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <th className="whitespace-nowrap px-4 py-3 sm:px-5">Dönem</th>
                    <th className="whitespace-nowrap px-4 py-3 sm:px-5">Kalem</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right sm:px-5">Tutar</th>
                    <th className="whitespace-nowrap px-4 py-3 sm:px-5">Kullanıcı</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-white hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-medium text-slate-900 sm:px-5">
                      Seçili ay
                      <span className="mt-0.5 block text-xs font-normal text-slate-500">
                        {monthNameOnly} {year}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700 sm:px-5">Tahsil edilen</td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900 sm:px-5">
                      {formatRangeTotalsLine(ms.approved)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 sm:px-5">{userCountLine(ms.approved)}</td>
                  </tr>
                  <tr className="bg-white hover:bg-slate-50/80">
                    <td className="px-4 py-3 sm:px-5" />
                    <td className="px-4 py-3 text-slate-700 sm:px-5">Yeni bekleyen</td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900 sm:px-5">
                      {formatRangeTotalsLine(ms.pending_opened)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 sm:px-5">{userCountLine(ms.pending_opened)}</td>
                  </tr>
                  <tr className="bg-slate-50/50 hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900 sm:px-5">
                      {year} yılı
                      <span className="mt-0.5 block text-xs font-normal text-slate-500">1 Ocak — 31 Aralık</span>
                    </td>
                    <td className="px-4 py-3 text-slate-700 sm:px-5">Tahsil edilen</td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900 sm:px-5">
                      {formatRangeTotalsLine(ys.approved)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 sm:px-5">{userCountLine(ys.approved)}</td>
                  </tr>
                  <tr className="bg-slate-50/50 hover:bg-slate-50">
                    <td className="px-4 py-3 sm:px-5" />
                    <td className="px-4 py-3 text-slate-700 sm:px-5">Yeni bekleyen</td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900 sm:px-5">
                      {formatRangeTotalsLine(ys.pending_opened)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 sm:px-5">{userCountLine(ys.pending_opened)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {selectedIso && (
        <DayDetailModal
          iso={selectedIso}
          loading={detailLoading}
          detail={detail}
          onNavigateToCompany={() => {
            setSelectedIso(null);
            setDetail(null);
          }}
          onClose={() => {
            setSelectedIso(null);
            setDetail(null);
          }}
        />
      )}
    </div>
  );
}

function CalendarDay({
  cell,
  data,
  isToday,
  isSelected,
  onSelect,
}: {
  cell: GridCell;
  data?: AdminFinanceCalendarDayCell;
  isToday: boolean;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const tah = primaryAmount(data?.approved_amounts ?? []);
  const bek = primaryAmount(data?.pending_created_amounts ?? []);
  const hasData =
    tah.amount > 0 ||
    bek.amount > 0 ||
    (data?.approved_request_count ?? 0) > 0 ||
    (data?.pending_request_count ?? 0) > 0;

  const inner = (
    <>
      <span
        className={['text-sm font-semibold', cell.inMonth ? 'text-slate-900' : 'text-slate-400'].join(' ')}
      >
        {cell.label}
      </span>
      {cell.inMonth && hasData && (
        <div className="mt-auto space-y-1 leading-tight">
          {tah.amount > 0 && (
            <div className="flex items-center gap-1 text-emerald-800">
              <ChevronUp className="h-4 w-4 shrink-0 opacity-90" aria-hidden />
              <span
                className="min-w-0 truncate text-sm font-bold tabular-nums tracking-tight"
                title="Tahsil edilen tutar (onay bu gün)"
              >
                {formatMoney(tah.amount, tah.currency, true)}
              </span>
            </div>
          )}
          {bek.amount > 0 && (
            <div className="flex items-center gap-1 text-amber-800">
              <ChevronDown className="h-4 w-4 shrink-0 opacity-90" aria-hidden />
              <span
                className="min-w-0 truncate text-sm font-bold tabular-nums tracking-tight"
                title="Bekleyen tutar — henüz tahsil edilmedi (o gün oluşan)"
              >
                {formatMoney(bek.amount, bek.currency, true)}
              </span>
            </div>
          )}
          {(data?.approved_request_count ?? 0) + (data?.pending_request_count ?? 0) > 0 &&
            tah.amount === 0 &&
            bek.amount === 0 && (
              <span className="text-[11px] font-medium text-slate-500">{data?.approved_request_count} işlem</span>
            )}
        </div>
      )}
    </>
  );

  const shellClass = [
    'flex min-h-[118px] flex-col rounded-2xl border p-2.5 text-left transition',
    !cell.inMonth
      ? 'cursor-default border-transparent bg-slate-50/80 text-slate-400'
      : 'cursor-pointer border-slate-100 bg-slate-50/50 hover:border-slate-200 hover:bg-white',
    isSelected && cell.inMonth ? 'border-primary ring-2 ring-primary/25' : '',
    isToday && cell.inMonth && !isSelected ? 'ring-1 ring-primary/30' : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (!cell.inMonth) {
    return <div className={shellClass}>{inner}</div>;
  }
  return (
    <button type="button" onClick={onSelect} className={shellClass}>
      {inner}
    </button>
  );
}

function companiesTenantHref(tenantId: string) {
  const q = new URLSearchParams();
  q.set('tenant', tenantId);
  q.set('tab', 'license');
  return `/admin/companies?${q.toString()}`;
}

function DayDetailModal({
  iso,
  loading,
  detail,
  onClose,
  onNavigateToCompany,
}: {
  iso: string;
  loading: boolean;
  detail: AdminFinanceDayDetailResponse | null;
  onClose: () => void;
  onNavigateToCompany: () => void;
}) {
  const title = useMemo(
    () =>
      new Date(iso + 'T12:00:00').toLocaleDateString('tr-TR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    [iso],
  );

  const approvedCount = detail?.approved_by_tenant.length ?? 0;
  const pendingCount = detail?.pending_by_tenant.length ?? 0;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/40 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal
        className="flex max-h-[min(88vh,800px)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">Gün detayı</p>
            <h3 className="mt-1 truncate text-base font-semibold capitalize text-slate-900 sm:text-lg">{title}</h3>
            {!loading && detail && (approvedCount > 0 || pendingCount > 0) && (
              <p className="mt-1 text-xs text-slate-500">
                {approvedCount > 0 && <span>{approvedCount} tahsil</span>}
                {approvedCount > 0 && pendingCount > 0 && <span> · </span>}
                {pendingCount > 0 && <span>{pendingCount} bekleyen</span>}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            aria-label="Kapat"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Başlık hariç alan: çok satırda taşmayı önlemek için sabit max-yükseklik + kaydırma */}
        <div className="max-h-[calc(88vh-7.5rem)] min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {loading ? (
            <p className="py-12 text-center text-sm text-slate-500">Yükleniyor...</p>
          ) : !detail ? (
            <p className="py-12 text-center text-sm text-slate-500">Detay alınamadı.</p>
          ) : (
            <div className="space-y-8 pb-2">
              <TenantTableSection
                title="Tahsil edilen"
                rows={detail.approved_by_tenant}
                variant="emerald"
                emptyLabel="Kayıt yok."
                onCompanyNavigate={onNavigateToCompany}
              />
              <TenantTableSection
                title="Bekleyen"
                rows={detail.pending_by_tenant}
                variant="amber"
                emptyLabel="Kayıt yok."
                onCompanyNavigate={onNavigateToCompany}
              />
              {detail.approved_by_tenant.length === 0 && detail.pending_by_tenant.length === 0 && (
                <p className="py-8 text-center text-sm text-slate-500">Bu gün için kayıt yok.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TenantTableSection({
  title,
  rows,
  variant,
  emptyLabel,
  onCompanyNavigate,
}: {
  title: string;
  rows: AdminFinanceTenantDayRow[];
  variant: 'emerald' | 'amber';
  emptyLabel: string;
  onCompanyNavigate: () => void;
}) {
  const headBg = variant === 'emerald' ? 'bg-emerald-50/90' : 'bg-amber-50/90';
  const headText = variant === 'emerald' ? 'text-emerald-900' : 'text-amber-900';

  return (
    <div>
      <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
      {!rows.length ? (
        <p className="mt-2 text-sm text-slate-500">{emptyLabel}</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[480px] border-collapse text-sm">
            <thead className={cn('sticky top-0 z-[1] shadow-[0_1px_0_0_rgb(226_232_240)]', headBg)}>
              <tr className="text-left text-xs font-semibold uppercase tracking-wide">
                <th className={cn('px-3 py-2.5 sm:px-4', headText)}>Şirket</th>
                <th className={cn('px-3 py-2.5 text-right sm:px-4', headText)}>Tutar</th>
                <th className={cn('px-3 py-2.5 sm:px-4', headText)}>Kullanıcı</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {rows.map((row, idx) => (
                <tr key={`${row.tenant_id}-${row.currency}-${idx}`} className="hover:bg-slate-50/90">
                  <td className="max-w-[200px] px-3 py-2.5 font-medium sm:max-w-none sm:px-4">
                    <Link
                      href={companiesTenantHref(row.tenant_id)}
                      className="text-primary hover:underline"
                      onClick={() => onCompanyNavigate()}
                    >
                      {row.tenant_name}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900 sm:px-4">
                    {formatMoney(row.total_amount, row.currency)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-slate-600 sm:px-4">
                    {row.seat_count} kullanıcı · {row.currency}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
