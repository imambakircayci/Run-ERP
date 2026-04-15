'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Landmark, Plus, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import {
  VOUCHER_ENTRY_MANAGE,
  VOUCHER_ENTRY_TAB_ADAPTATIONS,
  VOUCHER_ENTRY_TAB_BANK,
  VOUCHER_ENTRY_VIEW,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import {
  createUserBankCode,
  listGeneralBankCodeTemplates,
  type GeneralBankCodeTemplateRow,
} from '@/features/finance/services/voucherEntryApi';
import { isAxiosError } from 'axios';

function errMessage(e: unknown): string {
  if (isAxiosError(e) && e.response?.data && typeof e.response.data === 'object') {
    const d = e.response.data as { detail?: unknown };
    if (typeof d.detail === 'string') return d.detail;
  }
  return 'İşlem başarısız.';
}

function templateKey(t: GeneralBankCodeTemplateRow): string {
  return `${t.bankcode}|${t.bank}`;
}

export default function UserBankUyarlamalarPanel() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([
    VOUCHER_ENTRY_VIEW,
    VOUCHER_ENTRY_TAB_ADAPTATIONS,
    VOUCHER_ENTRY_TAB_BANK,
  ]);
  const canManage = hasAllPermissions([VOUCHER_ENTRY_MANAGE]);

  const [templates, setTemplates] = useState<GeneralBankCodeTemplateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [templateKeySel, setTemplateKeySel] = useState('');
  const [companyCode, setCompanyCode] = useState('1000');
  const [branch, setBranch] = useState('');
  const [bankAccNum, setBankAccNum] = useState('');
  const [iban, setIban] = useState('');

  const selectedTemplate = useMemo(
    () => templates.find((t) => templateKey(t) === templateKeySel) ?? null,
    [templates, templateKeySel],
  );

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setErr('');
    try {
      const t = await listGeneralBankCodeTemplates();
      setTemplates(t);
    } catch {
      setErr('Şablon listesi yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void load();
  }, [load]);

  function applyTemplateSelection(key: string) {
    setTemplateKeySel(key);
    const hit = templates.find((t) => templateKey(t) === key);
    if (!hit) return;
    setIban('');
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage || !selectedTemplate) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const bankDigits = String(selectedTemplate.bank ?? '')
        .replace(/\D/g, '')
        .padStart(4, '0')
        .slice(-4);
      await createUserBankCode({
        company_code: companyCode.trim(),
        bankcode: selectedTemplate.bankcode.trim().toUpperCase(),
        bank: bankDigits,
        branch: branch.trim().toUpperCase(),
        bank_acc_num: bankAccNum.replace(/\s/g, ''),
        bankdesc: selectedTemplate.bankdesc?.trim() ?? '',
        iban: iban.trim() || null,
        bankacc: selectedTemplate.bankacc?.trim() || null,
        currency: (selectedTemplate.currency ?? 'TRY').trim().toUpperCase(),
        checkacc: selectedTemplate.checkacc?.trim() || null,
        swift: selectedTemplate.swift?.trim() ? selectedTemplate.swift.trim().toUpperCase() : null,
      });
      setMsg('Banka uyarlaması eklendi. Fiş girişinde banka satırı olarak kullanılabilir.');
      setBranch('');
      setBankAccNum('');
      setIban('');
    } catch (e: unknown) {
      setErr(errMessage(e));
    } finally {
      setSaving(false);
    }
  }

  if (!canView) {
    return <p className="text-sm text-text-muted">Bu ekran için yetkiniz yok.</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <h1 className="text-lg font-semibold text-text-heading">Banka uyarlamaları</h1>
          <p className="mt-1 text-sm text-text-muted leading-relaxed">
            Önce <strong>genel banka şablonu</strong> seçilir; banka kodu ve kurumsal alanlar otomatik gelir.
            Yalnızca şirket kodu, şube ve hesap numarasını tamamlayın. Genel şablonlar yönetim panelindeki
            genel banka kodu tablosundan gelir.
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {err ? <p className="text-sm text-red-600">{err}</p> : null}
      {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}

      {loading ? (
        <p className="text-sm text-text-muted">Yükleniyor…</p>
      ) : templates.length === 0 ? (
        <Card className="rounded-2xl border-amber-200/80 bg-amber-50/50 p-5 text-sm text-amber-950">
          Tanımlı genel banka şablonu yok. Yönetim panelinde genel banka kodları eklendikten sonra burada
          listelenir.
        </Card>
      ) : null}

      {canManage && !loading && templates.length > 0 ? (
        <Card className="rounded-2xl border-slate-200/90 p-6 shadow-sm">
          <div className="mb-6 flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Landmark className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <h2 className="text-base font-semibold text-text-heading">Yeni banka uyarlaması</h2>
              <p className="mt-0.5 text-xs text-text-muted">
                Şablon seçimi zorunludur; banka tanımlayıcı kodları elle girilmez.
              </p>
            </div>
          </div>

          <form onSubmit={handleAdd} className="space-y-6">
            <div className="space-y-2">
              <label className="text-xs font-medium text-text-heading">Banka şablonu</label>
              <select
                className="w-full max-w-xl rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-sm"
                value={templateKeySel}
                required
                onChange={(e) => applyTemplateSelection(e.target.value)}
              >
                <option value="">— Şablon seçin —</option>
                {templates.map((t) => (
                  <option key={templateKey(t)} value={templateKey(t)}>
                    {t.bankdesc || 'Banka'} · {t.bankcode} / {t.bank} · {t.currency}
                  </option>
                ))}
              </select>
            </div>

            {selectedTemplate ? (
              <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 p-4">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-text-muted">
                  Şablondan gelen bilgiler
                </p>
                <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                  <div>
                    <dt className="text-xs text-text-muted">Banka kodu (5)</dt>
                    <dd className="font-mono text-sm font-medium text-text-heading">{selectedTemplate.bankcode}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-muted">Banka alan kodu (4)</dt>
                    <dd className="font-mono text-sm font-medium text-text-heading">{selectedTemplate.bank}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-muted">Para birimi</dt>
                    <dd className="font-mono text-sm font-medium text-text-heading">{selectedTemplate.currency}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-text-muted">Banka adı / açıklama</dt>
                    <dd className="text-sm text-text-heading">{selectedTemplate.bankdesc || '—'}</dd>
                  </div>
                  {selectedTemplate.bankacc ? (
                    <div>
                      <dt className="text-xs text-text-muted">GL banka hesabı (referans)</dt>
                      <dd className="font-mono text-xs text-text-heading">{selectedTemplate.bankacc}</dd>
                    </div>
                  ) : null}
                  {selectedTemplate.checkacc ? (
                    <div>
                      <dt className="text-xs text-text-muted">Kontrol hesabı</dt>
                      <dd className="font-mono text-xs text-text-heading">{selectedTemplate.checkacc}</dd>
                    </div>
                  ) : null}
                  {selectedTemplate.swift ? (
                    <div>
                      <dt className="text-xs text-text-muted">SWIFT</dt>
                      <dd className="font-mono text-xs text-text-heading">{selectedTemplate.swift}</dd>
                    </div>
                  ) : null}
                </dl>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1.5 text-sm">
                <span className="text-text-muted">Şirket kodu</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums"
                  value={companyCode}
                  onChange={(e) => setCompanyCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  maxLength={4}
                  required
                  autoComplete="off"
                />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="text-text-muted">Şube kodu</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm uppercase"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 5))}
                  maxLength={5}
                  required
                  placeholder="Örn. 01234"
                />
              </label>
              <label className="space-y-1.5 text-sm sm:col-span-2 lg:col-span-1">
                <span className="text-text-muted">Hesap numarası</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm"
                  value={bankAccNum}
                  onChange={(e) => setBankAccNum(e.target.value)}
                  required
                  autoComplete="off"
                />
              </label>
              <label className="space-y-1.5 text-sm sm:col-span-2">
                <span className="text-text-muted">IBAN (isteğe bağlı)</span>
                <input
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm uppercase"
                  value={iban}
                  onChange={(e) => setIban(e.target.value.toUpperCase().replace(/\s/g, ''))}
                  placeholder="TR…"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
              <Button type="submit" disabled={saving || !selectedTemplate}>
                <Plus className="h-4 w-4" />
                Uyarlamayı kaydet
              </Button>
              <p className="text-xs text-text-muted">
                Kayıt, fiş girişinde banka satırı seçiminde kullanılır.
              </p>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
