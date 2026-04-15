'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  createGeneralBankCode,
  deleteGeneralBankCode,
  getGeneralBankCodes,
  updateGeneralBankCode,
} from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type { GeneralBankCodeRow } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

type DraftRow = GeneralBankCodeRow & { clientKey: string; isNew?: boolean };

function emptyDraft(): DraftRow {
  return {
    clientKey: typeof crypto !== 'undefined' ? crypto.randomUUID() : String(Math.random()),
    isNew: true,
    bankcode: '',
    bank: '',
    bankdesc: '',
    bankacc: '',
    currency: 'TRY',
    checkacc: '',
    swift: '',
  };
}

function normalizeBankCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}

function normalizeBankDigits(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (!d) return '';
  return d.slice(-4).padStart(4, '0');
}

function isBlankNewRow(row: DraftRow): boolean {
  if (!row.isNew) return false;
  const bc = normalizeBankCode(row.bankcode);
  const bank = normalizeBankDigits(row.bank);
  return bc.length === 0 && bank.length === 0;
}

function validateRowForSave(row: DraftRow): string | null {
  if (isBlankNewRow(row)) return null;
  const bc = normalizeBankCode(row.bankcode);
  const bank = normalizeBankDigits(row.bank);
  if (bc.length !== 5) {
    return 'Her satır için banka kodu tam 5 karakter olmalıdır (A–Z, 0–9).';
  }
  if (bank.length !== 4) {
    return 'Banka numarası 4 haneli olmalıdır.';
  }
  if (!/^[A-Z]{3}$/.test(row.currency.trim().toUpperCase())) {
    return 'Para birimi üç harf ile girilmelidir (örn. TRY).';
  }
  return null;
}

export default function AdminBankGeneralSettingsPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const fetchRows = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setError('');
    setSuccessMessage('');
    try {
      const data = await getGeneralBankCodes(systemKey);
      setRows(
        data.map((r) => ({
          ...r,
          bankacc: r.bankacc ?? '',
          checkacc: r.checkacc ?? '',
          swift: r.swift ?? '',
          clientKey: `${r.bankcode}-${r.bank}`,
        })),
      );
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Banka listesi yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    void fetchRows();
  }, [fetchRows]);

  function updateRow(clientKey: string, patch: Partial<DraftRow>) {
    setRows((prev) => prev.map((r) => (r.clientKey === clientKey ? { ...r, ...patch } : r)));
  }

  function addRow() {
    setRows((prev) => [...prev, emptyDraft()]);
  }

  async function handleSaveAll() {
    if (!systemKey) return;
    const toSave = rows.filter((r) => !isBlankNewRow(r));
    for (const row of toSave) {
      const msg = validateRowForSave(row);
      if (msg) {
        setError(msg);
        return;
      }
    }
    if (toSave.length === 0) {
      setError('Kaydedilecek dolu satır yok. Yeni satır ekleyip banka kodu ve numarasını doldurun.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccessMessage('');
    try {
      for (const row of toSave) {
        const bc = normalizeBankCode(row.bankcode);
        const bank = normalizeBankDigits(row.bank);
        if (row.isNew) {
          await createGeneralBankCode(systemKey, {
            bankcode: bc,
            bank,
            bankdesc: row.bankdesc.trim(),
            bankacc: row.bankacc?.trim() || null,
            currency: row.currency.trim().toUpperCase(),
            checkacc: row.checkacc?.trim() || null,
            swift: row.swift?.trim() ? row.swift.trim().toUpperCase() : null,
          });
        } else {
          await updateGeneralBankCode(systemKey, {
            bankcode: bc,
            bank,
            bankdesc: row.bankdesc.trim(),
            bankacc: row.bankacc?.trim() || null,
            currency: row.currency.trim().toUpperCase(),
            checkacc: row.checkacc?.trim() || null,
            swift: row.swift?.trim() ? row.swift.trim().toUpperCase() : null,
          });
        }
      }
      setSuccessMessage('Kayıtlar kaydedildi.');
      await fetchRows();
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kayıt sırasında bir hata oluştu.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(row: DraftRow) {
    if (!systemKey || row.isNew) {
      setRows((prev) => prev.filter((r) => r.clientKey !== row.clientKey));
      return;
    }
    setDeletingId(row.clientKey);
    setError('');
    setSuccessMessage('');
    try {
      await deleteGeneralBankCode(systemKey, {
        bankcode: normalizeBankCode(row.bankcode),
        bank: normalizeBankDigits(row.bank),
      });
      setSuccessMessage('Kayıt silindi.');
      await fetchRows();
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kayıt silinemedi.'));
    } finally {
      setDeletingId(null);
    }
  }

  const inputClass =
    'rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-text-heading shadow-sm outline-none transition focus:border-primary/35 focus:ring-2 focus:ring-primary/10';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-text-heading sm:text-xl">Banka tanımları</h2>
          <p className="mt-1 max-w-2xl text-sm text-text-body">
            Müşteri şirketlerinin banka hesabı tanımlarında kullanılacak merkezi banka ve muhasebe kodlarını buradan
            yönetin. Değişiklikleri tabloda yaptıktan sonra <strong className="text-text-heading">Kaydet</strong> ile
            toplu olarak saklayın.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" onClick={() => void fetchRows()} disabled={loading || saving}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </Button>
          <Button onClick={() => void handleSaveAll()} loading={saving} disabled={loading}>
            <Save className="h-4 w-4" />
            Kaydet
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200/90 bg-rose-50/90 px-4 py-3 text-sm text-rose-900 shadow-sm">
          {error}
        </div>
      )}
      {successMessage && (
        <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/90 px-4 py-3 text-sm text-emerald-900 shadow-sm">
          {successMessage}
        </div>
      )}

      <div className="overflow-hidden rounded-[1.5rem] border border-slate-200/90 bg-white shadow-[0_18px_50px_rgba(15,23,42,0.06)] ring-1 ring-slate-100/80">
        <div className="border-b border-slate-100 bg-gradient-to-r from-slate-50/90 to-white px-5 py-4 sm:px-6">
          <h3 className="text-base font-semibold text-text-heading">Merkezi banka listesi</h3>
          <p className="mt-1 text-sm text-text-body">
            Alan adları ERP veri modeliyle uyumludur; tablo geniş olduğunda yatay kaydırma kullanabilirsiniz.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/90 text-xs">
              <tr className="text-slate-600">
                <th className="px-4 py-3 font-semibold">
                  <span className="block">Banka kodu</span>
                  <span className="mt-0.5 block font-normal text-[10px] uppercase tracking-wide text-slate-400">
                    5 karakter
                  </span>
                </th>
                <th className="px-4 py-3 font-semibold">
                  <span className="block">Banka no</span>
                  <span className="mt-0.5 block font-normal text-[10px] uppercase tracking-wide text-slate-400">
                    4 hane
                  </span>
                </th>
                <th className="min-w-[10rem] px-4 py-3 font-semibold">Banka adı</th>
                <th className="px-4 py-3 font-semibold">
                  <span className="block">Muhasebe hesabı</span>
                  <span className="mt-0.5 block font-normal text-[10px] text-slate-400">BANKACC</span>
                </th>
                <th className="px-4 py-3 font-semibold">Para birimi</th>
                <th className="px-4 py-3 font-semibold">
                  <span className="block">Çek hesabı</span>
                  <span className="mt-0.5 block font-normal text-[10px] text-slate-400">CHECKACC</span>
                </th>
                <th className="px-4 py-3 font-semibold">SWIFT</th>
                <th className="w-[110px] px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={addRow}
                    disabled={loading || saving}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-primary/20 bg-white text-primary shadow-sm transition hover:border-primary/35 hover:bg-primary-soft/60 disabled:cursor-not-allowed disabled:opacity-45"
                    aria-label="Satır ekle"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-6 py-14 text-center text-text-muted">
                    <span className="inline-flex items-center gap-2">
                      <RefreshCw className="h-4 w-4 animate-spin opacity-60" aria-hidden />
                      Yükleniyor…
                    </span>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-14 text-center text-sm text-text-muted">
                    Henüz kayıt yok. Tablo başlığındaki <strong className="text-text-heading">+</strong> ile satır
                    ekleyin, sonra <strong className="text-text-heading">Kaydet</strong>’e basın.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={row.clientKey}
                    className="border-b border-slate-100/90 align-top transition-colors last:border-b-0 hover:bg-slate-50/50"
                  >
                    <td className="px-4 py-3">
                      <input
                        className={`${inputClass} w-[5.5rem] font-mono uppercase`}
                        value={row.bankcode}
                        disabled={!row.isNew}
                        maxLength={5}
                        onChange={(e) => updateRow(row.clientKey, { bankcode: normalizeBankCode(e.target.value) })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className={`${inputClass} w-[4.5rem] font-mono tabular-nums`}
                        value={row.bank}
                        disabled={!row.isNew}
                        maxLength={4}
                        onChange={(e) => updateRow(row.clientKey, { bank: normalizeBankDigits(e.target.value) })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className={`${inputClass} min-w-[160px] max-w-[220px]`}
                        value={row.bankdesc}
                        onChange={(e) => updateRow(row.clientKey, { bankdesc: e.target.value })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className={`${inputClass} w-[110px] font-mono`}
                        value={row.bankacc ?? ''}
                        onChange={(e) => updateRow(row.clientKey, { bankacc: e.target.value })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className={`${inputClass} w-14 font-mono uppercase`}
                        value={row.currency}
                        maxLength={3}
                        onChange={(e) =>
                          updateRow(row.clientKey, { currency: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })
                        }
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className={`${inputClass} w-[110px] font-mono`}
                        value={row.checkacc ?? ''}
                        onChange={(e) => updateRow(row.clientKey, { checkacc: e.target.value })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className={`${inputClass} w-[120px] font-mono uppercase`}
                        value={row.swift ?? ''}
                        maxLength={11}
                        onChange={(e) =>
                          updateRow(row.clientKey, { swift: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })
                        }
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={deletingId === row.clientKey || saving}
                        onClick={() => void handleDelete(row)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                        aria-label="Satırı sil"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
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
