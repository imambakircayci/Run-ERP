'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Link2, Loader2, Lock, RefreshCw, Warehouse } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import {
  MATERIAL_VIEW,
  STOCK_SETTINGS_MANAGE,
  STOCK_VIEW,
  WAREHOUSE_MANAGE,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getTenantStockSettings, patchTenantStockSettings } from '@/features/stock/services/stockApi';
import {
  listBranches,
  type AccountingBranch,
} from '@/features/finance/services/accountingSetupApi';
import { createWarehouse, listWarehouses, updateWarehouse } from '@/features/stock/services/warehouseApi';
import type { WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

export default function DepolarPage() {
  const { hasAllPermissions, hasAnyPermission } = usePermissions();
  const canView = hasAnyPermission([MATERIAL_VIEW, STOCK_VIEW]);
  const canManage = hasAllPermissions([WAREHOUSE_MANAGE]);
  const canStockView = hasAnyPermission([MATERIAL_VIEW, STOCK_VIEW]);
  const canSettings = hasAllPermissions([STOCK_SETTINGS_MANAGE]);

  const [rows, setRows] = useState<WarehouseResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [multiWh, setMultiWh] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [toggleBusy, setToggleBusy] = useState(false);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createConfirmOpen, setCreateConfirmOpen] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<WarehouseResponse | null>(null);
  const [deactivateBusy, setDeactivateBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [createBranchId, setCreateBranchId] = useState('');
  const [listBranchFilter, setListBranchFilter] = useState('');

  const centralWarehouse = useMemo(() => rows.find((w) => w.is_default) ?? null, [rows]);

  const branchLabel = useCallback(
    (id: string) => branches.find((b) => b.id === id)?.code ?? id.slice(0, 8),
    [branches],
  );

  const filteredRows = useMemo(() => {
    if (!listBranchFilter) return rows;
    return rows.filter((w) => w.branch_id === listBranchFilter);
  }, [rows, listBranchFilter]);

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      const list = await listWarehouses(false);
      const sorted = [...list].sort((a, b) => {
        if (a.is_default === b.is_default) return a.code.localeCompare(b.code, 'tr');
        return a.is_default ? -1 : 1;
      });
      setRows(sorted);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [canView]);

  const loadSettings = useCallback(async () => {
    if (!canStockView) return;
    setSettingsLoading(true);
    try {
      const s = await getTenantStockSettings();
      setMultiWh(s.stock_multi_warehouse_enabled);
    } catch {
      setMultiWh(false);
    } finally {
      setSettingsLoading(false);
    }
  }, [canStockView]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void (async () => {
      try {
        const b = await listBranches();
        setBranches(b.filter((x) => x.is_active));
      } catch {
        setBranches([]);
      } finally {
        setBranchesLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (branchesLoading || branches.length === 0) return;
    const def = branches.find((x) => x.is_default) ?? branches[0];
    setCreateBranchId((prev) => prev || def.id);
  }, [branchesLoading, branches]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const onToggleMulti = async () => {
    if (!canSettings) return;
    setToggleBusy(true);
    setFormError('');
    setSuccess('');
    try {
      const s = await patchTenantStockSettings(!multiWh);
      setMultiWh(s.stock_multi_warehouse_enabled);
      setSuccess(
        s.stock_multi_warehouse_enabled
          ? 'Çoklu depo açıldı. Depolar arası transfer ve depo seçimli stok ekranları kullanılabilir.'
          : 'Çoklu depo kapatıldı. Tüm stok merkez depoda toplanır.',
      );
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setToggleBusy(false);
    }
  };

  const onCreateRequest = (e: FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setFormError('');
    setSuccess('');
    const c = code.trim();
    const n = name.trim();
    if (!c || !n) {
      setFormError('Kod ve ad zorunludur.');
      return;
    }
    if (!createBranchId.trim()) {
      setFormError('Şube seçimi zorunludur.');
      return;
    }
    setCreateConfirmOpen(true);
  };

  const runCreate = async () => {
    if (!canManage) return;
    setCreateConfirmOpen(false);
    setFormError('');
    setSuccess('');
    const c = code.trim();
    const n = name.trim();
    if (!c || !n) return;
    if (!createBranchId.trim()) return;
    setCreateBusy(true);
    try {
      await createWarehouse({
        code: c,
        name: n,
        branch_id: createBranchId.trim(),
        address: address.trim() || null,
      });
      setSuccess('Depo oluşturuldu.');
      setCode('');
      setName('');
      setAddress('');
      await load();
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setCreateBusy(false);
    }
  };

  const runDeactivate = async () => {
    const w = deactivateTarget;
    if (!w || !canManage || w.is_default) {
      setDeactivateTarget(null);
      return;
    }
    setDeactivateBusy(true);
    setFormError('');
    setSuccess('');
    try {
      await updateWarehouse(w.id, { is_active: false });
      setSuccess('Depo pasifleştirildi.');
      setDeactivateTarget(null);
      await load();
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setDeactivateBusy(false);
    }
  };

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfa için &quot;Malzeme görüntüle&quot; veya &quot;Stok görüntüle&quot; yetkilerinden biri ve lisans
        kapsamında ilgili anahtarın tanımlı olması gerekir.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/dashboard/materials"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
            aria-label="Geri"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Warehouse className="h-6 w-6" aria-hidden />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-text-heading">Depolar</h1>
              <p className="mt-1 max-w-xl text-sm text-text-body">
                <strong>Merkez depo</strong> sistem kaydıdır; malzeme stokları ve tek-depo modunda tüm hareketler bu
                depoya yazılır. Ek depolar tanımlayıp çoklu depo ile transfer, mal kabul ve depo bazlı takip
                yapabilirsiniz.
              </p>
            </div>
          </div>
        </div>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
          Yenile
        </Button>
      </div>

      {(formError || success) && (
        <div
          className={
            formError
              ? 'rounded-xl border border-error/20 bg-error/8 px-4 py-3 text-sm text-error'
              : 'rounded-xl border border-primary/20 bg-primary/8 px-4 py-3 text-sm text-primary'
          }
          role="alert"
        >
          {formError || success}
        </div>
      )}

      {canStockView && (
        <Card className="rounded-2xl border-slate-200/90 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-text-heading">Çoklu depo</h2>
              <p className="mt-1 text-xs text-text-muted">
                Kapalıyken kullanıcı arayüzünde depo seçimi gösterilmez; tüm hareketler merkez depoya yazılır.
              </p>
            </div>
            {canSettings ? (
              <Button
                type="button"
                variant={multiWh ? 'secondary' : 'primary'}
                onClick={() => void onToggleMulti()}
                disabled={toggleBusy || settingsLoading}
                className="min-w-[10rem]"
              >
                {toggleBusy || settingsLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : multiWh ? (
                  'Çoklu depoyu kapat'
                ) : (
                  'Çoklu depoyu aç'
                )}
              </Button>
            ) : (
              <span className="text-xs font-medium text-text-muted">
                Durum: {multiWh ? 'Açık' : 'Kapalı'} (değiştirmek için stok tenant ayarı yetkisi gerekir)
              </span>
            )}
          </div>
        </Card>
      )}

      {canStockView && (
        <Card className="rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/[0.06] to-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-text-heading">Merkez depo stokları</h2>
              <p className="text-xs text-text-muted max-w-lg">
                Tüm malzeme bakiyelerini ve merkez dahil depo kırılımını{' '}
                <Link
                  href="/dashboard/stock/bakiyeler"
                  className="inline-flex items-center gap-1 font-semibold text-primary underline underline-offset-2"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden />
                  Stok bakiyeleri
                </Link>{' '}
                sayfasında izleyebilirsiniz.
              </p>
            </div>
          </div>
        </Card>
      )}

      {centralWarehouse && (
        <Card className="rounded-2xl border border-slate-200/90 bg-slate-50/80 p-5">
          <div className="flex flex-wrap items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-200/80 text-slate-700">
              <Lock className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-text-heading">Merkez depo (salt okunur)</h2>
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  Sistem
                </span>
              </div>
              <p className="text-xs text-text-muted">
                Bu kayıt düzenlenemez veya silinemez. Stok hareketleri ve yeni bakiyeler bu depo üzerinden yürür;
                çoklu depo açıkken ek depolar tanımlanabilir, transfer ve mal kabul ile hareket alınır.
              </p>
              <dl className="grid gap-2 sm:grid-cols-3 text-sm">
                <div>
                  <dt className="text-xs font-medium text-text-muted">Şube</dt>
                  <dd className="font-semibold text-text-heading">{branchLabel(centralWarehouse.branch_id)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-text-muted">Kod</dt>
                  <dd className="font-mono font-semibold text-text-heading">{centralWarehouse.code}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium text-text-muted">Ad</dt>
                  <dd className="font-semibold text-text-heading">{centralWarehouse.name}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-text-muted">Durum</dt>
                  <dd>
                    <span
                      className={cn(
                        'inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold',
                        centralWarehouse.is_active
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-700',
                      )}
                    >
                      {centralWarehouse.is_active ? 'Aktif' : 'Pasif'}
                    </span>
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </Card>
      )}

      {canManage && (
        <Card className="rounded-2xl border-slate-200/90 p-6">
          <h2 className="text-lg font-semibold text-text-heading mb-1">Ek depo tanımı</h2>
          <p className="mb-4 text-xs text-text-muted">
            Merkez depo dışında şube / ek depo eklemek için kullanın. Kod <span className="font-mono">MAIN</span> ayrılmıştır.
          </p>
          <form onSubmit={onCreateRequest} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5 sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-800">Şube</label>
              <select
                className={selectClass}
                value={createBranchId}
                onChange={(e) => setCreateBranchId(e.target.value)}
                required
                disabled={branchesLoading || branches.length === 0}
              >
                {branches.length === 0 ? (
                  <option value="">{branchesLoading ? 'Yükleniyor…' : 'Şube tanımı yok'}</option>
                ) : (
                  branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                      {b.is_default ? ' (Merkez)' : ''}
                    </option>
                  ))
                )}
              </select>
            </div>
            <Input label="Kod" value={code} onChange={(e) => setCode(e.target.value)} maxLength={32} required />
            <Input label="Ad" value={name} onChange={(e) => setName(e.target.value)} required />
            <div className="sm:col-span-2">
              <Input label="Adres (opsiyonel)" value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={createBusy}>
                {createBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Kaydet'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="border-b border-slate-100 bg-slate-50/90 px-5 py-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-text-heading">Tüm depolar</h2>
            <p className="mt-0.5 text-xs text-text-muted">Merkez satırı kilitlidir; yalnızca diğer depolar pasifleştirilebilir.</p>
          </div>
          <div className="min-w-[200px] space-y-1">
            <label className="text-xs font-medium text-text-muted">Şubeye göre filtre</label>
            <select
              className={selectClass}
              value={listBranchFilter}
              onChange={(e) => setListBranchFilter(e.target.value)}
            >
              <option value="">Tüm şubeler</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <th className="px-5 py-3">Kod</th>
                <th className="px-5 py-3">Ad</th>
                <th className="px-5 py-3">Şube</th>
                <th className="px-5 py-3">Durum</th>
                <th className="px-5 py-3">Varsayılan</th>
                <th className="px-5 py-3 text-right">İşlemler</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-text-muted">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin" />
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-text-muted">
                    {rows.length === 0 ? 'Kayıt yok.' : 'Bu şube için depo yok.'}
                  </td>
                </tr>
              ) : (
                filteredRows.map((w) => (
                  <tr
                    key={w.id}
                    className={cn(
                      'hover:bg-slate-50/80',
                      w.is_default && 'bg-slate-50/90',
                    )}
                  >
                    <td className="px-5 py-3 font-mono text-xs">
                      <span className="inline-flex items-center gap-2">
                        {w.code}
                        {w.is_default && (
                          <Lock className="h-3.5 w-3.5 text-slate-500" aria-label="Salt okunur" />
                        )}
                      </span>
                    </td>
                    <td className="px-5 py-3">{w.name}</td>
                    <td className="px-5 py-3 text-xs">{branchLabel(w.branch_id)}</td>
                    <td className="px-5 py-3">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold',
                          w.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600',
                        )}
                      >
                        {w.is_active ? 'Aktif' : 'Pasif'}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      {w.is_default ? (
                        <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                          Merkez
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-5 py-3 text-right space-x-2">
                      {canManage && w.is_active && !w.is_default && (
                        <Button type="button" size="sm" variant="secondary" onClick={() => setDeactivateTarget(w)}>
                          Pasifleştir
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <ConfirmDialog
        open={createConfirmOpen}
        title="Depo oluşturma onayı"
        description="Yeni depo kaydı oluşturulacak. Onaylıyor musunuz?"
        confirmLabel="Evet, oluştur"
        onClose={() => setCreateConfirmOpen(false)}
        onConfirm={() => void runCreate()}
        loading={createBusy}
      />

      <ConfirmDialog
        open={!!deactivateTarget}
        title="Depoyu pasifleştir"
        description={
          deactivateTarget
            ? `"${deactivateTarget.name}" (${deactivateTarget.code}) pasif yapılacak. Merkez depo değiştirilemez; bu işlem geri alınamayabilir. Devam edilsin mi?`
            : ''
        }
        tone="danger"
        confirmLabel="Pasifleştir"
        onClose={() => !deactivateBusy && setDeactivateTarget(null)}
        onConfirm={() => void runDeactivate()}
        loading={deactivateBusy}
      />
    </div>
  );
}
