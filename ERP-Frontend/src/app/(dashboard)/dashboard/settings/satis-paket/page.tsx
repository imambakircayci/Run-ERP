'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { SALES_SETTINGS_MANAGE } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getSalesSettings, patchSalesSettings, type SalesSettingsResponse } from '@/features/sales/services/salesApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

export default function SalesPackageSettingsPage() {
  const { hasAllPermissions } = usePermissions();
  const can = hasAllPermissions([SALES_SETTINGS_MANAGE]);

  const [row, setRow] = useState<SalesSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    if (!can) return;
    setLoading(true);
    try {
      const s = await getSalesSettings();
      setRow(s);
    } catch {
      setRow(null);
      setError('Ayarlar yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [can]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!row || !can) return;
    setSaving(true);
    setError('');
    setMsg('');
    try {
      const next = await patchSalesSettings({
        show_package_components_on_order_screen: row.show_package_components_on_order_screen,
        show_package_components_on_order_output: row.show_package_components_on_order_output,
        show_package_components_on_invoice: row.show_package_components_on_invoice,
        allow_package_component_price_edit: row.allow_package_component_price_edit,
        allow_cumulative_package_price_edit: row.allow_cumulative_package_price_edit,
      });
      setRow(next);
      setMsg('Kaydedildi. Yeni siparişler anlık görünüm bayraklarını kopyalar.');
    } catch (err) {
      setError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSaving(false);
    }
  };

  if (!can) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfa için satış paket görünüm ayarları yetkisi gerekir.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard/settings"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="text-2xl font-bold text-text-heading">Satış paket görünümü</h1>
      </div>

      <Card className="rounded-2xl border-slate-200/90 p-6">
        <p className="text-sm text-text-body">
          Varsayılanlar yeni satış siparişi oluşturulurken belge üzerine kopyalanır; mevcut siparişler değişmez.
        </p>
        {error ? (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>
        ) : null}
        {msg ? (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            {msg}
          </div>
        ) : null}
        {loading || !row ? (
          <p className="mt-4 text-sm text-text-body">Yükleniyor…</p>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={onSave}>
            {(
              [
                ['show_package_components_on_order_screen', 'Sipariş ekranında paket bileşenleri'],
                ['show_package_components_on_order_output', 'Sipariş çıktısında paket bileşenleri'],
                ['show_package_components_on_invoice', 'Faturada paket bileşenleri'],
                ['allow_package_component_price_edit', 'Bileşen birim fiyat düzenlenebilsin'],
                ['allow_cumulative_package_price_edit', 'Paket toplam / kümüle fiyat düzenlenebilsin'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                  checked={row[key]}
                  onChange={(e) => setRow({ ...row, [key]: e.target.checked })}
                />
                <span className="text-sm text-text-heading">{label}</span>
              </label>
            ))}
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Kaydet'}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
