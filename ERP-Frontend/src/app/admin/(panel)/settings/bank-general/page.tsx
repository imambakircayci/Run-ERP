'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, Save, Settings2, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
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

export default function AdminBankGeneralSettingsPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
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
      setError(getAxiosErrorMessage(err, 'Banka kodları yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    void fetchRows();
  }, [fetchRows]);

  const hasDraftNew = useMemo(() => rows.some((r) => r.isNew), [rows]);

  function updateRow(clientKey: string, patch: Partial<DraftRow>) {
    setRows((prev) => prev.map((r) => (r.clientKey === clientKey ? { ...r, ...patch } : r)));
  }

  function addRow() {
    setRows((prev) => [...prev, emptyDraft()]);
  }

  async function handleSave(row: DraftRow) {
    if (!systemKey) return;
    const bc = normalizeBankCode(row.bankcode);
    const bank = normalizeBankDigits(row.bank);
    if (bc.length !== 5) {
      setError('BANKCODE tam 5 karakter (A–Z, 0–9) olmalıdır.');
      return;
    }
    if (bank.length !== 4) {
      setError('BANK 4 haneli sayı olmalıdır.');
      return;
    }
    if (!/^[A-Z]{3}$/.test(row.currency.trim().toUpperCase())) {
      setError('Para birimi 3 harf (örn. TRY) olmalıdır.');
      return;
    }

    setSavingId(row.clientKey);
    setError('');
    setSuccessMessage('');
    try {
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
        setSuccessMessage('Kayıt oluşturuldu.');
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
        setSuccessMessage('Kayıt güncellendi.');
      }
      await fetchRows();
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kayıt kaydedilemedi.'));
    } finally {
      setSavingId(null);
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

  return (
    <div className="max-w-6xl space-y-8">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Settings2 className="h-3.5 w-3.5" />
              Uyarlamalar
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Banka (genel)</h1>
              <p className="mt-1 text-sm text-white/80">
                Genel banka kodu tablosu; şirket banka tanımlarında otomatik doldurma için kullanılır.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        <Button variant="secondary" onClick={() => void fetchRows()} disabled={loading || !!savingId}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
        <Button variant="secondary" onClick={addRow} disabled={loading || hasDraftNew}>
          <Plus className="h-4 w-4" />
          Yeni satır
        </Button>
      </div>

      {error && <div className="rounded-lg border border-error/20 bg-error/8 px-4 py-3 text-sm text-error">{error}</div>}
      {successMessage && (
        <div className="rounded-lg border border-success/20 bg-success/8 px-4 py-3 text-sm text-success">
          {successMessage}
        </div>
      )}

      <Card className="overflow-hidden rounded-[1.6rem] border-slate-200/90 p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="border-b border-border bg-slate-50/80 text-xs text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">BANKCODE</th>
                <th className="px-4 py-3 font-semibold">BANK</th>
                <th className="px-4 py-3 font-semibold">Açıklama</th>
                <th className="px-4 py-3 font-semibold">BANKACC</th>
                <th className="px-4 py-3 font-semibold">Para</th>
                <th className="px-4 py-3 font-semibold">CHECKACC</th>
                <th className="px-4 py-3 font-semibold">SWIFT</th>
                <th className="w-[140px] px-4 py-3 text-right font-semibold">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-text-muted">
                    Yükleniyor...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-text-muted">
                    Henüz kayıt yok. «Yeni satır» ile ekleyin.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.clientKey} className="border-b border-border/80 align-top hover:bg-slate-50/40">
                    <td className="px-4 py-3">
                      <input
                        className="w-[5.5rem] rounded-lg border border-border px-2 py-1.5 font-mono text-xs uppercase"
                        value={row.bankcode}
                        disabled={!row.isNew}
                        maxLength={5}
                        onChange={(e) => updateRow(row.clientKey, { bankcode: normalizeBankCode(e.target.value) })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className="w-[4.5rem] rounded-lg border border-border px-2 py-1.5 font-mono text-xs tabular-nums"
                        value={row.bank}
                        disabled={!row.isNew}
                        maxLength={4}
                        onChange={(e) => updateRow(row.clientKey, { bank: normalizeBankDigits(e.target.value) })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className="min-w-[160px] max-w-[220px] rounded-lg border border-border px-2 py-1.5 text-xs"
                        value={row.bankdesc}
                        onChange={(e) => updateRow(row.clientKey, { bankdesc: e.target.value })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className="w-[110px] rounded-lg border border-border px-2 py-1.5 font-mono text-xs"
                        value={row.bankacc ?? ''}
                        onChange={(e) => updateRow(row.clientKey, { bankacc: e.target.value })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className="w-14 rounded-lg border border-border px-2 py-1.5 font-mono text-xs uppercase"
                        value={row.currency}
                        maxLength={3}
                        onChange={(e) =>
                          updateRow(row.clientKey, { currency: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })
                        }
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className="w-[110px] rounded-lg border border-border px-2 py-1.5 font-mono text-xs"
                        value={row.checkacc ?? ''}
                        onChange={(e) => updateRow(row.clientKey, { checkacc: e.target.value })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        className="w-[120px] rounded-lg border border-border px-2 py-1.5 font-mono text-xs uppercase"
                        value={row.swift ?? ''}
                        maxLength={11}
                        onChange={(e) =>
                          updateRow(row.clientKey, { swift: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })
                        }
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          disabled={savingId === row.clientKey}
                          onClick={() => void handleSave(row)}
                          className="inline-flex h-9 items-center gap-1 rounded-xl border border-primary/20 bg-primary-soft/80 px-2.5 text-xs font-medium text-primary hover:bg-primary-soft disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {row.isNew ? 'Kaydet' : 'Güncelle'}
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === row.clientKey}
                          onClick={() => void handleDelete(row)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-error disabled:opacity-50"
                          aria-label="Sil"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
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
