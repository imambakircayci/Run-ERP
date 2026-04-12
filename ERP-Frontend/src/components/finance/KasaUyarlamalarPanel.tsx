'use client';

import { useCallback, useEffect, useState } from 'react';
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
  createKasaCurrencyAdaptation,
  deleteKasaCurrencyAdaptation,
  listKasaCurrencyAdaptations,
  type KasaCurrencyAdaptationRow,
} from '@/features/finance/services/voucherEntryApi';
import { isAxiosError } from 'axios';

/** Tenant senkronundaki varsayılan dört satırla aynı yapı (kasa 100, şirket 1000). */
const KASA_SABLONLARI = [
  {
    id: 'try',
    baslik: 'TRY — Ana kasa',
    kasa_code: '100',
    company_code: '1000',
    currency_seq: '001',
    account_number: '1001000001',
    currency_label: 'TRY',
  },
  {
    id: 'eur',
    baslik: 'EUR — Döviz kasası (EUR)',
    kasa_code: '100',
    company_code: '1000',
    currency_seq: '002',
    account_number: '1001000002',
    currency_label: 'EUR',
  },
  {
    id: 'usd',
    baslik: 'USD — Döviz kasası (USD)',
    kasa_code: '100',
    company_code: '1000',
    currency_seq: '003',
    account_number: '1001000003',
    currency_label: 'USD',
  },
  {
    id: 'gbp',
    baslik: 'GBP — Döviz kasası (GBP)',
    kasa_code: '100',
    company_code: '1000',
    currency_seq: '004',
    account_number: '1001000004',
    currency_label: 'GBP',
  },
] as const;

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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [sablonId, setSablonId] = useState<string>('try');
  const [kasaCode, setKasaCode] = useState('100');
  const [companyCode, setCompanyCode] = useState('1000');
  const [currencySeq, setCurrencySeq] = useState('001');
  const [accountNumber, setAccountNumber] = useState('1001000001');
  const [currencyLabel, setCurrencyLabel] = useState('TRY');

  function uygulaSablon(id: string) {
    setSablonId(id);
    if (id === 'ozel') {
      return;
    }
    const hit = KASA_SABLONLARI.find((s) => s.id === id);
    if (!hit) return;
    setKasaCode(hit.kasa_code);
    setCompanyCode(hit.company_code);
    setCurrencySeq(hit.currency_seq);
    setAccountNumber(hit.account_number);
    setCurrencyLabel(hit.currency_label);
  }

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setErr('');
    try {
      const r = await listKasaCurrencyAdaptations();
      setRows(r);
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

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      await createKasaCurrencyAdaptation({
        kasa_code: kasaCode.trim(),
        company_code: companyCode.trim(),
        currency_seq: currencySeq.trim(),
        account_number: accountNumber.trim(),
        currency_label: currencyLabel.trim().toUpperCase(),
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

  if (!canView) {
    return <p className="text-sm text-text-muted">Bu ekran için yetkiniz yok.</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <h1 className="text-lg font-semibold text-text-heading">Kasa uyarlamaları</h1>
          <p className="mt-1 text-sm text-text-muted leading-relaxed">
            Fiş girişinde <strong>kasa satırı</strong> seçildiğinde hangi muhasebe hesabının ve para sıra
            numarasının kullanılacağını burada eşlersiniz. Hazır şablon seçerek alanları doldurun; gerekirse
            şirket kodu veya hesap numarasını düzenleyin.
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
                Önce şablon seçin; kasa kodu, şirket, para sıra no ve muhasebe hesap numarası dolar.
              </p>
            </div>
          </div>

          <form onSubmit={handleAdd} className="space-y-5">
            <div className="space-y-2">
              <label className="text-xs font-medium text-text-heading">Hazır şablon</label>
              <select
                className="w-full max-w-xl rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-sm"
                value={sablonId}
                onChange={(e) => uygulaSablon(e.target.value)}
              >
                {KASA_SABLONLARI.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.baslik}
                  </option>
                ))}
                <option value="ozel">Özel — aşağıdaki alanları kendim dolduracağım</option>
              </select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1.5 text-sm">
                <span className="text-text-muted">Kasa kodu</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums"
                  value={kasaCode}
                  onChange={(e) => {
                    setSablonId('ozel');
                    setKasaCode(e.target.value);
                  }}
                  maxLength={10}
                  required
                  autoComplete="off"
                />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="text-text-muted">Şirket kodu</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums"
                  value={companyCode}
                  onChange={(e) => {
                    setSablonId('ozel');
                    setCompanyCode(e.target.value);
                  }}
                  maxLength={10}
                  required
                />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="text-text-muted">Para sıra numarası</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums"
                  value={currencySeq}
                  onChange={(e) => {
                    setSablonId('ozel');
                    setCurrencySeq(e.target.value);
                  }}
                  maxLength={4}
                  required
                  title="Kasa içinde para birimi sırası (örn. 001, 002)"
                />
              </label>
              <label className="space-y-1.5 text-sm sm:col-span-2">
                <span className="text-text-muted">Muhasebe hesap numarası</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums"
                  value={accountNumber}
                  onChange={(e) => {
                    setSablonId('ozel');
                    setAccountNumber(e.target.value);
                  }}
                  maxLength={20}
                  required
                />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="text-text-muted">Para birimi (ISO)</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm uppercase"
                  value={currencyLabel}
                  onChange={(e) => {
                    setSablonId('ozel');
                    setCurrencyLabel(e.target.value.toUpperCase());
                  }}
                  maxLength={3}
                  required
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
              <Button type="submit" disabled={saving}>
                <Plus className="h-4 w-4" />
                Uyarlamayı kaydet
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
          <Table className="h-4 w-4 text-primary" aria-hidden />
          <div>
            <span className="text-sm font-medium text-text-heading">Tanımlı kasa — para birimi eşlemeleri</span>
            <p className="text-xs text-text-muted mt-0.5">
              Fiş girişinde kasa hareketi için geçerli satırlar (kasa içinde para kodu benzersiz olmalıdır).
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-slate-200/80 bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Kasa kodu</th>
                <th className="px-4 py-3 font-semibold">Şirket kodu</th>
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
                    Kayıt yok. İlk kurulumda tenant senkronizasyonu varsayılan satırları oluşturabilir veya yukarıdan
                    ekleyebilirsiniz.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100/90">
                    <td className="px-4 py-2 font-mono text-xs">{r.kasa_code}</td>
                    <td className="px-4 py-2 font-mono text-xs">{r.company_code}</td>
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
