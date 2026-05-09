'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download, Plus, RefreshCw, Search } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import {
  getBankAccountVoucherBalanceSummary,
  listBankAccounts,
  type BankAccountRow,
  type BankAccountVoucherBalanceRow,
} from '@/features/finance/services/accountingSetupApi';
import { listVoucherEntries, type VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';
import { bankFisListesiTipMetni, getBankFisTipFilterGroups, rowMatchesBankaFisTipFilter } from '@/features/finance/utils/bankaFisTypes';
import { cn } from '@/utils/cn';

type DateFilterMode = 'month' | 'week' | 'today' | 'range';
type MovementFilter = 'all' | 'in' | 'out';
type SortCol = 'date' | 'no' | 'fistip' | 'type' | 'desc' | 'status' | 'amount';

type ListeRow = {
  id: string;
  tarih: string;
  tarihDisp: string;
  belge: string;
  tur: 'in' | 'out';
  fisTipLabel: string;
  bankaHesapAdi: string;
  bankAccountId: string | null;
  aciklama: string;
  statusLabel: 'onaylı' | 'taslak' | 'diğer';
  tutar: number;
  currencyCode: string;
  raw: VoucherEntryResponse;
};

function getPresetDateRange(mode: 'month' | 'week' | 'today'): { from: string; to: string } {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const to = ymd(now);
  if (mode === 'today') return { from: to, to };
  if (mode === 'week') {
    const d = new Date(now);
    const day = d.getDay();
    const diff = (day + 6) % 7;
    d.setDate(d.getDate() - diff);
    return { from: ymd(d), to };
  }
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { from: ymd(first), to: ymd(last) };
}

function resolveDocumentDateRange(
  dateFilter: DateFilterMode,
  customFrom: string,
  customTo: string,
): { from: string; to: string } {
  if (dateFilter !== 'range') {
    return getPresetDateRange(dateFilter);
  }
  let a = customFrom.trim();
  let b = customTo.trim();
  if (!a || !b) {
    return getPresetDateRange('month');
  }
  if (a > b) {
    const t = a;
    a = b;
    b = t;
  }
  return { from: a, to: b };
}

function docNorm(v: VoucherEntryResponse): string {
  const d = v.document_date as unknown as string;
  if (!d) return '';
  if (typeof d === 'string' && d.length >= 10) return d.slice(0, 10);
  return String(d).slice(0, 10);
}

function tarihDisp(ymd: string): string {
  const p = ymd.split('-');
  if (p.length !== 3) return ymd;
  return `${p[2]}.${p[1]}.${p[0]}`;
}

function movementInOut(v: VoucherEntryResponse, perspectiveBankId?: string): 'in' | 'out' {
  const dc = (v.dc_indicator ?? '').trim();
  let base: 'in' | 'out' = 'in';
  if (dc === 'A') base = 'out';
  else if (dc === 'B') base = 'in';
  else if (v.voucher_type === 'VIRMAN_CASH_BANK') {
    base = v.virman_from_bank === true ? 'out' : 'in';
  }
  const pid = perspectiveBankId?.trim();
  const bid = v.bank_account_id?.trim() ?? '';
  const cbid = v.counter_bank_account_id?.trim() ?? '';
  if (
    pid &&
    v.voucher_type === 'BANK_PAYMENT' &&
    cbid === pid &&
    bid !== '' &&
    bid !== pid
  ) {
    return base === 'in' ? 'out' : 'in';
  }
  return base;
}

function statusLabel(v: VoucherEntryResponse): ListeRow['statusLabel'] {
  if (v.status === 'APPROVED') return 'onaylı';
  if (v.status === 'DRAFT') return 'taslak';
  return 'diğer';
}

function mapToListeRow(
  v: VoucherEntryResponse,
  selectedAccountId: string,
  accountById: Map<string, BankAccountRow>,
): ListeRow | null {
  const bid = v.bank_account_id?.trim() || '';
  const cbid = v.counter_bank_account_id?.trim() || '';
  if (!selectedAccountId) return null;
  if (bid !== selectedAccountId && cbid !== selectedAccountId) return null;

  const j = accountById.get(selectedAccountId);
  const tarih = docNorm(v);
  const belge = v.document_number_10
    ? `${v.fiscal_year}/${v.series_code}/${v.document_number_10}`
    : `${v.series_code} · taslak`;
  const aciklama =
    (v.header_text && v.header_text.trim()) ||
    v.lines?.[0]?.description?.trim() ||
    v.voucher_type;
  const tutar = Number(v.amount_local);
  return {
    id: v.id,
    tarih,
    tarihDisp: tarih ? tarihDisp(tarih) : '—',
    belge,
    tur: movementInOut(v, selectedAccountId),
    fisTipLabel: bankFisListesiTipMetni(v),
    bankaHesapAdi: j?.name ?? '—',
    bankAccountId: v.bank_account_id ?? null,
    aciklama,
    statusLabel: statusLabel(v),
    tutar: Number.isFinite(tutar) ? tutar : 0,
    currencyCode: v.currency_code || 'TRY',
    raw: v,
  };
}

function parseBal(s: string | undefined): number {
  if (s == null || s === '') return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function fmtMoney(n: number, currency: string): string {
  const sym = currency === 'TRY' ? '₺' : `${currency} `;
  return `${sym}${Math.abs(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function FinanceBankaListePage() {
  const [bankAccounts, setBankAccounts] = useState<BankAccountRow[]>([]);
  const [balanceRows, setBalanceRows] = useState<BankAccountVoucherBalanceRow[]>([]);
  const [selectedBankAccountId, setSelectedBankAccountId] = useState('');
  const [vouchers, setVouchers] = useState<VoucherEntryResponse[]>([]);
  const [loadMeta, setLoadMeta] = useState(true);
  const [loadV, setLoadV] = useState(false);

  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilterMode>('month');
  const [customDateFrom, setCustomDateFrom] = useState('');
  const [customDateTo, setCustomDateTo] = useState('');
  const [typeFilter, setTypeFilter] = useState<MovementFilter>('all');
  /** Boş veya `getBankFisTipFilterGroups` değerleri */
  const [fisTipFilter, setFisTipFilter] = useState('');

  const [sortCol, setSortCol] = useState<SortCol>('date');
  const [sortAsc, setSortAsc] = useState(false);

  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [openDetailId, setOpenDetailId] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const { from, to } = useMemo(
    () => resolveDocumentDateRange(dateFilter, customDateFrom, customDateTo),
    [dateFilter, customDateFrom, customDateTo],
  );

  const periodRangeLabel = useMemo(() => `${tarihDisp(from)} – ${tarihDisp(to)}`, [from, to]);

  const bankFisTipFilterGroups = useMemo(() => getBankFisTipFilterGroups(), []);

  const bankAccountById = useMemo(() => {
    const m = new Map<string, BankAccountRow>();
    for (const j of bankAccounts) m.set(j.id, j);
    return m;
  }, [bankAccounts]);

  const selectedBankAccount = useMemo(
    () => bankAccounts.find((j) => j.id === selectedBankAccountId) ?? null,
    [bankAccounts, selectedBankAccountId],
  );

  useEffect(() => {
    let c = false;
    void (async () => {
      setLoadMeta(true);
      try {
        const [j, bal] = await Promise.all([listBankAccounts(), getBankAccountVoucherBalanceSummary()]);
        if (c) return;
        const active = j.filter((x) => x.is_active);
        setBankAccounts(active);
        setBalanceRows(bal);
        if (active.length === 1) {
          setSelectedBankAccountId(active[0].id);
        }
      } catch {
        if (!c) {
          setBankAccounts([]);
          setBalanceRows([]);
        }
      } finally {
        if (!c) setLoadMeta(false);
      }
    })();
    return () => {
      c = true;
    };
  }, []);

  const fetchVouchers = useCallback(async () => {
    if (!selectedBankAccountId) {
      setVouchers([]);
      return;
    }
    setLoadV(true);
    try {
      const rows = await listVoucherEntries({
        limit: 1000,
        skip: 0,
        bank_account_id: selectedBankAccountId,
        document_date_from: from,
        document_date_to: to,
      });
      setVouchers(rows.filter((r) => r.status !== 'CANCELLED'));
    } catch {
      setVouchers([]);
    } finally {
      setLoadV(false);
    }
  }, [selectedBankAccountId, from, to]);

  useEffect(() => {
    void fetchVouchers();
  }, [fetchVouchers]);

  useEffect(() => {
    setSelected(new Set());
    setOpenDetailId(null);
  }, [selectedBankAccountId]);

  const rows = useMemo(() => {
    if (!selectedBankAccountId) return [];
    const list: ListeRow[] = [];
    for (const v of vouchers) {
      const r = mapToListeRow(v, selectedBankAccountId, bankAccountById);
      if (r) list.push(r);
    }
    return list;
  }, [vouchers, bankAccountById, selectedBankAccountId]);

  const filteredBase = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (fisTipFilter && !rowMatchesBankaFisTipFilter(r.raw, fisTipFilter)) return false;
      if (!q) return true;
      const amt = String(r.tutar);
      const tip = r.fisTipLabel.toLowerCase();
      const ctn = (r.raw.cash_trans_type_num ?? '').trim().toLowerCase();
      return (
        r.aciklama.toLowerCase().includes(q) ||
        r.belge.toLowerCase().includes(q) ||
        amt.includes(q) ||
        tip.includes(q) ||
        ctn.includes(q)
      );
    });
  }, [rows, search, fisTipFilter]);

  const filtered = useMemo(() => {
    return filteredBase.filter((r) => {
      if (typeFilter === 'in' && r.tur !== 'in') return false;
      if (typeFilter === 'out' && r.tur !== 'out') return false;
      return true;
    });
  }, [filteredBase, typeFilter]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      let va: string | number = '';
      let vb: string | number = '';
      switch (sortCol) {
        case 'date':
          va = a.tarih;
          vb = b.tarih;
          break;
        case 'no':
          va = a.belge;
          vb = b.belge;
          break;
        case 'fistip':
          va = a.fisTipLabel;
          vb = b.fisTipLabel;
          break;
        case 'type':
          va = a.tur;
          vb = b.tur;
          break;
        case 'desc':
          va = a.aciklama;
          vb = b.aciklama;
          break;
        case 'status':
          va = a.statusLabel;
          vb = b.statusLabel;
          break;
        case 'amount':
          va = a.tutar;
          vb = b.tutar;
          break;
        default:
          break;
      }
      if (typeof va === 'number' && typeof vb === 'number') {
        if (va < vb) return sortAsc ? -1 : 1;
        if (va > vb) return sortAsc ? 1 : -1;
        return 0;
      }
      const sa = String(va);
      const sb = String(vb);
      if (sa < sb) return sortAsc ? -1 : 1;
      if (sa > sb) return sortAsc ? 1 : -1;
      return 0;
    });
    return arr;
  }, [filtered, sortCol, sortAsc]);

  const periodStats = useMemo(() => {
    let gin = 0;
    let gout = 0;
    let nin = 0;
    let nout = 0;
    const curSet = new Set<string>();
    for (const r of filtered) {
      curSet.add(r.currencyCode);
      if (r.tur === 'in') {
        gin += r.tutar;
        nin += 1;
      } else {
        gout += r.tutar;
        nout += 1;
      }
    }
    const mixed = curSet.size > 1;
    const primaryCur = filtered[0]?.currencyCode ?? selectedBankAccount?.currency_code ?? 'TRY';
    return { gin, gout, net: gin - gout, nin, nout, mixed, primaryCur };
  }, [filtered, selectedBankAccount?.currency_code]);

  const totalBakiyeSum = useMemo(() => {
    if (!selectedBankAccountId) return { sum: 0, mixed: false, cur: 'TRY' as string };
    const b = balanceRows.find((x) => x.bank_account_id === selectedBankAccountId);
    const j = bankAccountById.get(selectedBankAccountId);
    const cur = (j?.currency_code || 'TRY').toUpperCase();
    return {
      sum: b ? parseBal(b.bakiye) : 0,
      mixed: false,
      cur,
    };
  }, [balanceRows, selectedBankAccountId, bankAccountById]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const pageSafe = Math.min(page, pageCount);
  const slice = sorted.slice((pageSafe - 1) * pageSize, pageSafe * pageSize);

  useEffect(() => {
    setPage(1);
  }, [search, selectedBankAccountId, dateFilter, customDateFrom, customDateTo, typeFilter, fisTipFilter, sortCol, sortAsc, pageSize]);

  const onDatePresetChange = useCallback((next: DateFilterMode) => {
    setDateFilter(next);
    if (next === 'range') {
      const cur = getPresetDateRange('month');
      setCustomDateFrom(cur.from);
      setCustomDateTo(cur.to);
    }
  }, []);

  const setChipFilter = useCallback((f: MovementFilter) => {
    setTypeFilter(f);
  }, []);

  const toggleSort = useCallback(
    (col: SortCol) => {
      if (sortCol === col) {
        setSortAsc((a) => !a);
      } else {
        setSortCol(col);
        setSortAsc(col === 'date' ? false : true);
      }
    },
    [sortCol],
  );

  const toggleSelect = useCallback((id: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const toggleSelectAllPage = useCallback(
    (checked: boolean) => {
      setSelected((prev) => {
        const next = new Set(prev);
        for (const r of slice) {
          if (checked) next.add(r.id);
          else next.delete(r.id);
        }
        return next;
      });
    },
    [slice],
  );

  const clearSelection = useCallback(() => {
    setSelected(new Set());
  }, []);

  const defterHref = selectedBankAccountId
    ? `/dashboard/finance-management/banka/defter?bank_account_id=${encodeURIComponent(selectedBankAccountId)}`
    : '/dashboard/finance-management/banka/defter';

  const exportCsv = useCallback(() => {
    const useRows = selected.size > 0 ? sorted.filter((r) => selected.has(r.id)) : sorted;
    const headers = ['Tarih', 'Fiş no', 'Fiş tipi', 'Yön', 'Açıklama', 'Durum', 'Tutar', 'PB'];
    const lines = useRows.map((r) =>
      [
        r.tarihDisp,
        r.belge,
        `"${r.fisTipLabel.replace(/"/g, '""')}"`,
        r.tur === 'in' ? 'Tahsilat' : 'Ödeme',
        `"${r.aciklama.replace(/"/g, '""')}"`,
        r.statusLabel,
        r.tutar.toFixed(2),
        r.currencyCode,
      ].join(','),
    );
    const blob = new Blob([`\uFEFF${headers.join(',')}\n${lines.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'banka-listesi.csv';
    a.click();
    URL.revokeObjectURL(url);
  }, [selected, sorted]);

  const allPageSelected = slice.length > 0 && slice.every((r) => selected.has(r.id));
  const somePageSelected = slice.some((r) => selected.has(r.id));

  const loading = loadMeta || (Boolean(selectedBankAccountId) && loadV);

  const sortArrow = (col: SortCol) => {
    if (sortCol !== col) return '↕';
    return sortAsc ? '↑' : '↓';
  };

  const Th = ({
    col,
    children,
    className,
  }: {
    col: SortCol;
    children: ReactNode;
    className?: string;
  }) => (
    <th
      className={cn(
        'cursor-pointer select-none whitespace-nowrap border-b border-slate-200 bg-slate-50/80 px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-text-muted hover:text-text-heading',
        sortCol === col && 'text-primary',
        className,
      )}
      onClick={() => toggleSort(col)}
    >
      {children}{' '}
      <span className={cn('ml-0.5 text-[10px] opacity-40', sortCol === col && 'opacity-100 text-primary')}>
        {sortArrow(col)}
      </span>
    </th>
  );

  const tableColCount = 8;

  return (
    <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col bg-slate-50/90 print:h-auto print:min-h-0">
      <div className="flex w-full min-w-0 min-h-0 flex-1 flex-col gap-4 px-4 py-4 sm:gap-5 sm:px-5 sm:py-5 lg:px-8 lg:py-6 print:h-auto print:flex-none print:px-0 print:py-0">
      <div>
        <h1 className="text-lg font-semibold text-text-heading">Banka listesi</h1>
        <p className="mt-1 text-sm text-text-muted">
          Önce banka hesabını seçin; ardından dönem özeti ve hareketler görüntülenir.
        </p>
      </div>

      <Card className="rounded-2xl border-slate-200/90 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <label htmlFor="banka-hesabi-select" className="block text-xs font-semibold text-text-heading">
              Banka hesabı
            </label>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
              <select
                id="banka-hesabi-select"
                value={selectedBankAccountId}
                onChange={(e) => setSelectedBankAccountId(e.target.value)}
                disabled={loadMeta || bankAccounts.length === 0}
                className="h-11 min-h-[2.75rem] w-full min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-text-heading shadow-[0_1px_2px_rgba(15,23,42,0.04)] focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-slate-50"
              >
                <option value="">— Banka hesabı seçin —</option>
                {bankAccounts.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.name}
                    {j.currency_code ? ` · ${j.currency_code}` : ''}
                  </option>
                ))}
              </select>
              <Link
                href={defterHref}
                className="inline-flex h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-primary/35 bg-primary-soft/50 px-4 text-sm font-medium text-primary shadow-sm transition-colors hover:bg-primary-soft/80 hover:text-primary"
              >
                Banka defteri
              </Link>
            </div>
            {bankAccounts.length === 0 && !loadMeta ? (
              <p className="text-sm text-text-muted">
                Tanımlı banka hesabı yok.{' '}
                <Link href="/dashboard/finance-management/banka/tanimlar" className="font-semibold text-primary hover:underline">
                  Banka tanımları
                </Link>
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1 text-xs text-text-muted">
              {periodRangeLabel}
            </span>
            <Link
              href="/dashboard/finance-management/banka/tanimlar"
              className="text-xs font-medium text-primary hover:underline"
            >
              Banka hesabı oluştur
            </Link>
          </div>
        </div>
      </Card>

      {!selectedBankAccountId ? (
        <Card className="rounded-2xl border-dashed border-slate-200/90 bg-slate-50/40 p-8 text-center text-sm text-text-muted">
          Hareketleri görmek için üstten bir <strong className="text-text-heading">banka hesabı</strong> seçin.
        </Card>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 sm:gap-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <button
              type="button"
              onClick={() => setChipFilter('all')}
              className={cn(
                'rounded-2xl border border-slate-200/90 bg-white p-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-primary/30',
                typeFilter === 'all' && 'border-primary/40 bg-primary-soft/50 ring-1 ring-primary/20',
              )}
            >
              <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Tüm hareketler</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-primary">{filteredBase.length}</div>
              <div className="mt-0.5 text-[10px] text-text-muted">{periodRangeLabel}</div>
            </button>
            <button
              type="button"
              onClick={() => setChipFilter('in')}
              className={cn(
                'rounded-2xl border border-slate-200/90 bg-white p-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-primary/30',
                typeFilter === 'in' && 'border-primary/40 bg-primary-soft/50 ring-1 ring-primary/20',
              )}
            >
              <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Toplam giriş</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-emerald-700">
                {periodStats.mixed ? '—' : fmtMoney(periodStats.gin, periodStats.primaryCur)}
              </div>
              <div className="mt-0.5 text-[10px] text-text-muted">{periodStats.nin} tahsilat</div>
            </button>
            <button
              type="button"
              onClick={() => setChipFilter('out')}
              className={cn(
                'rounded-2xl border border-slate-200/90 bg-white p-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-primary/30',
                typeFilter === 'out' && 'border-primary/40 bg-primary-soft/50 ring-1 ring-primary/20',
              )}
            >
              <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Toplam çıkış</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-red-700">
                {periodStats.mixed ? '—' : fmtMoney(periodStats.gout, periodStats.primaryCur)}
              </div>
              <div className="mt-0.5 text-[10px] text-text-muted">{periodStats.nout} ödeme</div>
            </button>
            <div className="rounded-2xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Net bakiye</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-primary">
                {periodStats.mixed ? '—' : fmtMoney(periodStats.net, periodStats.primaryCur)}
              </div>
              <div className="mt-0.5 text-[10px] text-text-muted">Dönem neti</div>
            </div>
            <div className="col-span-2 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] md:col-span-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Hesap bakiyesi</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-text-heading">
                {fmtMoney(totalBakiyeSum.sum, totalBakiyeSum.cur)}
              </div>
              <div className="mt-0.5 text-[10px] text-text-muted">Onaylı fiş bakiyesi</div>
            </div>
          </div>

          <Card className="rounded-2xl border-slate-200/90 p-4 sm:p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => void fetchVouchers()}
                  disabled={loading}
                  className="shrink-0"
                >
                  <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} aria-hidden />
                  Yenile
                </Button>
                <button
                  type="button"
                  onClick={exportCsv}
                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-text-heading shadow-sm hover:bg-slate-50"
                >
                  <Download className="h-4 w-4" aria-hidden />
                  Dışa aktar
                </button>
                <Link
                  href={defterHref}
                  className={cn(
                    'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-5 text-sm font-medium transition-all duration-200',
                    'bg-gradient-to-r from-primary to-primary-hover text-white',
                    'shadow-[0_16px_35px_rgba(0,102,204,0.26)] hover:shadow-[0_20px_45px_rgba(0,102,204,0.34)] hover:-translate-y-0.5',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                  )}
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  Yeni fiş
                </Link>
              </div>
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 lg:justify-end">
                <select
                  value={fisTipFilter}
                  onChange={(e) => setFisTipFilter(e.target.value)}
                  disabled={loading}
                  className="h-10 min-w-[min(100%,14rem)] shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-xs text-text-heading shadow-sm focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20"
                  aria-label="Fiş tipi süz"
                >
                  <option value="">Tüm fiş tipleri</option>
                  {bankFisTipFilterGroups.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <div className="relative min-w-[180px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Açıklama, fiş no, fiş tipi veya tutar…"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)] focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <select
                  value={dateFilter}
                  onChange={(e) => onDatePresetChange(e.target.value as DateFilterMode)}
                  className="h-10 shrink-0 rounded-lg border border-slate-200 bg-slate-50/80 px-3 text-xs text-text-muted focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20"
                  aria-label="Dönem"
                >
                  <option value="month">Bu ay</option>
                  <option value="week">Bu hafta</option>
                  <option value="today">Bugün</option>
                  <option value="range">Tarih aralığı</option>
                </select>
                {dateFilter === 'range' ? (
                  <>
                    <input
                      type="date"
                      value={customDateFrom}
                      onChange={(e) => setCustomDateFrom(e.target.value)}
                      className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-xs text-text-heading shadow-sm focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20"
                      aria-label="Başlangıç tarihi"
                    />
                    <span className="text-xs text-text-muted">—</span>
                    <input
                      type="date"
                      value={customDateTo}
                      onChange={(e) => setCustomDateTo(e.target.value)}
                      className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-xs text-text-heading shadow-sm focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20"
                      aria-label="Bitiş tarihi"
                    />
                  </>
                ) : null}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              {(['all', 'in', 'out'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setChipFilter(k)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs font-medium text-text-muted transition-colors',
                    typeFilter === k && 'border-primary/50 bg-primary-soft/70 text-primary',
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full bg-slate-400',
                      k === 'all' && 'bg-primary',
                      k === 'in' && 'bg-emerald-600',
                      k === 'out' && 'bg-red-600',
                    )}
                  />
                  {k === 'all' ? 'Tümü' : k === 'in' ? 'Giriş' : 'Çıkış'}
                </button>
              ))}
            </div>
          </Card>

          <div
            className={cn(
              'hidden flex-wrap items-center gap-2 rounded-2xl border border-slate-200/90 bg-primary-soft/40 px-4 py-2.5 text-xs text-primary',
              selected.size > 0 && 'flex',
            )}
          >
            <span>{selected.size} fiş seçili</span>
            <Button type="button" variant="secondary" size="sm" onClick={() => window.print()}>
              Yazdır
            </Button>
            <Button type="button" variant="secondary" size="sm" disabled title="Yakında">
              PDF indir
            </Button>
            <Button type="button" variant="ghost" size="sm" className="text-red-700" onClick={clearSelection}>
              Seçimi kaldır
            </Button>
          </div>

          <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border-slate-200/90 p-0 print:flex-none print:border-0">
            <div className="min-h-0 flex-1 overflow-auto print:overflow-visible">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead className="sticky top-0 z-[1] border-b border-slate-200 bg-slate-50/95 backdrop-blur-sm">
                  <tr>
                    <th className="w-10 border-b border-slate-200 bg-slate-50/80 px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = !allPageSelected && somePageSelected;
                        }}
                        onChange={(e) => toggleSelectAllPage(e.target.checked)}
                        className="h-4 w-4 cursor-pointer accent-primary"
                        aria-label="Sayfadaki tümü"
                      />
                    </th>
                    <Th col="date">Tarih</Th>
                    <Th col="no">Fiş no</Th>
                    <Th col="fistip">Fiş tipi</Th>
                    <Th col="type">Yön</Th>
                    <Th col="desc">Açıklama</Th>
                    <Th col="status">Durum</Th>
                    <Th col="amount" className="text-right">
                      Tutar
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={tableColCount} className="px-4 py-10 text-center text-text-muted">
                        Yükleniyor…
                      </td>
                    </tr>
                  ) : slice.length === 0 ? (
                    <tr>
                      <td colSpan={tableColCount} className="px-4 py-10 text-center text-text-muted">
                        Bu dönemde kayıt yok.
                      </td>
                    </tr>
                  ) : (
                    slice.flatMap((r) => {
                      const open = openDetailId === r.id;
                      const entryHref = `/dashboard/finance-management/banka/defter?bank_account_id=${encodeURIComponent(
                        selectedBankAccountId,
                      )}&entry_id=${encodeURIComponent(r.id)}`;
                      const mainRow = (
                        <tr
                          key={r.id}
                          className={cn(
                            'cursor-pointer border-b border-slate-100/90 transition-colors hover:bg-slate-50/80',
                            selected.has(r.id) && 'bg-primary-soft/40',
                          )}
                          onClick={(e) => {
                            const t = e.target as HTMLElement;
                            if (t.closest('input[type="checkbox"]') || t.closest('a')) return;
                            setOpenDetailId((id) => (id === r.id ? null : r.id));
                          }}
                        >
                          <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selected.has(r.id)}
                              onChange={(e) => toggleSelect(r.id, e.target.checked)}
                              className="h-4 w-4 cursor-pointer accent-primary"
                            />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2 tabular-nums text-text-body">{r.tarihDisp}</td>
                          <td className="px-4 py-2 font-mono text-xs">
                            <Link href={entryHref} className="font-medium text-primary hover:underline">
                              {r.belge}
                            </Link>
                          </td>
                          <td
                            className="max-w-[14rem] px-3 py-2 text-xs leading-snug text-text-body"
                            title={r.fisTipLabel}
                          >
                            {r.fisTipLabel}
                          </td>
                          <td className="px-4 py-2">
                            <span
                              className={cn(
                                'inline-flex rounded-lg px-2 py-0.5 text-xs font-medium',
                                r.tur === 'in'
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : 'bg-red-50 text-red-800',
                              )}
                            >
                              {r.tur === 'in' ? '↓ Tahsilat' : '↑ Ödeme'}
                            </span>
                          </td>
                          <td className="max-w-[220px] truncate px-4 py-2 text-text-body" title={r.aciklama}>
                            {r.aciklama}
                          </td>
                          <td className="px-4 py-2">
                            <span
                              className={cn(
                                'inline-flex rounded-lg px-2 py-0.5 text-xs font-medium',
                                r.statusLabel === 'onaylı' && 'bg-slate-100 text-emerald-800',
                                r.statusLabel === 'taslak' && 'bg-amber-50 text-amber-900',
                                r.statusLabel === 'diğer' && 'bg-slate-100 text-text-muted',
                              )}
                            >
                              {r.statusLabel}
                            </span>
                          </td>
                          <td
                            className={cn(
                              'whitespace-nowrap px-4 py-2 text-right font-mono text-sm font-medium tabular-nums',
                              r.tur === 'in' ? 'text-emerald-700' : 'text-red-700',
                            )}
                          >
                            {r.tur === 'in' ? '+' : '-'}
                            {fmtMoney(r.tutar, r.currencyCode)}
                          </td>
                        </tr>
                      );
                      const detailRow = open ? (
                        <tr
                          key={`${r.id}-det`}
                          className="border-b border-slate-100/90 bg-slate-50/60"
                        >
                          <td colSpan={tableColCount} className="p-0">
                            <div className="grid grid-cols-2 gap-3 px-10 py-3 md:grid-cols-4">
                              <div className="text-xs">
                                <div className="mb-0.5 text-text-muted">Fiş tipi</div>
                                <div className="font-medium text-text-heading">
                                  {bankFisListesiTipMetni(r.raw)}
                                </div>
                              </div>
                              <div className="text-xs">
                                <div className="mb-0.5 text-text-muted">Belge türü (seri)</div>
                                <div className="font-medium text-text-heading">{r.raw.series_code || '—'}</div>
                              </div>
                              <div className="text-xs">
                                <div className="mb-0.5 text-text-muted">Hareket kodu</div>
                                <div className="font-medium text-text-heading">
                                  {r.raw.cash_trans_type_num?.trim() || '—'}
                                </div>
                              </div>
                              <div className="text-xs">
                                <div className="mb-0.5 text-text-muted">Para birimi</div>
                                <div className="font-medium text-text-heading">{r.currencyCode}</div>
                              </div>
                              <div className="text-xs">
                                <div className="mb-0.5 text-text-muted">Oluşturan</div>
                                <div className="font-medium text-text-heading">
                                  {r.raw.created_by_display?.trim() || '—'}
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null;
                      return detailRow ? [mainRow, detailRow] : [mainRow];
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="mt-auto flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 text-xs text-text-muted shadow-[0_1px_2px_rgba(15,23,42,0.04)] print:hidden">
            <div>
              {sorted.length} kayıt · gösterilen:{' '}
              {sorted.length > 0 ? `${(pageSafe - 1) * pageSize + 1}–${Math.min(pageSafe * pageSize, sorted.length)}` : '—'}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span>Sayfa başına:</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="h-8 rounded-lg border border-slate-200 bg-slate-50/80 px-2 text-xs focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                {[10, 25, 50].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={pageSafe <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-text-muted hover:border-primary/40 hover:text-primary disabled:opacity-40"
                >
                  ‹
                </button>
                <span className="min-w-[4rem] px-2 text-center text-text-heading">
                  {pageSafe} / {pageCount}
                </span>
                <button
                  type="button"
                  disabled={pageSafe >= pageCount}
                  onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-text-muted hover:border-primary/40 hover:text-primary disabled:opacity-40"
                >
                  ›
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
