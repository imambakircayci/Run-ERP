'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, Save, Settings2, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { getPartnerCodeSettings, savePartnerCodeSettings } from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { PARTNER_CONTACT_GROUPS } from '@/features/partners/partnerCodeGroups';
import type { PartnerCodeSettingItem } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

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
        acc[index] = 'Aynı grup kodu birden fazla kez seçilemez.';
        return acc;
      }
      if (!isValidPartnerCode(row.partner_code)) {
        acc[index] = 'Kod 10 karakter olmalı, yalnızca harf/rakam içermeli ve son karakteri rakam olmalıdır.';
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
      setError(getAxiosErrorMessage(err, 'Partner kodu uyarlamaları yüklenemedi.'));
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
      setError('Kaydetmeden önce hatalı partner kodlarını düzeltin.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccessMessage('');
    try {
      const nextRows = await savePartnerCodeSettings(systemKey, rows);
      setRows(nextRows);
      setSuccessMessage('Partner kodu uyarlamaları kaydedildi.');
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Partner kodu uyarlamaları kaydedilemedi.'));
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
    <div className="max-w-5xl space-y-8">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Settings2 className="h-3.5 w-3.5" />
              Uyarlamalar
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Partner kodu</h1>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        <Button variant="secondary" onClick={fetchSettings} disabled={loading || saving}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
        <Button onClick={handleSave} loading={saving} disabled={loading}>
          <Save className="h-4 w-4" />
          Kaydet
        </Button>
      </div>

      {error && <div className="rounded-lg border border-error/20 bg-error/8 px-4 py-3 text-sm text-error">{error}</div>}
      {successMessage && (
        <div className="rounded-lg border border-success/20 bg-success/8 px-4 py-3 text-sm text-success">
          {successMessage}
        </div>
      )}

      <Card className="overflow-hidden rounded-[1.6rem] border-slate-200/90 p-0">
        <div className="border-b border-border px-6 py-4">
          <h2 className="text-lg font-semibold text-text-heading">Grup bazlı partner kodları</h2>
          <p className="mt-1 text-sm text-text-body">
            Her satırda bir grup seçin ve o gruba ait 10 karakterlik başlangıç kodunu kendiniz girin.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-border bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Grup kodu</th>
                <th className="px-4 py-3 font-semibold">Partner kodu</th>
                <th className="w-[110px] px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={addRow}
                    disabled={!canAddRow}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-primary/15 bg-white text-primary transition hover:border-primary/30 hover:bg-primary-soft/80 disabled:cursor-not-allowed disabled:opacity-50"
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
                  <td colSpan={3} className="px-6 py-10 text-center text-text-muted">
                    Yükleniyor...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-6 py-12 text-center text-text-muted">
                    Henüz kayıt yok. Sağ üstteki + ile satır ekleyerek grup ve partner kodunu tanımlayın.
                  </td>
                </tr>
              ) : (
                rows.map((row, index) => (
                  <tr key={`${row.group_code}-${index}`} className="border-b border-border/80 align-top hover:bg-slate-50/40">
                    <td className="px-6 py-4">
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
                        className="w-full rounded-xl border border-border bg-white px-4 py-2.5 text-sm font-medium text-text-heading shadow-sm outline-none"
                      >
                        {PARTNER_CONTACT_GROUPS.map((groupCode) => (
                          <option key={groupCode} value={groupCode}>
                            {groupCode}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-4">
                      <div className="max-w-[220px] space-y-1.5">
                        <input
                          type="text"
                          value={row.partner_code}
                          maxLength={10}
                          onChange={(event) => {
                            const value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
                            setRows((prev) =>
                              prev.map((item, currentIndex) =>
                                currentIndex === index ? { ...item, partner_code: value } : item,
                              ),
                            );
                          }}
                          className={rowErrors[index]
                            ? 'w-full rounded-xl border border-error bg-white px-4 py-2.5 font-mono text-sm text-text-heading shadow-sm outline-none'
                            : 'w-full rounded-xl border border-border bg-white px-4 py-2.5 font-mono text-sm text-text-heading shadow-sm outline-none'}
                        />
                        {rowErrors[index] && (
                          <p className="text-xs text-error">{rowErrors[index]}</p>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => removeRow(index)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-error"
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
      </Card>
    </div>
  );
}
