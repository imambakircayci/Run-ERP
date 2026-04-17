'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import {
  ACCOUNTING_GL_VIEW,
  ACCOUNTING_SETUP_MANAGE,
  VOUCHER_ENTRY_TAB_KASA_MASTER,
  VOUCHER_ENTRY_VIEW,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import {
  createCashJournal,
  listBranches,
  listCashJournals,
  resolveCashJournalAccount,
  type AccountingBranch,
  type CashJournalRow,
  type CashJournalResolveResult,
} from '@/features/finance/services/accountingSetupApi';
import {
  listKasaCurrencyAdaptations,
  type KasaCurrencyAdaptationRow,
} from '@/features/finance/services/voucherEntryApi';
import { isAxiosError } from 'axios';

function errMsg(e: unknown): string {
  if (isAxiosError(e)) {
    const d = e.response?.data as { detail?: string; message?: string } | undefined;
    if (typeof d?.detail === 'string') return d.detail;
    if (typeof d?.message === 'string') return d.message;
    return e.message;
  }
  return e instanceof Error ? e.message : 'Kayıt başarısız.';
}

export default function FinanceManagementKasaYaratmaPage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([
    VOUCHER_ENTRY_VIEW,
    VOUCHER_ENTRY_TAB_KASA_MASTER,
    ACCOUNTING_GL_VIEW,
  ]);
  const canManage = hasAllPermissions([ACCOUNTING_SETUP_MANAGE]);

  const [rows, setRows] = useState<CashJournalRow[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [kasaAdaptations, setKasaAdaptations] = useState<KasaCurrencyAdaptationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [companyCode, setCompanyCode] = useState('1000');
  const [journalNumber, setJournalNumber] = useState('100');
  const [currencyCode, setCurrencyCode] = useState('TRY');
  const [name, setName] = useState('');
  const [branchId, setBranchId] = useState('');
  const [resolved, setResolved] = useState<CashJournalResolveResult | null>(null);
  const [resolveErr, setResolveErr] = useState('');
  const [resolveLoading, setResolveLoading] = useState(false);
  const [err, setErr] = useState('');
  /** Kayıt başarılı olduktan sonra liste yenilenince form aynı kombinasyonda kalır; duplicate uyarısı yanıltıcı olmasın. */
  const [justSavedCombo, setJustSavedCombo] = useState(false);

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      const [a, br, kasa] = await Promise.all([
        listCashJournals(),
        listBranches(),
        listKasaCurrencyAdaptations(),
      ]);
      setRows(a);
      setBranches(br);
      setKasaAdaptations(kasa);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (branches.length === 0) return;
    const active = branches.filter((b) => b.is_active);
    const def = active.find((b) => b.is_default) ?? active[0];
    if (!def) return;
    setBranchId((prev) => prev || def.id);
  }, [branches]);

  const currencyOptions = useMemo(() => {
    const cc = companyCode.trim();
    const set = new Set<string>();
    for (const r of kasaAdaptations) {
      if (r.company_code.trim() !== cc) continue;
      const lab = r.currency_label.trim().toUpperCase();
      if (lab.length === 3) set.add(lab);
    }
    return [...set].sort();
  }, [kasaAdaptations, companyCode]);

  useEffect(() => {
    if (currencyOptions.length === 0) return;
    const cur = currencyCode.trim().toUpperCase();
    if (!currencyOptions.includes(cur)) {
      setCurrencyCode(currencyOptions[0]);
    }
  }, [currencyOptions, currencyCode]);

  const duplicateRow = useMemo(() => {
    const cc = companyCode.trim();
    const jn = journalNumber.trim();
    const cur = currencyCode.trim().toUpperCase();
    if (!cc || !jn || cur.length !== 3) return false;
    return rows.some(
      (r) =>
        r.company_code.trim() === cc &&
        r.journal_number.trim() === jn &&
        r.currency_code.trim().toUpperCase() === cur,
    );
  }, [rows, companyCode, journalNumber, currencyCode]);

  useEffect(() => {
    setJustSavedCombo(false);
  }, [companyCode, journalNumber, currencyCode]);

  useEffect(() => {
    const cc = companyCode.trim();
    const jn = journalNumber.trim();
    const cur = currencyCode.trim().toUpperCase();
    if (cc.length < 1 || jn.length < 1 || cur.length !== 3) {
      setResolved(null);
      setResolveErr('');
      return;
    }
    const t = window.setTimeout(() => {
      setResolveLoading(true);
      setResolveErr('');
      void resolveCashJournalAccount({ company_code: cc, journal_number: jn, currency_code: cur })
        .then((r) => {
          setResolved(r);
          setResolveErr('');
        })
        .catch((e: unknown) => {
          setResolved(null);
          setResolveErr(errMsg(e));
        })
        .finally(() => setResolveLoading(false));
    }, 350);
    return () => window.clearTimeout(t);
  }, [companyCode, journalNumber, currencyCode]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    if (!resolved) {
      setErr('Muhasebe hesabı önizlemesi yok; kasa uyarlamalarını ve hesap planını kontrol edin.');
      return;
    }
    if (duplicateRow) {
      setErr(
        'Bu şirket kodu, kasa numarası ve para birimi için zaten bir kasa defteri var. Listeden kontrol edin veya farklı bir kombinasyon girin.',
      );
      return;
    }
    try {
      const bid = branchId.trim();
      if (!bid) {
        setErr('Şube seçimi zorunludur.');
        return;
      }
      await createCashJournal({
        company_code: companyCode.trim(),
        journal_number: journalNumber.trim(),
        name: name.trim(),
        currency_code: currencyCode.trim().toUpperCase(),
        branch_id: bid,
        is_active: true,
      });
      setJustSavedCombo(true);
      setName('');
      await load();
    } catch (ex: unknown) {
      setErr(errMsg(ex));
    }
  }

  if (!canView) {
    return (
      <p className="text-sm text-text-muted">
        Bu ekran için muhasebe görüntüleme ve finans kasa tanımı izni gerekir.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold text-text-heading">Kasa yarat</h1>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {canManage && (
        <Card className="rounded-2xl border-slate-200/90 p-6">
          <h2 className="text-sm font-semibold text-text-heading">Yeni kasa</h2>
          <p className="mt-1 text-xs text-text-muted leading-relaxed max-w-2xl">
            Muhasebe hesabı, kasa uyarlamalarında tanımlı şirket kodu ve para birimine göre hesap planından
            otomatik getirilir; burada değiştirilemez.
          </p>
          <form onSubmit={handleCreate} className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs text-text-muted">Şirket kodu</label>
              <input
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums uppercase"
                value={companyCode}
                onChange={(e) => setCompanyCode(e.target.value.slice(0, 4))}
                maxLength={4}
                required
                autoComplete="off"
              />
            </div>
            <div>
              <label className="text-xs text-text-muted">Kasa numarası</label>
              <input
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                value={journalNumber}
                onChange={(e) => setJournalNumber(e.target.value.slice(0, 4))}
                maxLength={4}
                required
                autoComplete="off"
              />
            </div>
            <div>
              <label className="text-xs text-text-muted">Para birimi</label>
              <select
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm uppercase"
                value={currencyOptions.includes(currencyCode.trim().toUpperCase()) ? currencyCode.trim().toUpperCase() : ''}
                onChange={(e) => setCurrencyCode(e.target.value)}
                required
                disabled={currencyOptions.length === 0}
              >
                {currencyOptions.length === 0 ? (
                  <option value="">—</option>
                ) : (
                  currencyOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))
                )}
              </select>
              {currencyOptions.length === 0 ? (
                <p className="mt-1 text-xs text-amber-800">
                  Bu şirket kodu için kasa uyarlamalarında para birimi tanımı yok; önce uyarlamaya satır ekleyin.
                </p>
              ) : null}
            </div>
            <div>
              <label className="text-xs text-text-muted">Tanım</label>
              <input
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 30))}
                maxLength={30}
                required
                placeholder="Kısa açıklama"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs text-text-muted">Muhasebe hesabı</label>
              <input
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-text-heading"
                readOnly
                value={
                  resolveLoading
                    ? 'Yükleniyor…'
                    : resolved
                      ? `${resolved.gl_account_code} — ${resolved.gl_account_name}`
                      : resolveErr || '—'
                }
              />
              {resolveErr ? <p className="mt-1 text-xs text-amber-800">{resolveErr}</p> : null}
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs text-text-muted">Şube</label>
              <select
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                required
              >
                {branches.length === 0 ? (
                  <option value="">Şube yükleniyor…</option>
                ) : (
                  branches
                    .filter((b) => b.is_active)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                        {b.is_default ? ' (Merkez)' : ''}
                      </option>
                    ))
                )}
              </select>
            </div>
            {duplicateRow && !justSavedCombo ? (
              <p className="sm:col-span-2 text-xs text-amber-800">
                Bu kombinasyon listede zaten tanımlı; tekrar kayıt oluşturulamaz.
              </p>
            ) : null}
            {justSavedCombo ? (
              <p className="sm:col-span-2 text-xs text-emerald-800">Kasa defteri kaydedildi.</p>
            ) : null}
            <div className="sm:col-span-2">
              <Button type="submit" disabled={!resolved || Boolean(resolveErr) || duplicateRow}>
                Kaydet
              </Button>
            </div>
          </form>
          {err ? <p className="mt-2 text-sm text-error">{err}</p> : null}
        </Card>
      )}

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-200/80 bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Şirket</th>
                <th className="px-4 py-3 font-semibold">Kasa no</th>
                <th className="px-4 py-3 font-semibold">Para birimi</th>
                <th className="px-4 py-3 font-semibold">Tanım</th>
                <th className="px-4 py-3 font-semibold">Muhasebe hesabı</th>
                <th className="px-4 py-3 font-semibold">Aktif</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-text-muted">
                    Kayıt yok.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100/90">
                    <td className="px-4 py-2 font-mono text-xs tabular-nums">{r.company_code}</td>
                    <td className="px-4 py-2 font-mono text-xs">{r.journal_number}</td>
                    <td className="px-4 py-2 font-mono text-xs">{r.currency_code}</td>
                    <td className="px-4 py-2">{r.name}</td>
                    <td className="px-4 py-2 text-xs">
                      {r.gl_account_code ? `${r.gl_account_code} — ${r.gl_account_name ?? ''}` : '—'}
                    </td>
                    <td className="px-4 py-2">{r.is_active ? 'Evet' : 'Hayır'}</td>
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
