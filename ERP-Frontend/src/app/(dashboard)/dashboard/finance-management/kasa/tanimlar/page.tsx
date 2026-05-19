'use client';

/**
 * Kasa Tanımları — HTML mock görsel diliyle (page-banner + KPI + tablo + modal)
 * temiz CRUD ekranı. Mock'taki `newCashAccount` modalını sayfa içinde kullanıyoruz.
 *
 * Backend (mevcut uçlar):
 *   - GET  /api/v1/accounting/cash-journals
 *   - POST /api/v1/accounting/cash-journals
 *   - GET  /api/v1/accounting/cash-journals/voucher-balance-summary
 *   - GET  /api/v1/accounting/branches
 *   (PATCH henüz yok; aktif/pasif toggle UI'da görünür ama disabled.)
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  Plus,
  RotateCw,
  Search,
  Settings2,
  Wallet,
  X,
} from 'lucide-react';
import {
  createCashJournal,
  getCashJournalVoucherBalanceSummary,
  listBranches,
  listCashJournals,
  type AccountingBranch,
  type CashJournalRow,
  type CashJournalVoucherBalanceRow,
} from '@/features/finance/services/accountingSetupApi';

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

type ChipId = 'hepsi' | 'TRY' | 'USD' | 'EUR' | 'pasif';

/* =========================== PAGE =========================== */

export default function KasaTanimlariPage() {
  const [journals, setJournals] = useState<CashJournalRow[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<ChipId>('hepsi');
  const [openModal, setOpenModal] = useState(false);

  /* ------------ load ------------ */
  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [list, bal, brs] = await Promise.all([
        listCashJournals(),
        getCashJournalVoucherBalanceSummary().catch(() => [] as CashJournalVoucherBalanceRow[]),
        listBranches().catch(() => [] as AccountingBranch[]),
      ]);
      setJournals(list);
      const map: Record<string, number> = {};
      for (const b of bal) map[b.cash_journal_id] = Number.parseFloat(b.bakiye) || 0;
      setBalances(map);
      setBranches(brs);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Kasa defterleri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /* ------------ derived ------------ */
  const branchMap = useMemo(() => Object.fromEntries(branches.map((b) => [b.id, b])), [branches]);

  const totals = useMemo(() => {
    const byCurrency: Record<string, number> = { TRY: 0, USD: 0, EUR: 0 };
    const cntByCurrency: Record<string, number> = { TRY: 0, USD: 0, EUR: 0 };
    let active = 0;
    let pasif = 0;
    for (const c of journals) {
      const cur = c.currency_code.toUpperCase();
      cntByCurrency[cur] = (cntByCurrency[cur] ?? 0) + 1;
      byCurrency[cur] = (byCurrency[cur] ?? 0) + (balances[c.id] ?? 0);
      if (c.is_active) active += 1;
      else pasif += 1;
    }
    return { total: journals.length, active, pasif, byCurrency, cntByCurrency };
  }, [journals, balances]);

  const filtered = useMemo(() => {
    let list = journals;
    if (chip === 'pasif') list = list.filter((c) => !c.is_active);
    else if (chip !== 'hepsi') list = list.filter((c) => c.currency_code.toUpperCase() === chip);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.journal_number.toLowerCase().includes(q) ||
          (branchMap[c.branch_id]?.name ?? '').toLowerCase().includes(q),
      );
    }
    return list;
  }, [journals, branchMap, chip, query]);

  /* ============================ UI ============================ */
  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/finance-management/kasa"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> Kasa defterine dön
      </Link>

      {/* ============ Page banner ============ */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Finans Yönetimi · Yapılandırma
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <Settings2 className="h-7 w-7 opacity-80" /> Kasa tanımları
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Kasa defterlerinizi tanımlayın; her defter belirli bir şubeye ve para birimine bağlanır. Aktif kasa
              defterleri fiş girişlerinde kullanılabilir.
            </p>
            <div className="mt-3 grid max-w-2xl grid-cols-3 gap-5">
              <Stat label="Toplam defter" value={loading ? '…' : String(totals.total)} mono />
              <Stat label="Aktif" value={loading ? '…' : String(totals.active)} mono />
              <Stat label="Para birimleri" value="TRY · USD · EUR" />
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <RotateCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
            </button>
            <button
              type="button"
              onClick={() => setOpenModal(true)}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:-translate-y-px"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni Kasa Defteri
            </button>
          </div>
        </div>
      </div>

      {/* ============ KPI cards ============ */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          tone="accent"
          label="TL Defterler"
          value={loading ? '…' : fmtMoney(totals.byCurrency.TRY ?? 0, 'TRY')}
          sub={`${totals.cntByCurrency.TRY ?? 0} defter`}
        />
        <KpiCard
          tone="success"
          label="USD Defterler"
          value={loading ? '…' : fmtMoney(totals.byCurrency.USD ?? 0, 'USD')}
          sub={`${totals.cntByCurrency.USD ?? 0} defter`}
        />
        <KpiCard
          tone="info"
          label="EUR Defterler"
          value={loading ? '…' : fmtMoney(totals.byCurrency.EUR ?? 0, 'EUR')}
          sub={`${totals.cntByCurrency.EUR ?? 0} defter`}
        />
        <KpiCard
          tone="warning"
          label="Pasif"
          value={loading ? '…' : String(totals.pasif)}
          sub="İşleme kapalı"
        />
      </section>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* ============ Toolbar ============ */}
      <div className="surface-panel flex flex-wrap items-center gap-2.5 rounded-[14px] px-3.5 py-2.5">
        <div className="relative min-w-[240px] flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-4)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Defter adı, numara veya şube ara…"
            className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white/85 pl-8 pr-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip active={chip === 'hepsi'} count={totals.total} onClick={() => setChip('hepsi')}>
            Hepsi
          </Chip>
          <Chip active={chip === 'TRY'} count={totals.cntByCurrency.TRY ?? 0} onClick={() => setChip('TRY')}>
            TRY
          </Chip>
          <Chip active={chip === 'USD'} count={totals.cntByCurrency.USD ?? 0} onClick={() => setChip('USD')}>
            USD
          </Chip>
          <Chip active={chip === 'EUR'} count={totals.cntByCurrency.EUR ?? 0} onClick={() => setChip('EUR')}>
            EUR
          </Chip>
          <Chip active={chip === 'pasif'} count={totals.pasif} onClick={() => setChip('pasif')}>
            Pasif
          </Chip>
        </div>
      </div>

      {/* ============ Table ============ */}
      <div className="surface-panel overflow-hidden rounded-[14px]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-[12.5px]">
            <thead className="border-b border-border-soft bg-white/60 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[color:var(--ink-3)]">
              <tr>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 120 }}>
                  No
                </th>
                <th className="px-3 py-2.5 font-semibold">Defter Adı</th>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 200 }}>
                  Şube
                </th>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 90 }}>
                  Para
                </th>
                <th className="px-3 py-2.5 text-right font-semibold" style={{ width: 150 }}>
                  Güncel Bakiye
                </th>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 100 }}>
                  Durum
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[color:var(--ink-3)]">
                    Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[color:var(--ink-3)]">
                    Eşleşen kasa defteri yok.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  const bal = balances[c.id] ?? 0;
                  const branch = branchMap[c.branch_id];
                  return (
                    <tr
                      key={c.id}
                      className="row-hover border-b border-border-soft transition-colors last:border-b-0"
                    >
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-[12.5px] font-semibold text-[color:var(--ink)]">
                          {c.journal_number}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <div
                            aria-hidden
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px]"
                            style={{
                              background: c.is_active
                                ? 'linear-gradient(135deg,#dbeafe,#bfdbfe)'
                                : 'var(--neutral-soft,#f1f5f9)',
                              color: c.is_active ? 'var(--primary-strong)' : 'var(--ink-3)',
                            }}
                          >
                            <Wallet className="h-[15px] w-[15px]" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-medium text-[color:var(--ink)]">
                              {c.name}
                            </div>
                            {c.gl_account_code ? (
                              <div className="mt-px truncate text-[11.5px] text-[color:var(--ink-3)]">
                                GL {c.gl_account_code}
                                {c.gl_account_name ? ` · ${c.gl_account_name}` : ''}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="text-[12.5px] text-[color:var(--ink-2)]">
                          {branch ? `${branch.code} — ${branch.name}` : '—'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <CurTag currency={c.currency_code} />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span
                          className={`font-mono text-[13px] font-semibold tabular-nums ${
                            bal < 0 ? 'text-red-600' : 'text-[color:var(--ink)]'
                          }`}
                        >
                          {fmtMoney(bal, c.currency_code)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <Tag tone={c.is_active ? 'success' : 'neutral'} dot>
                          {c.is_active ? 'Aktif' : 'Pasif'}
                        </Tag>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border-soft bg-white/40 px-4 py-2.5 text-[12px] text-[color:var(--ink-3)]">
          <span>Toplam {filtered.length} defter</span>
        </div>
      </div>

      {/* ============ Modal ============ */}
      {openModal ? (
        <NewKasaModal
          branches={branches}
          onClose={() => setOpenModal(false)}
          onCreated={async () => {
            setOpenModal(false);
            await load();
          }}
          onError={(m) => setErr(m)}
        />
      ) : null}
    </div>
  );
}

/* ============================ Modal ============================ */

function NewKasaModal({
  branches,
  onClose,
  onCreated,
  onError,
}: {
  branches: AccountingBranch[];
  onClose: () => void;
  onCreated: () => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const activeBranches = useMemo(() => branches.filter((b) => b.is_active), [branches]);
  const defaultBranch = useMemo(
    () => activeBranches.find((b) => b.is_default)?.id ?? activeBranches[0]?.id ?? '',
    [activeBranches],
  );

  const [form, setForm] = useState({
    company_code: '1000',
    journal_number: '',
    name: '',
    currency_code: 'TRY',
    branch_id: defaultBranch,
    is_active: true,
  });
  const [saving, setSaving] = useState(false);
  const valid =
    form.journal_number.trim().length > 0 &&
    form.name.trim().length > 0 &&
    form.branch_id.length > 0;

  // Sync default branch once loaded
  useEffect(() => {
    if (!form.branch_id && defaultBranch) setForm((f) => ({ ...f, branch_id: defaultBranch }));
  }, [defaultBranch, form.branch_id]);

  const setF = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    if (!valid || saving) return;
    setSaving(true);
    try {
      await createCashJournal({
        company_code: form.company_code.trim() || '1000',
        journal_number: form.journal_number.trim(),
        name: form.name.trim(),
        currency_code: form.currency_code,
        branch_id: form.branch_id,
        is_active: form.is_active,
      });
      await onCreated();
    } catch (e: unknown) {
      type AxLike = { response?: { data?: { detail?: string; message?: string } } };
      const ax = e as AxLike;
      onError(
        ax.response?.data?.detail ||
          ax.response?.data?.message ||
          (e instanceof Error ? e.message : 'Kaydedilemedi.'),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="surface-panel relative w-full max-w-[620px] overflow-hidden rounded-[16px] bg-white p-0 shadow-[0_28px_64px_rgba(15,23,42,0.22)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-border-soft px-5 py-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[color:var(--primary-soft,#e0f2fe)] text-[color:var(--primary-strong)]">
            <Wallet className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-[color:var(--ink)]">Yeni Kasa Defteri</div>
            <div className="mt-0.5 text-[12px] text-[color:var(--ink-3)]">
              Şubeye bağlı para birimi başına bir kasa defteri tanımlayın.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-[8px] text-[color:var(--ink-3)] transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3 px-5 py-4">
          <Field label="Şirket Kodu" hint="Genelde 1000">
            <input
              value={form.company_code}
              onChange={(e) => setF('company_code', e.target.value.toUpperCase())}
              className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
            />
          </Field>
          <div className="col-span-2">
            <Field label="Defter Numarası" required hint="Ör. K0001, K-TL">
              <input
                value={form.journal_number}
                onChange={(e) => setF('journal_number', e.target.value.toUpperCase())}
                placeholder="K0001"
                className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
          </div>

          <div className="col-span-3">
            <Field label="Defter Adı" required>
              <input
                value={form.name}
                onChange={(e) => setF('name', e.target.value)}
                placeholder="Ör. Merkez TL Kasa"
                className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
          </div>

          <Field label="Para Birimi" required>
            <select
              value={form.currency_code}
              onChange={(e) => setF('currency_code', e.target.value)}
              className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
            >
              <option value="TRY">TRY — Türk Lirası</option>
              <option value="USD">USD — Amerikan Doları</option>
              <option value="EUR">EUR — Euro</option>
            </select>
          </Field>
          <div className="col-span-2">
            <Field label="Şube" required>
              <select
                value={form.branch_id}
                onChange={(e) => setF('branch_id', e.target.value)}
                className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              >
                <option value="">Şube seçin…</option>
                {activeBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        <div className="mx-5 mb-4 rounded-[10px] border border-[color:var(--border-soft)] bg-slate-50 px-3.5 py-3">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setF('is_active', e.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <div>
              <div className="text-[13px] font-semibold text-[color:var(--ink)]">
                Aktif — fiş girişlerinde kullanılabilir
              </div>
              <div className="mt-1 text-[11.5px] leading-[1.5] text-[color:var(--ink-3)]">
                Pasif defterler yeni fiş alamaz; mevcut kayıtlar görüntülenir.
              </div>
            </div>
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border-soft bg-white/40 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-[10px] px-3.5 text-[12.5px] font-medium text-[color:var(--ink-2)] transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
          >
            İptal
          </button>
          <button
            type="button"
            disabled={!valid || saving}
            onClick={() => void submit()}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-[color:var(--primary)] to-[#0a3f8e] px-4 text-[12.5px] font-semibold text-white shadow-[0_8px_18px_rgba(0,102,204,0.28)] transition hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
          >
            <Check className="h-3.5 w-3.5" />
            {saving ? 'Kaydediliyor…' : 'Defter Oluştur'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================ Sub-components ============================ */

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/55">{label}</div>
      <div
        className={`mt-0.5 text-[15px] font-semibold text-white ${mono ? 'font-mono tabular-nums' : ''}`}
      >
        {value}
      </div>
    </div>
  );
}

function KpiCard({
  tone,
  label,
  value,
  sub,
}: {
  tone: 'accent' | 'success' | 'info' | 'warning';
  label: string;
  value: string;
  sub: string;
}) {
  const stripe = {
    accent: 'linear-gradient(180deg,#60a5fa,#2563eb)',
    success: 'linear-gradient(180deg,#34d399,#16a34a)',
    info: 'linear-gradient(180deg,#7dd3fc,#0284c7)',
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

function Chip({
  active,
  count,
  onClick,
  children,
}: {
  active: boolean;
  count: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-medium transition ${
        active
          ? 'bg-[color:var(--primary)] text-white shadow-[0_4px_12px_rgba(0,102,204,0.22)]'
          : 'border border-[color:var(--border-soft)] bg-white text-[color:var(--ink-2)] hover:bg-[color:var(--neutral-soft,#f1f5f9)]'
      }`}
    >
      {children}
      <span
        className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold ${
          active ? 'bg-white/20 text-white' : 'bg-[color:var(--neutral-soft,#f1f5f9)] text-[color:var(--ink-3)]'
        }`}
      >
        {count}
      </span>
    </button>
  );
}

function CurTag({ currency }: { currency: string }) {
  const palette: Record<string, { bg: string; fg: string; ring: string }> = {
    TRY: { bg: 'bg-blue-50', fg: 'text-blue-800', ring: 'ring-blue-200/60' },
    USD: { bg: 'bg-emerald-50', fg: 'text-emerald-800', ring: 'ring-emerald-200/60' },
    EUR: { bg: 'bg-sky-50', fg: 'text-sky-800', ring: 'ring-sky-200/60' },
  };
  const p = palette[currency] ?? { bg: 'bg-slate-100', fg: 'text-slate-700', ring: 'ring-slate-200' };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${p.bg} ${p.fg} ${p.ring}`}
    >
      {currency}
    </span>
  );
}

function Tag({
  tone,
  dot,
  children,
}: {
  tone: 'success' | 'neutral';
  dot?: boolean;
  children: React.ReactNode;
}) {
  const palette = {
    success: {
      bg: 'bg-emerald-50',
      fg: 'text-emerald-800',
      ring: 'ring-emerald-200/60',
      dot: 'bg-emerald-500',
    },
    neutral: { bg: 'bg-slate-100', fg: 'text-slate-600', ring: 'ring-slate-200', dot: 'bg-slate-400' },
  }[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ring-1 ${palette.bg} ${palette.fg} ${palette.ring}`}
    >
      {dot ? <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${palette.dot}`} /> : null}
      {children}
    </span>
  );
}

function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <div className="mb-1 flex items-center gap-1.5">
        <span className="text-[11.5px] font-semibold text-[color:var(--ink-2)]">{label}</span>
        {required ? <span className="text-[11px] text-red-500">*</span> : null}
      </div>
      {children}
      {hint ? <div className="mt-1 text-[10.5px] text-[color:var(--ink-3)]">{hint}</div> : null}
    </label>
  );
}
