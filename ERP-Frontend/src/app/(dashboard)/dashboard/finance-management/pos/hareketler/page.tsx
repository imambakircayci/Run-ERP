'use client';

/**
 * POS Hareketleri — POS marker'lı (header_text "POS:%") voucher tablosu.
 *
 * Çek ekranı pattern'i: satıra tıklayınca sağdan kayan **DetailDrawer** açılır;
 * BEKLEYEN için "Bankaya Gönder" aksiyonu komisyon voucher'ı yazıp durumu
 * AKTARILDI olarak günceller.
 *
 * Backend:
 *   - GET  /api/v1/pos/movements?pos_terminal_id=&date_from=&date_to=&limit=
 *   - GET  /api/v1/pos/terminals
 *   - POST /api/v1/pos/movements/{voucher_id}/settle  (BEKLEYEN → AKTARILDI)
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  CreditCard,
  Landmark,
  MinusCircle,
  Plus,
  PlusCircle,
  RotateCw,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  listBankAccounts,
  type BankAccountRow,
} from '@/features/finance/services/accountingSetupApi';
import {
  listPosMovements,
  listPosTerminals,
  settlePosReceipt,
  type PosMovementRow,
  type PosTerminalRow,
} from '@/features/pos/services/posApi';

/* ------------------------- helpers ------------------------- */

function fmtMoney(value: number, currency: string = 'TRY'): string {
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function daysFromToday(iso: string | null | undefined): number {
  if (!iso) return 0;
  try {
    const d = new Date(iso);
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    d.setHours(0, 0, 0, 0);
    return Math.floor((d.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  } catch {
    return 0;
  }
}

function commissionForTerminal(t: PosTerminalRow | undefined | null, gross: number): number {
  if (!t || !Number.isFinite(gross) || gross <= 0) return 0;
  if (t.commission_type === 'fixed') {
    return Number.parseFloat(t.commission_fixed) || 0;
  }
  const rate = Number.parseFloat(t.commission_rate) || 0;
  return Math.round(((gross * rate) / 100) * 100) / 100;
}

function extractPosCode(headerText: string | null): string | null {
  if (!headerText) return null;
  const m = /^POS:([A-Z0-9_\-]+)/.exec(headerText.trim());
  return m ? m[1] : null;
}

function stripMarkers(headerText: string | null): string {
  if (!headerText) return '';
  return headerText
    .replace(/^POS:[A-Z0-9_\-]+\s*·?\s*/, '')
    .replace(/\[BEKLEYEN\]/g, '')
    .replace(/\[AKTARILDI\]/g, '')
    .trim();
}

/* =========================== PAGE =========================== */

export default function PosHareketleriPage() {
  return (
    <Suspense
      fallback={<div className="p-6 text-[13px] text-[color:var(--ink-3)]">Yükleniyor…</div>}
    >
      <Inner />
    </Suspense>
  );
}

function Inner() {
  const sp = useSearchParams();
  const initialTerminalId = sp.get('pos_terminal_id') ?? '';

  const [terminals, setTerminals] = useState<PosTerminalRow[]>([]);
  const [banks, setBanks] = useState<BankAccountRow[]>([]);
  const [movements, setMovements] = useState<PosMovementRow[]>([]);
  const [terminalFilter, setTerminalFilter] = useState<string>(initialTerminalId || 'hepsi');
  const [loading, setLoading] = useState(true);
  const [loadingM, setLoadingM] = useState(false);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<PosMovementRow | null>(null);

  const loadRefs = useCallback(async () => {
    try {
      const [t, b] = await Promise.all([
        listPosTerminals(),
        listBankAccounts().catch(() => [] as BankAccountRow[]),
      ]);
      setTerminals(t);
      setBanks(b);
    } catch {
      // ignore
    }
  }, []);

  const loadMovements = useCallback(async () => {
    setLoadingM(true);
    try {
      const out = await listPosMovements({
        pos_terminal_id: terminalFilter !== 'hepsi' ? terminalFilter : undefined,
        limit: 500,
      });
      setMovements(out);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'POS hareketleri yüklenemedi.');
      setMovements([]);
    } finally {
      setLoadingM(false);
    }
  }, [terminalFilter]);

  useEffect(() => {
    setLoading(true);
    Promise.all([loadRefs(), loadMovements()]).finally(() => setLoading(false));
  }, [loadRefs, loadMovements]);

  useEffect(() => {
    if (initialTerminalId && initialTerminalId !== terminalFilter) {
      setTerminalFilter(initialTerminalId);
    }
  }, [initialTerminalId, terminalFilter]);

  const terminalsByCode = useMemo(
    () => Object.fromEntries(terminals.map((t) => [t.code, t])),
    [terminals],
  );
  const bankMap = useMemo(() => Object.fromEntries(banks.map((b) => [b.id, b])), [banks]);

  const selectedTerminal = useMemo(
    () => (terminalFilter !== 'hepsi' ? terminals.find((t) => t.id === terminalFilter) ?? null : null),
    [terminals, terminalFilter],
  );

  const kpi = useMemo(() => {
    let gross = 0;
    let commission = 0;
    let pending = 0;
    let receiptCount = 0;
    let commissionCount = 0;
    let pendingCount = 0;
    for (const m of movements) {
      const amt = Number.parseFloat(m.amount_local) || 0;
      if (m.status === 'KOMISYON') {
        commission += amt;
        commissionCount += 1;
      } else {
        gross += amt;
        receiptCount += 1;
        if (m.status === 'BEKLEYEN') {
          pending += amt;
          pendingCount += 1;
        }
      }
    }
    return {
      gross,
      commission,
      pending,
      net: gross - commission,
      receiptCount,
      commissionCount,
      pendingCount,
    };
  }, [movements]);

  const filtered = useMemo(() => {
    if (!query.trim()) return movements;
    const q = query.toLowerCase();
    return movements.filter(
      (m) =>
        (m.document_number_10 ?? '').toLowerCase().includes(q) ||
        (m.header_text ?? '').toLowerCase().includes(q),
    );
  }, [movements, query]);

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/finance-management/pos"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> POS listesine dön
      </Link>

      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Finans Yönetimi
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <CreditCard className="h-7 w-7 opacity-80" />
              {selectedTerminal ? `${selectedTerminal.code} — ${selectedTerminal.name}` : 'POS hareketleri'}
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Tüm POS fişlerinizi tek tabloda görüntüleyin. Bir satıra tıklayarak detay panelini açın;
              <strong> BEKLEYEN</strong> olanları "Bankaya Gönder" ile valör tarihinde aktarın.
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => void loadMovements()}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <RotateCw className={`h-3.5 w-3.5 ${loading || loadingM ? 'animate-spin' : ''}`} /> Yenile
            </button>
            <Link
              href={`/dashboard/finance-management/pos/fis-giris${selectedTerminal ? `?pos_terminal_id=${selectedTerminal.id}` : ''}`}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:-translate-y-px"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni POS Fişi
            </Link>
          </div>
        </div>
      </div>

      {/* KPI */}
      <section className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
        <KpiCard tone="success" label="Brüt Tahsilat" value={loading ? '…' : fmtMoney(kpi.gross)} sub={`${kpi.receiptCount} fiş`} />
        <KpiCard
          tone="warning"
          label="Bekleyen Aktarım"
          value={loading ? '…' : fmtMoney(kpi.pending)}
          sub={`${kpi.pendingCount} fiş`}
        />
        <KpiCard tone="danger" label="Komisyon" value={loading ? '…' : fmtMoney(kpi.commission)} sub={`${kpi.commissionCount} fiş`} />
        <KpiCard tone="accent" label="Net" value={loading ? '…' : fmtMoney(kpi.net)} sub="Brüt − komisyon" />
      </section>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* Toolbar */}
      <div className="surface-panel flex flex-wrap items-center gap-2.5 rounded-[14px] px-3.5 py-2.5">
        <select
          value={terminalFilter}
          onChange={(e) => setTerminalFilter(e.target.value)}
          className="h-9 min-w-[260px] rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
        >
          <option value="hepsi">Tüm POS terminalleri</option>
          {terminals.map((t) => (
            <option key={t.id} value={t.id}>
              {t.code} — {t.name}
            </option>
          ))}
        </select>
        <div className="relative min-w-[240px] flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-4)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Belge no, açıklama ara…"
            className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white/85 pl-8 pr-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
          />
        </div>
      </div>

      {/* Table */}
      <div className="surface-panel overflow-hidden rounded-[14px]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-[12.5px]">
            <thead className="border-b border-border-soft bg-white/60 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[color:var(--ink-3)]">
              <tr>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 110 }}>İşlem Tarihi</th>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 110 }}>Valör</th>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 130 }}>Belge No</th>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 130 }}>Tip</th>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 110 }}>Durum</th>
                <th className="px-3 py-2.5 font-semibold">Açıklama</th>
                <th className="px-3 py-2.5 text-right font-semibold" style={{ width: 150 }}>Tutar</th>
              </tr>
            </thead>
            <tbody>
              {loading || loadingM ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[color:var(--ink-3)]">
                    Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[color:var(--ink-3)]">
                    POS hareketi yok.
                  </td>
                </tr>
              ) : (
                filtered.map((m) => {
                  const amt = Number.parseFloat(m.amount_local) || 0;
                  const isCommission = m.status === 'KOMISYON';
                  const isPending = m.status === 'BEKLEYEN';
                  const isSelected = selected?.id === m.id;
                  return (
                    <tr
                      key={m.id}
                      onClick={() => setSelected(m)}
                      className={`row-hover cursor-pointer border-b border-border-soft transition-colors last:border-b-0 ${
                        isSelected ? 'bg-[color:var(--primary-soft,#e0f2fe)]/40' : ''
                      }`}
                    >
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-[12.5px] text-[color:var(--ink-2)]">
                          {fmtDate(m.document_date)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`font-mono text-[12.5px] ${
                            isPending ? 'font-semibold text-amber-700' : 'text-[color:var(--ink-3)]'
                          }`}
                        >
                          {fmtDate(m.value_date)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-[12px] text-[color:var(--ink-3)]">
                          {m.document_number_10 || '—'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {isCommission ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-800 ring-1 ring-amber-200/60">
                            <MinusCircle className="h-3 w-3" /> Komisyon
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-800 ring-1 ring-emerald-200/60">
                            <PlusCircle className="h-3 w-3" /> Tahsilat
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge status={m.status} />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="text-[12.5px] text-[color:var(--ink)]">{m.header_text || '—'}</div>
                        {isPending ? (
                          <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-amber-700">
                            <ArrowRight className="h-3 w-3" /> Detay paneli için tıkla
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span
                          className={`font-mono font-semibold ${
                            isCommission ? 'text-red-600' : 'text-emerald-700'
                          }`}
                        >
                          {isCommission ? '−' : '+'}
                          {fmtMoney(amt, m.currency_code)}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border-soft bg-white/40 px-4 py-2.5 text-[12px] text-[color:var(--ink-3)]">
          <span>Toplam {filtered.length} kayıt</span>
        </div>
      </div>

      {selected ? (
        <DetailDrawer
          row={selected}
          terminal={terminalsByCode[extractPosCode(selected.header_text) ?? ''] ?? null}
          bankMap={bankMap}
          onClose={() => setSelected(null)}
          onSettled={async () => {
            setSelected(null);
            await loadMovements();
          }}
          onError={(m) => setErr(m)}
        />
      ) : null}
    </div>
  );
}

/* ============================ Detail Drawer ============================ */

function DetailDrawer({
  row,
  terminal,
  bankMap,
  onClose,
  onSettled,
  onError,
}: {
  row: PosMovementRow;
  terminal: PosTerminalRow | null;
  bankMap: Record<string, BankAccountRow>;
  onClose: () => void;
  onSettled: () => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const isCommission = row.status === 'KOMISYON';
  const isPending = row.status === 'BEKLEYEN';
  const gross = Number.parseFloat(row.amount_local) || 0;
  const defaultCommission = isCommission ? gross : commissionForTerminal(terminal, gross);

  const [settleDate, setSettleDate] = useState(row.value_date ?? todayIso());
  const [overrideCommission, setOverrideCommission] = useState('');
  const [saving, setSaving] = useState(false);

  const commissionNum = useMemo(() => {
    if (overrideCommission.trim() === '') return defaultCommission;
    const v = Number.parseFloat(overrideCommission);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  }, [overrideCommission, defaultCommission]);
  const net = Math.max(0, gross - commissionNum);

  const settlementBank = terminal?.settlement_bank_account_id
    ? bankMap[terminal.settlement_bank_account_id]
    : null;

  const days = row.value_date ? daysFromToday(row.value_date) : null;
  const stepLabel = ['Çekildi', 'Bekleyen', 'Aktarıldı'];
  const ci = isCommission ? 2 : isPending ? 1 : 2;

  async function handleSend() {
    if (saving) return;
    setSaving(true);
    try {
      await settlePosReceipt(row.id, {
        settle_date: settleDate || null,
        override_commission:
          overrideCommission.trim() === '' ? null : Number.parseFloat(overrideCommission).toFixed(2),
      });
      await onSettled();
    } catch (e: unknown) {
      type AxLike = { response?: { data?: { detail?: string; message?: string } } };
      const ax = e as AxLike;
      onError(
        ax.response?.data?.detail ||
          ax.response?.data?.message ||
          (e instanceof Error ? e.message : 'POS tahsilatı aktarılamadı.'),
      );
    } finally {
      setSaving(false);
    }
  }

  const description = stripMarkers(row.header_text);
  const heroLabel = isCommission ? 'POS Komisyonu' : 'POS Tahsilatı';
  const heroColor = isCommission ? 'var(--error,#dc2626)' : 'var(--ink)';

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex" role="dialog" aria-labelledby="pos-drawer-title">
      <div className="flex-1 bg-black/35 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="flex h-screen w-full max-w-[min(640px,95vw)] flex-col overflow-y-auto bg-white shadow-[0_24px_60px_rgba(8,31,72,0.14)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border-soft px-5 py-4">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              {row.document_number_10 || '—'} · {terminal ? terminal.code : 'POS'}
            </div>
            <h2 id="pos-drawer-title" className="mt-1 truncate text-[16px] font-semibold text-[color:var(--ink)]">
              {terminal?.name || description || 'POS hareketi'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={row.status} />
            <button
              onClick={onClose}
              className="grid h-8 w-8 place-items-center rounded-lg text-[color:var(--ink-3)] hover:bg-slate-100"
              aria-label="Kapat"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Amount hero */}
        <div
          className="border-b border-border-soft px-5 py-5"
          style={{ background: 'linear-gradient(180deg, rgba(139,92,246,0.08), transparent)' }}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
            {heroLabel}
          </div>
          <div
            className="mt-1 font-mono text-[32px] font-bold tracking-tight"
            style={{ color: heroColor }}
          >
            {isCommission ? `−${fmtMoney(gross, row.currency_code)}` : fmtMoney(gross, row.currency_code)}
          </div>
        </div>

        {/* Key details */}
        <div className="border-b border-border-soft px-5 py-4">
          <div className="grid grid-cols-2 gap-4">
            <KV label="İşlem Tarihi" mono value={fmtDate(row.document_date)} />
            <KV
              label="Valör Tarihi"
              mono
              value={fmtDate(row.value_date)}
              tone={isPending && days !== null && days < 0 ? 'bad' : isPending && days !== null && days <= 3 ? 'warn' : null}
              sub={
                isPending && days !== null
                  ? days === 0
                    ? 'Bugün'
                    : days > 0
                      ? `${days} gün kaldı`
                      : `${Math.abs(days)} gün geçti`
                  : null
              }
            />
            <KV label="POS Terminal" value={terminal ? `${terminal.code} — ${terminal.name}` : '—'} />
            <KV
              label="Komisyon"
              value={
                terminal
                  ? terminal.commission_type === 'rate'
                    ? `%${Number.parseFloat(terminal.commission_rate).toFixed(2)}`
                    : `${fmtMoney(Number.parseFloat(terminal.commission_fixed) || 0, terminal.currency_code)} sabit`
                  : '—'
              }
            />
            <KV
              label="Mutabakat Banka"
              value={
                settlementBank
                  ? `${settlementBank.bank_name || 'Banka'} — ${settlementBank.name}`
                  : '—'
              }
            />
            <KV
              label="Settlement"
              value={terminal ? `T+${terminal.settlement_days}` : '—'}
            />
          </div>
        </div>

        {/* Pipeline */}
        {!isCommission ? (
          <div className="border-b border-border-soft px-5 py-4">
            <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              Süreç
            </div>
            <div className="flex items-center">
              {stepLabel.map((s, i) => {
                const done = i <= ci;
                const color = !done
                  ? 'rgba(15,45,98,.18)'
                  : i === 2
                    ? '#16a34a'
                    : '#0066cc';
                return (
                  <span
                    key={s}
                    className="flex items-center"
                    style={{ flex: i < stepLabel.length - 1 ? 1 : '0 0 auto' }}
                  >
                    <div className="flex flex-col items-center gap-1.5">
                      <div
                        className="grid h-[26px] w-[26px] place-items-center rounded-full"
                        style={{
                          background: done ? color : '#fff',
                          border: `2px solid ${done ? color : 'rgba(15,45,98,.18)'}`,
                          color: '#fff',
                        }}
                      >
                        {done ? (
                          <Check size={12} strokeWidth={2.4} />
                        ) : (
                          <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--border)]" />
                        )}
                      </div>
                      <span
                        className="text-[11.5px]"
                        style={{
                          color: done ? 'var(--ink)' : 'var(--ink-4)',
                          fontWeight: i === ci ? 700 : 500,
                        }}
                      >
                        {s}
                      </span>
                    </div>
                    {i < stepLabel.length - 1 && (
                      <div
                        className="mx-1.5 mb-5 h-0.5 flex-1"
                        style={{
                          background: i < ci ? '#0066cc' : 'var(--border-soft)',
                        }}
                      />
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Sıradaki Adım */}
        {isPending ? (
          <div className="border-b border-border-soft px-5 py-4">
            <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              Sıradaki Adım
            </div>

            {/* Settlement preview */}
            <div className="mb-3 rounded-[10px] bg-slate-50 px-3 py-2.5 text-[12.5px]">
              <RowKV label="Brüt" value={fmtMoney(gross, row.currency_code)} mono bold />
              <RowKV
                label={
                  terminal
                    ? `Komisyon (${terminal.commission_type === 'rate' ? `%${Number.parseFloat(terminal.commission_rate).toFixed(2)}` : 'sabit'})`
                    : 'Komisyon'
                }
                value={`−${fmtMoney(commissionNum, row.currency_code)}`}
                mono
                danger
              />
              <div className="mt-1 border-t border-border-soft pt-1.5">
                <RowKV
                  label={
                    settlementBank
                      ? `Net (${settlementBank.bank_name || 'banka'})`
                      : 'Net (banka hesabına)'
                  }
                  value={`+${fmtMoney(net, row.currency_code)}`}
                  mono
                  bold
                  positive
                />
              </div>
            </div>

            {/* Inputs */}
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[color:var(--ink-2)]">
                  Aktarım Tarihi
                </label>
                <input
                  type="date"
                  value={settleDate}
                  onChange={(e) => setSettleDate(e.target.value)}
                  className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[color:var(--ink-2)]">
                  Komisyon Ezme
                </label>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={overrideCommission}
                  onChange={(e) => setOverrideCommission(e.target.value)}
                  placeholder={defaultCommission.toFixed(2)}
                  className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                onClick={() => void handleSend()}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-[10px] bg-gradient-to-r from-emerald-600 to-emerald-700 px-3 py-2 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(16,185,129,0.30)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send size={13} /> {saving ? 'Aktarılıyor…' : 'Bankaya Gönder'}
              </button>
              <button
                onClick={onClose}
                className="inline-flex items-center gap-2 rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 py-2 text-[13px] font-medium text-[color:var(--ink-2)] hover:bg-slate-50"
              >
                Vazgeç
              </button>
            </div>
          </div>
        ) : (
          <div className="border-b border-border-soft px-5 py-4">
            <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              Durum
            </div>
            <div className="inline-flex items-center gap-2 rounded-[10px] bg-emerald-50 px-3 py-2 text-[12.5px] font-medium text-emerald-800 ring-1 ring-emerald-200/60">
              {isCommission ? (
                <>
                  <MinusCircle size={14} /> Komisyon kaydı tamamlandı.
                </>
              ) : (
                <>
                  <Check size={14} /> Bankaya aktarıldı; ek aksiyon gerekmez.
                </>
              )}
            </div>
          </div>
        )}

        {/* Description / Note */}
        {description ? (
          <div className="px-5 py-4">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              Açıklama
            </div>
            <div className="rounded-[10px] bg-amber-50/60 px-3 py-2 text-[12.5px] text-[color:var(--ink)] ring-1 ring-amber-200/40">
              {description}
            </div>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

/* ============================ Sub-components ============================ */

function KV({
  label,
  value,
  mono,
  tone,
  sub,
}: {
  label: string;
  value: string;
  mono?: boolean;
  tone?: 'bad' | 'warn' | null;
  sub?: string | null;
}) {
  const fg =
    tone === 'bad'
      ? 'text-red-600'
      : tone === 'warn'
        ? 'text-amber-700'
        : 'text-[color:var(--ink)]';
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
        {label}
      </div>
      <div className={`mt-0.5 text-[13px] font-semibold ${mono ? 'font-mono tabular-nums' : ''} ${fg}`}>
        {value}
      </div>
      {sub ? <div className="mt-0.5 text-[11px] text-[color:var(--ink-3)]">{sub}</div> : null}
    </div>
  );
}

function StatusBadge({ status }: { status: PosMovementRow['status'] }) {
  if (status === 'BEKLEYEN') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-800 ring-1 ring-amber-200/60">
        <Clock className="h-3 w-3" /> BEKLEYEN
      </span>
    );
  }
  if (status === 'KOMISYON') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[10.5px] font-medium text-red-700 ring-1 ring-red-200/60">
        Komisyon
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-800 ring-1 ring-emerald-200/60">
      <Check className="h-3 w-3" /> AKTARILDI
    </span>
  );
}

function KpiCard({
  tone,
  label,
  value,
  sub,
}: {
  tone: 'accent' | 'success' | 'info' | 'danger' | 'warning';
  label: string;
  value: string;
  sub: string;
}) {
  const stripe = {
    accent: 'linear-gradient(180deg,#60a5fa,#2563eb)',
    success: 'linear-gradient(180deg,#34d399,#16a34a)',
    info: 'linear-gradient(180deg,#7dd3fc,#0284c7)',
    danger: 'linear-gradient(180deg,#f87171,#dc2626)',
    warning: 'linear-gradient(180deg,#fbbf24,#d97706)',
  }[tone];
  return (
    <div className="surface-panel metric-card relative overflow-hidden rounded-[14px] p-4 pl-5">
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: stripe }} />
      <p className="pl-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[color:var(--ink-3)]">
        {label}
      </p>
      <p className="pl-1 mt-1.5 font-mono text-[20px] font-semibold tabular-nums leading-tight text-[color:var(--ink)]">
        {value}
      </p>
      <p className="pl-1 mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">{sub}</p>
    </div>
  );
}

function RowKV({
  label,
  value,
  mono,
  bold,
  positive,
  danger,
}: {
  label: string;
  value: string;
  mono?: boolean;
  bold?: boolean;
  positive?: boolean;
  danger?: boolean;
}) {
  const fg = danger ? 'text-red-600' : positive ? 'text-emerald-700' : 'text-[color:var(--ink)]';
  return (
    <div className="mt-0.5 flex items-center justify-between text-[12px]">
      <span className="text-[color:var(--ink-3)]">{label}</span>
      <span className={`${mono ? 'font-mono tabular-nums' : ''} ${bold ? 'font-semibold' : ''} ${fg}`}>
        {value}
      </span>
    </div>
  );
}
