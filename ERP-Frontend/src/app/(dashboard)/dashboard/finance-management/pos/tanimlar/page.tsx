'use client';

/**
 * POS Tanımları — CRUD ekranı.
 *
 * Backend:
 *   - GET  /api/v1/pos/terminals
 *   - POST /api/v1/pos/terminals
 *   - PATCH /api/v1/pos/terminals/{id}
 *   - GET  /api/v1/accounting/branches
 *   - GET  /api/v1/accounting/bank-accounts
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  CreditCard,
  Pencil,
  Plus,
  RotateCw,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import {
  listBankAccounts,
  listBranches,
  type AccountingBranch,
  type BankAccountRow,
} from '@/features/finance/services/accountingSetupApi';
import {
  createPosTerminal,
  listPosTerminals,
  patchPosTerminal,
  type CommissionType,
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

type ChipId = 'hepsi' | 'aktif' | 'pasif';

/* =========================== PAGE =========================== */

export default function PosTanimlariPage() {
  const [terminals, setTerminals] = useState<PosTerminalRow[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [banks, setBanks] = useState<BankAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<ChipId>('hepsi');
  const [editing, setEditing] = useState<string | null>(null); // "new" | <id> | null

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [ts, brs, bas] = await Promise.all([
        listPosTerminals(),
        listBranches().catch(() => [] as AccountingBranch[]),
        listBankAccounts().catch(() => [] as BankAccountRow[]),
      ]);
      setTerminals(ts);
      setBranches(brs);
      setBanks(bas);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'POS terminalleri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const branchMap = useMemo(() => Object.fromEntries(branches.map((b) => [b.id, b])), [branches]);
  const bankMap = useMemo(() => Object.fromEntries(banks.map((b) => [b.id, b])), [banks]);

  const totals = useMemo(() => {
    let active = 0;
    let pasif = 0;
    for (const t of terminals) {
      if (t.is_active) active += 1;
      else pasif += 1;
    }
    return { total: terminals.length, active, pasif };
  }, [terminals]);

  const filtered = useMemo(() => {
    let list = terminals;
    if (chip === 'aktif') list = list.filter((t) => t.is_active);
    if (chip === 'pasif') list = list.filter((t) => !t.is_active);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (t) =>
          t.code.toLowerCase().includes(q) ||
          t.name.toLowerCase().includes(q) ||
          (t.bank_name ?? '').toLowerCase().includes(q),
      );
    }
    return list;
  }, [terminals, chip, query]);

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/finance-management"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> Finans yönetimine dön
      </Link>

      {/* ============ Page banner ============ */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Finans Yönetimi · Yapılandırma
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <Settings2 className="h-7 w-7 opacity-80" /> POS tanımları
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              POS terminallerinizi tanımlayın; her terminal bir şubeye ve mutabakat banka hesabına bağlanır.
              Komisyon yüzde (%) veya sabit tutar olarak girilir; POS tahsilatlarında otomatik düşülür.
            </p>
            <div className="mt-3 grid max-w-2xl grid-cols-3 gap-5">
              <Stat label="Toplam terminal" value={loading ? '…' : String(totals.total)} mono />
              <Stat label="Aktif" value={loading ? '…' : String(totals.active)} mono />
              <Stat label="Pasif" value={loading ? '…' : String(totals.pasif)} mono />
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
              onClick={() => setEditing('new')}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:-translate-y-px"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni POS Terminali
            </button>
          </div>
        </div>
      </div>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* Toolbar */}
      <div className="surface-panel flex flex-wrap items-center gap-2.5 rounded-[14px] px-3.5 py-2.5">
        <div className="relative min-w-[240px] flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-4)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Kod, ad veya banka ara…"
            className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white/85 pl-8 pr-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip active={chip === 'hepsi'} count={totals.total} onClick={() => setChip('hepsi')}>
            Hepsi
          </Chip>
          <Chip active={chip === 'aktif'} count={totals.active} onClick={() => setChip('aktif')}>
            Aktif
          </Chip>
          <Chip active={chip === 'pasif'} count={totals.pasif} onClick={() => setChip('pasif')}>
            Pasif
          </Chip>
        </div>
      </div>

      {/* Table */}
      <div className="surface-panel overflow-hidden rounded-[14px]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-[12.5px]">
            <thead className="border-b border-border-soft bg-white/60 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[color:var(--ink-3)]">
              <tr>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 100 }}>Kod</th>
                <th className="px-3 py-2.5 font-semibold">Terminal</th>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 180 }}>Şube</th>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 220 }}>Mutabakat Banka</th>
                <th className="px-3 py-2.5 text-right font-semibold" style={{ width: 130 }}>Komisyon</th>
                <th className="px-3 py-2.5 text-right font-semibold" style={{ width: 80 }}>Settlement</th>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 90 }}>Durum</th>
                <th className="px-3 py-2.5" style={{ width: 60 }} />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[color:var(--ink-3)]">
                    Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[color:var(--ink-3)]">
                    Henüz POS terminali tanımlanmadı.
                  </td>
                </tr>
              ) : (
                filtered.map((t) => {
                  const branch = branchMap[t.branch_id];
                  const bank = t.settlement_bank_account_id
                    ? bankMap[t.settlement_bank_account_id]
                    : null;
                  return (
                    <tr
                      key={t.id}
                      className="row-hover border-b border-border-soft transition-colors last:border-b-0"
                    >
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-[12.5px] font-semibold text-[color:var(--ink)]">
                          {t.code}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <div
                            aria-hidden
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] text-white"
                            style={{
                              background: t.is_active
                                ? 'linear-gradient(135deg,#8b5cf6,#6d28d9)'
                                : 'linear-gradient(135deg,#94a3b8,#64748b)',
                            }}
                          >
                            <CreditCard className="h-[15px] w-[15px]" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-medium text-[color:var(--ink)]">{t.name}</div>
                            <div className="mt-px text-[11.5px] text-[color:var(--ink-3)]">
                              {t.bank_name || '—'}
                              {t.terminal_no ? ` · SN ${t.terminal_no}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="text-[12.5px] text-[color:var(--ink-2)]">
                          {branch ? `${branch.code} — ${branch.name}` : '—'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="text-[12.5px] text-[color:var(--ink-2)]">
                          {bank
                            ? `${bank.bank_name || 'Banka'} — ${bank.name} (${bank.currency_code ?? 'TRY'})`
                            : '—'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {t.commission_type === 'rate' ? (
                          <span className="font-mono text-[12.5px] text-[color:var(--ink)]">
                            %{Number.parseFloat(t.commission_rate).toFixed(2)}
                          </span>
                        ) : (
                          <span className="font-mono text-[12.5px] text-[color:var(--ink)]">
                            {fmtMoney(Number.parseFloat(t.commission_fixed) || 0, t.currency_code)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="font-mono text-[12.5px] text-[color:var(--ink-2)]">
                          T+{t.settlement_days}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <Tag tone={t.is_active ? 'success' : 'neutral'} dot>
                          {t.is_active ? 'Aktif' : 'Pasif'}
                        </Tag>
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          title="Düzenle"
                          onClick={() => setEditing(t.id)}
                          className="grid h-7 w-7 place-items-center rounded-[8px] border border-[color:var(--border-soft)] bg-white transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
                        >
                          <Pencil className="h-3.5 w-3.5 text-[color:var(--ink-2)]" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border-soft bg-white/40 px-4 py-2.5 text-[12px] text-[color:var(--ink-3)]">
          <span>Toplam {filtered.length} terminal</span>
        </div>
      </div>

      {editing ? (
        <PosTerminalModal
          id={editing === 'new' ? null : editing}
          rows={terminals}
          branches={branches}
          banks={banks}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
          onError={(m) => setErr(m)}
        />
      ) : null}
    </div>
  );
}

/* ============================ Modal ============================ */

function PosTerminalModal({
  id,
  rows,
  branches,
  banks,
  onClose,
  onSaved,
  onError,
}: {
  id: string | null;
  rows: PosTerminalRow[];
  branches: AccountingBranch[];
  banks: BankAccountRow[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const existing = useMemo(() => (id ? rows.find((r) => r.id === id) ?? null : null), [id, rows]);
  const isNew = !existing;
  const activeBranches = useMemo(() => branches.filter((b) => b.is_active), [branches]);
  const activeBanks = useMemo(() => banks.filter((b) => b.is_active), [banks]);
  const defaultBranch = activeBranches.find((b) => b.is_default)?.id ?? activeBranches[0]?.id ?? '';

  const [form, setForm] = useState({
    code: existing?.code ?? '',
    name: existing?.name ?? '',
    bank_name: existing?.bank_name ?? '',
    terminal_no: existing?.terminal_no ?? '',
    branch_id: existing?.branch_id ?? defaultBranch,
    settlement_bank_account_id: existing?.settlement_bank_account_id ?? '',
    commission_type: (existing?.commission_type ?? 'rate') as CommissionType,
    commission_rate: existing?.commission_rate ?? '0',
    commission_fixed: existing?.commission_fixed ?? '0',
    settlement_days: existing?.settlement_days ?? 1,
    currency_code: existing?.currency_code ?? 'TRY',
    is_active: existing?.is_active ?? true,
    note: existing?.note ?? '',
  });
  const [saving, setSaving] = useState(false);

  const setF = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const valid =
    form.code.trim().length > 0 && form.name.trim().length > 0 && form.branch_id.length > 0;

  async function submit() {
    if (!valid || saving) return;
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        bank_name: form.bank_name.trim() || null,
        terminal_no: form.terminal_no.trim() || null,
        branch_id: form.branch_id,
        settlement_bank_account_id: form.settlement_bank_account_id || null,
        commission_type: form.commission_type,
        commission_rate: Number.parseFloat(String(form.commission_rate)) || 0,
        commission_fixed: Number.parseFloat(String(form.commission_fixed)) || 0,
        settlement_days: Number(form.settlement_days) || 0,
        currency_code: form.currency_code,
        is_active: form.is_active,
        note: form.note.trim() || null,
      };
      if (isNew) {
        await createPosTerminal({ code: form.code.trim().toUpperCase(), ...payload });
      } else if (existing) {
        await patchPosTerminal(existing.id, payload);
      }
      await onSaved();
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
        className="surface-panel relative w-full max-w-[680px] overflow-hidden rounded-[16px] bg-white p-0 shadow-[0_28px_64px_rgba(15,23,42,0.22)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-border-soft px-5 py-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[color:var(--primary-soft,#e0f2fe)] text-[color:var(--primary-strong)]">
            <CreditCard className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-[color:var(--ink)]">
              {isNew ? 'Yeni POS Terminali' : `POS Düzenle — ${existing?.code}`}
            </div>
            <div className="mt-0.5 text-[12px] text-[color:var(--ink-3)]">
              {isNew
                ? 'Kod benzersiz olmalıdır. Komisyon yüzde veya sabit tutar olarak girilir.'
                : 'Kod, oluşturulduktan sonra değiştirilemez.'}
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
          <Field label="Kod" required hint="Ör. POS-1, GAR-POS">
            <input
              value={form.code}
              onChange={(e) => setF('code', e.target.value.toUpperCase())}
              disabled={!isNew}
              placeholder="POS-1"
              maxLength={32}
              className={`font-mono h-9 w-full rounded-[10px] border px-3 text-[12.5px] outline-none ${
                !isNew
                  ? 'border-[color:var(--border-soft)] bg-slate-100 text-[color:var(--ink-3)]'
                  : 'border-[color:var(--border-soft)] bg-white focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15'
              }`}
            />
          </Field>
          <div className="col-span-2">
            <Field label="Terminal Adı" required>
              <input
                value={form.name}
                onChange={(e) => setF('name', e.target.value)}
                placeholder="Ör. Garanti POS — Kasa 1"
                className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
          </div>

          <div className="col-span-2">
            <Field label="Banka">
              <input
                value={form.bank_name}
                onChange={(e) => setF('bank_name', e.target.value)}
                placeholder="Ör. Garanti BBVA"
                className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
          </div>
          <Field label="Terminal SN">
            <input
              value={form.terminal_no}
              onChange={(e) => setF('terminal_no', e.target.value)}
              className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
            />
          </Field>

          <div className="col-span-3">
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

          <div className="col-span-3">
            <Field label="Mutabakat Banka Hesabı" hint="POS tahsilatları net olarak buraya yatar">
              <select
                value={form.settlement_bank_account_id}
                onChange={(e) => setF('settlement_bank_account_id', e.target.value)}
                className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              >
                <option value="">Hesap seçin…</option>
                {activeBanks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {(b.bank_name || 'Banka') + ' — ' + b.name} ({b.currency_code ?? 'TRY'})
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="Komisyon Tipi" required>
            <select
              value={form.commission_type}
              onChange={(e) => setF('commission_type', e.target.value as CommissionType)}
              className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
            >
              <option value="rate">Oran (%)</option>
              <option value="fixed">Sabit Tutar</option>
            </select>
          </Field>
          {form.commission_type === 'rate' ? (
            <Field label="Komisyon Oranı (%)" required>
              <input
                type="number"
                min={0}
                step={0.01}
                value={form.commission_rate}
                onChange={(e) => setF('commission_rate', e.target.value)}
                placeholder="1.50"
                className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
          ) : (
            <Field label="Komisyon Tutarı" required>
              <input
                type="number"
                min={0}
                step={0.01}
                value={form.commission_fixed}
                onChange={(e) => setF('commission_fixed', e.target.value)}
                placeholder="5.00"
                className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
            </Field>
          )}
          <Field label="Settlement Gün" hint="T+N (0=aynı gün)">
            <input
              type="number"
              min={0}
              max={90}
              value={form.settlement_days}
              onChange={(e) => setF('settlement_days', Number.parseInt(e.target.value, 10) || 0)}
              className="font-mono h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
            />
          </Field>

          <Field label="Para Birimi">
            <select
              value={form.currency_code}
              onChange={(e) => setF('currency_code', e.target.value)}
              className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
            >
              <option value="TRY">TRY</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
          </Field>
          <div className="col-span-2">
            <Field label="Not">
              <input
                value={form.note}
                onChange={(e) => setF('note', e.target.value)}
                className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
              />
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
                Pasif terminallere yeni POS fişi girilemez; mevcut hareketler görüntülenir.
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
            {saving ? 'Kaydediliyor…' : isNew ? 'Terminali Oluştur' : 'Değişiklikleri Kaydet'}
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
    success: { bg: 'bg-emerald-50', fg: 'text-emerald-800', ring: 'ring-emerald-200/60', dot: 'bg-emerald-500' },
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
