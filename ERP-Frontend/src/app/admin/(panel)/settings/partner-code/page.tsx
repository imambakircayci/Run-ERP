'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import { getPartnerCodeSettings, savePartnerCodeSettings } from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { PARTNER_CONTACT_GROUPS, getPartnerGroupLabel } from '@/features/partners/partnerCodeGroups';
import type { PartnerCodeSettingItem } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

function isValidPartnerCode(value: string): boolean {
  return /^[A-Z0-9]{10}$/.test(value) && /\d$/.test(value);
}

function createEmptyRow(groupCode: string): PartnerCodeSettingItem {
  return {
    group_code: groupCode,
    partner_code: '',
  };
}

function firstUnusedGroup(existing: PartnerCodeSettingItem[]): string {
  return (
    PARTNER_CONTACT_GROUPS.find((code) => !existing.some((row) => row.group_code === code)) ??
    PARTNER_CONTACT_GROUPS[0]
  );
}

export default function AdminPartnerCodeSettingsPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [rows, setRows] = useState<PartnerCodeSettingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const canAddRow = rows.length < PARTNER_CONTACT_GROUPS.length;

  const rowErrors = useMemo(() => {
    return rows.reduce<Record<number, string>>((acc, row, index) => {
      const duplicates = rows.filter((item) => item.group_code === row.group_code).length;
      if (duplicates > 1) {
        acc[index] = 'Aynı grup yalnızca bir satırda seçilebilir.';
        return acc;
      }
      if (!isValidPartnerCode(row.partner_code)) {
        acc[index] = 'Kod 10 karakter olmalı; yalnızca harf ve rakam, son karakter rakam olmalıdır.';
      }
      return acc;
    }, {});
  }, [rows]);

  const fetchSettings = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setError('');
    setSuccessMessage('');
    try {
      const data = await getPartnerCodeSettings(systemKey);
      setRows(data.length > 0 ? data : []);
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Ayarlar yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    void fetchSettings();
  }, [fetchSettings]);

  async function handleSave() {
    if (!systemKey) return;
    if (Object.keys(rowErrors).length > 0) {
      setError('Kaydetmeden önce işaretli satırları düzeltin.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccessMessage('');
    try {
      const nextRows = await savePartnerCodeSettings(systemKey, rows);
      setRows(nextRows);
      setSuccessMessage('Kayıtlar güncellendi.');
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kayıt sırasında bir hata oluştu.'));
    } finally {
      setSaving(false);
    }
  }

  function addRow() {
    setRows((prev) => [...prev, createEmptyRow(firstUnusedGroup(prev))]);
  }

  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, currentIndex) => currentIndex !== index));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-text-heading sm:text-xl">Partner kodları</h2>
          <p className="mt-1 max-w-2xl text-sm text-text-body">
            Her cari hesap grubu için on karakterlik önek tanımlayın. Kodlar, cari ve entegrasyon ekranlarında gruba göre
            kullanılır.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" onClick={fetchSettings} disabled={loading || saving}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </Button>
          <Button onClick={handleSave} loading={saving} disabled={loading}>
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
          <h3 className="text-base font-semibold text-text-heading">Grup ve önek listesi</h3>
          <p className="mt-1 text-sm text-text-body">
            Satır ekleyerek grup seçin; partner kodunu büyük harf ve rakamla, kurum politikanıza uygun girin.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/90 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3.5 sm:px-6">Cari grup</th>
                <th className="px-4 py-3.5">Partner önek kodu</th>
                <th className="w-[110px] px-4 py-3.5 text-right">
                  <button
                    type="button"
                    onClick={addRow}
                    disabled={!canAddRow}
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
                  <td colSpan={3} className="px-6 py-14 text-center text-text-muted">
                    <span className="inline-flex items-center gap-2">
                      <RefreshCw className="h-4 w-4 animate-spin opacity-60" aria-hidden />
                      Yükleniyor…
                    </span>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-6 py-14 text-center text-sm text-text-muted">
                    Henüz tanım yok. Sağ üstteki <strong className="text-text-heading">+</strong> ile satır ekleyerek
                    başlayın.
                  </td>
                </tr>
              ) : (
                rows.map((row, index) => (
                  <tr
                    key={`${row.group_code}-${index}`}
                    className="border-b border-slate-100/90 align-top transition-colors last:border-b-0 hover:bg-slate-50/50"
                  >
                    <td className="px-5 py-4 sm:px-6">
                      <select
                        value={row.group_code}
                        onChange={(event) => {
                          const nextGroupCode = event.target.value;
                          setRows((prev) =>
                            prev.map((item, currentIndex) =>
                              currentIndex === index ? { ...item, group_code: nextGroupCode } : item,
                            ),
                          );
                        }}
                        className="w-full max-w-xs rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-text-heading shadow-sm outline-none ring-slate-200/80 transition focus:border-primary/35 focus:ring-2 focus:ring-primary/15"
                      >
                        {PARTNER_CONTACT_GROUPS.map((groupCode) => (
                          <option key={groupCode} value={groupCode}>
                            {getPartnerGroupLabel(groupCode)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-4">
                      <div className="max-w-[260px] space-y-1.5">
                        <input
                          type="text"
                          value={row.partner_code}
                          maxLength={10}
                          placeholder="Örn. ABCD123456"
                          onChange={(event) => {
                            const value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
                            setRows((prev) =>
                              prev.map((item, currentIndex) =>
                                currentIndex === index ? { ...item, partner_code: value } : item,
                              ),
                            );
                          }}
                          className={cn(
                            'w-full rounded-xl border bg-white px-3.5 py-2.5 font-mono text-sm text-text-heading shadow-sm outline-none transition focus:ring-2',
                            rowErrors[index]
                              ? 'border-rose-300 focus:border-rose-400 focus:ring-rose-200'
                              : 'border-slate-200 focus:border-primary/35 focus:ring-primary/15',
                          )}
                          aria-invalid={Boolean(rowErrors[index])}
                        />
                        {rowErrors[index] && <p className="text-xs font-medium text-rose-600">{rowErrors[index]}</p>}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => removeRow(index)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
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

      <p className="text-xs leading-relaxed text-text-muted">
        Tanımlar kaydedildikten sonra cari hesap ve ilgili entegrasyon ekranlarında geçerli olur.
      </p>
    </div>
  );
}
