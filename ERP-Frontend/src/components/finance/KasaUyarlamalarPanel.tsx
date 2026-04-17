'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Banknote, Plus, RefreshCw, Table, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import {
  VOUCHER_ENTRY_MANAGE,
  VOUCHER_ENTRY_TAB_ADAPTATIONS,
  VOUCHER_ENTRY_VIEW,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import {
  listBranches,
  type AccountingBranch,
} from '@/features/finance/services/accountingSetupApi';
import {
  createKasaCurrencyAdaptation,
  deleteKasaCurrencyAdaptation,
  listKasaCurrencyAdaptations,
  type KasaCurrencyAdaptationRow,
} from '@/features/finance/services/voucherEntryApi';
import { isAxiosError } from 'axios';

/**
 * Kasa uyarlaması / kasa defterinde kullanılan şirket kodu alanı, şube kodunun ilk 4 karakteridir
 * (CashJournal.company_code ile aynı kural).
 */
function branchToCompanyCode(branch: AccountingBranch | undefined): string {
  if (!branch?.code) return '';
  return branch.code.trim().slice(0, 4).toUpperCase();
}

function findBranchForCompanyCode(
  branches: AccountingBranch[],
  companyCode: string,
): AccountingBranch | undefined {
  const cc = companyCode.trim().toUpperCase();
  if (!cc) return undefined;
  return branches.find((b) => branchToCompanyCode(b) === cc);
}

function errMessage(e: unknown): string {
  if (isAxiosError(e) && e.response?.data && typeof e.response.data === 'object') {
    const d = e.response.data as { detail?: unknown };
    if (typeof d.detail === 'string') return d.detail;
  }
  return 'İşlem başarısız.';
}

export default function KasaUyarlamalarPanel() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([VOUCHER_ENTRY_VIEW, VOUCHER_ENTRY_TAB_ADAPTATIONS]);
  const canManage = hasAllPermissions([VOUCHER_ENTRY_MANAGE]);

  const [rows, setRows] = useState<KasaCurrencyAdaptationRow[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [branchId, setBranchId] = useState('');
  const [kasaCode, setKasaCode] = useState('');
  const [currencySeq, setCurrencySeq] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [currencyLabel, setCurrencyLabel] = useState('');

  const companyCode = useMemo(() => {
    const b = branches.find((x) => x.id === branchId);
    return branchToCompanyCode(b);
  }, [branches, branchId]);

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setErr('');
    try {
      const [r, br] = await Promise.all([listKasaCurrencyAdaptations(), listBranches()]);
      setRows(r);
      setBranches(br.filter((b) => b.is_active));
    } catch {
      setRows([]);
      setErr('Liste yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (branches.length === 0) return;
    setBranchId((prev) => {
      if (prev && branches.some((b) => b.id === prev)) return prev;
      const def = branches.find((b) => b.is_default) ?? branches[0];
      return def?.id ?? '';
    });
  }, [branches]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    const cc = companyCode.trim();
    if (!cc || cc.length < 1) {
      setErr('Lütfen şube seçin.');
      return;
    }
    const kc = kasaCode.trim();
    const cs = currencySeq.trim();
    const an = accountNumber.trim();
    const cl = currencyLabel.trim();
    if (!kc || !cs || !an || !cl) {
      setErr('Kasa kodu, para sıra numarası, muhasebe hesap numarası ve para birimini doldurun.');
      return;
    }
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      await createKasaCurrencyAdaptation({
        kasa_code: kc,
        company_code: cc,
        currency_seq: cs,
        account_number: an,
        currency_label: cl.toUpperCase(),
      });
      setMsg('Kasa uyarlaması eklendi. Fiş girişinde ilgili para birimi için geçerli olur.');
      await load();
    } catch (e: unknown) {
      setErr(errMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!canManage) return;
    if (!window.confirm('Bu satırı silmek istiyor musunuz?')) return;
    setErr('');
    setMsg('');
    try {
      await deleteKasaCurrencyAdaptation(id);
      setMsg('Satır silindi.');
      await load();
    } catch (e: unknown) {
      setErr(errMessage(e));
    }
  }

  function branchLabelForRow(companyCode: string): string {
    const b = findBranchForCompanyCode(branches, companyCode);
    if (b) {
      return `${b.code} — ${b.name}`;
    }
    return companyCode;
  }

  if (!canView) {
    return <p className="text-sm text-text-muted">Bu ekran için yetkiniz yok.</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <h1 className="text-lg font-semibold text-text-heading">Kasa uyarlamaları</h1>
          <p className="mt-1 text-sm text-text-muted leading-relaxed">
            Kasa hareketlerinde kullanılacak muhasebe hesabı ile para birimi eşlemesini şube bazında tanımlayın.
            Şube seçiminiz, organizasyon yapınızdaki kayıtlarla uyumludur.
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {err ? <p className="text-sm text-red-600">{err}</p> : null}
      {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}

      {canManage && (
        <Card className="rounded-2xl border-slate-200/90 p-6 shadow-sm">
          <div className="mb-6 flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Banknote className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <h2 className="text-base font-semibold text-text-heading">Yeni kasa uyarlaması</h2>
              <p className="mt-0.5 text-xs text-text-muted">
                Şubenizi seçin; kasa kodu, para sırası, muhasebe hesap numarası ve para birimini kayıt altına
                alın.
              </p>
            </div>
          </div>

          {branches.length === 0 ? (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
              Aktif şube kaydı bulunmuyor. Önce şube tanımlarınızı tamamlayın; ardından kasa eşlemesi
              ekleyebilirsiniz.
            </p>
          ) : (
            <form onSubmit={handleAdd} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="space-y-1.5 text-sm sm:col-span-2 lg:col-span-3">
                  <span className="text-text-muted">Şube</span>
                  <select
                    className="mt-0.5 w-full max-w-xl rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-sm"
                    value={branchId}
                    required
                    onChange={(e) => setBranchId(e.target.value)}
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                        {b.is_default ? ' (varsayılan)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="text-text-muted">Kasa kodu</span>
                  <input
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums"
                    value={kasaCode}
                    onChange={(e) => setKasaCode(e.target.value)}
                    maxLength={10}
                    required
                    autoComplete="off"
                  />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="text-text-muted">Para sıra numarası</span>
                  <input
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums"
                    value={currencySeq}
                    onChange={(e) => setCurrencySeq(e.target.value)}
                    maxLength={4}
                    required
                    title="Para birimi sıra numarası"
                  />
                </label>
                <label className="space-y-1.5 text-sm sm:col-span-2">
                  <span className="text-text-muted">Muhasebe hesap numarası</span>
                  <input
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    maxLength={20}
                    required
                  />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="text-text-muted">Para birimi (ISO)</span>
                  <input
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm uppercase"
                    value={currencyLabel}
                    onChange={(e) => setCurrencyLabel(e.target.value.toUpperCase())}
                    maxLength={3}
                    required
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
                <Button type="submit" disabled={saving || !branchId}>
                  <Plus className="h-4 w-4" />
                  Uyarlamayı kaydet
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
          <Table className="h-4 w-4 text-primary" aria-hidden />
          <div>
            <span className="text-sm font-medium text-text-heading">Kayıtlı kasa ve para birimi eşleştirmeleri</span>
            <p className="text-xs text-text-muted mt-0.5">
              Aynı kasa için para birimi kodları yinelenmemelidir.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-slate-200/80 bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Kasa kodu</th>
                <th className="px-4 py-3 font-semibold">Şube</th>
                <th className="px-4 py-3 font-semibold">Para sıra no</th>
                <th className="px-4 py-3 font-semibold">Muhasebe hesap no</th>
                <th className="px-4 py-3 font-semibold">Para birimi</th>
                {canManage ? (
                  <th className="px-4 py-3 font-semibold w-24" aria-label="İşlem" />
                ) : null}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={canManage ? 6 : 5} className="px-4 py-8 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 6 : 5} className="px-4 py-8 text-center text-text-muted">
                    Kayıt yok. Yukarıdan satır ekleyebilirsiniz.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100/90">
                    <td className="px-4 py-2 font-mono text-xs">{r.kasa_code}</td>
                    <td className="px-4 py-2 text-xs">
                      <span className="text-text-heading">{branchLabelForRow(r.company_code)}</span>
                      {!findBranchForCompanyCode(branches, r.company_code) ? (
                        <span className="ml-1 text-[11px] text-amber-800">(şube eşleşmesi yok)</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs">{r.currency_seq}</td>
                    <td className="px-4 py-2 font-mono text-xs font-semibold">{r.account_number}</td>
                    <td className="px-4 py-2 font-mono text-xs font-semibold">{r.currency_label}</td>
                    {canManage ? (
                      <td className="px-4 py-2">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-xs text-red-700 hover:bg-red-50"
                          onClick={() => void handleDelete(r.id)}
                          aria-label="Sil"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Sil
                        </button>
                      </td>
                    ) : null}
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
