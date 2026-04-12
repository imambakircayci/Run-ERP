'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Building2, RefreshCw, Settings2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { ACCOUNTING_SETUP_MANAGE } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import {
  createBranch,
  listBranches,
  updateBranch,
  type AccountingBranch,
} from '@/features/finance/services/accountingSetupApi';

export default function BranchManagementPage() {
  const { hasAllPermissions } = usePermissions();
  const can = hasAllPermissions([ACCOUNTING_SETUP_MANAGE]);

  const [rows, setRows] = useState<AccountingBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editSort, setEditSort] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const list = await listBranches();
      setRows(list);
    } catch {
      setErr('Şubeler yüklenemedi.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const total = rows.length;
    const active = rows.filter((b) => b.is_active).length;
    const def = rows.find((b) => b.is_default);
    return { total, active, defaultLabel: def ? `${def.code} — ${def.name}` : '—' };
  }, [rows]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await createBranch({
        code: newCode.trim().toUpperCase(),
        name: newName.trim(),
        description: newDesc.trim() || null,
        is_active: true,
        is_default: false,
        sort_order: rows.length,
      });
      setNewCode('');
      setNewName('');
      setNewDesc('');
      await load();
    } catch (ex: unknown) {
      setErr(ex instanceof Error ? ex.message : 'Oluşturulamadı.');
    }
  }

  function startEdit(b: AccountingBranch) {
    setEditingId(b.id);
    setEditName(b.name);
    setEditDesc(b.description ?? '');
    setEditSort(b.sort_order);
  }

  async function saveEdit(id: string) {
    setErr('');
    try {
      await updateBranch(id, {
        name: editName.trim(),
        description: editDesc.trim() || null,
        sort_order: editSort,
      });
      setEditingId(null);
      await load();
    } catch (ex: unknown) {
      setErr(ex instanceof Error ? ex.message : 'Güncellenemedi.');
    }
  }

  async function toggleActive(b: AccountingBranch) {
    setErr('');
    try {
      await updateBranch(b.id, { is_active: !b.is_active });
      await load();
    } catch (ex: unknown) {
      setErr(ex instanceof Error ? ex.message : 'Durum değiştirilemedi.');
    }
  }

  async function setDefault(b: AccountingBranch) {
    setErr('');
    try {
      await updateBranch(b.id, { is_default: true });
      await load();
    } catch (ex: unknown) {
      setErr(ex instanceof Error ? ex.message : 'Varsayılan atanamadı.');
    }
  }

  if (!can) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfa için muhasebe tanımları yönetim yetkisi gerekir.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="page-banner rounded-[1.4rem] p-4 text-white sm:p-5">
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-white/75">Şube yönetimi</p>
            <p className="max-w-2xl text-sm leading-relaxed text-white/88">
              Organizasyon şubelerinizi tanımlayın; cari ve stok kayıtları seçilen şube kapsamına göre çalışır. Kasa ve
              banka tanımları için muhasebe tanımları sayfasını kullanın.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                href="/dashboard/accounting"
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/95 transition hover:bg-white/15"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                Muhasebe
              </Link>
              <Link
                href="/dashboard/accounting/tanimlar"
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/95 transition hover:bg-white/15"
              >
                <Settings2 className="h-3.5 w-3.5" aria-hidden />
                Tanımlar (kasa, banka)
              </Link>
            </div>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
            <Building2 className="h-5 w-5" aria-hidden />
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50/90 via-white to-slate-50 p-6 sm:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:justify-between">
          <div className="space-y-2 lg:max-w-md">
            <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Özet</h2>
            <p className="text-sm leading-relaxed text-slate-600">
              Aktif şube sayısı ve varsayılan (merkez) şube bilgisi. Liste aşağıda düzenlenebilir.
            </p>
          </div>
          <div className="grid flex-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-sky-200/60 bg-white px-4 py-3 shadow-sm">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Toplam</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-sky-900">{loading ? '…' : stats.total}</p>
            </div>
            <div className="rounded-2xl border border-emerald-200/60 bg-white px-4 py-3 shadow-sm">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Aktif</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-800">{loading ? '…' : stats.active}</p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm sm:col-span-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Merkez (varsayılan)</p>
              <p className="mt-1 text-sm font-semibold leading-snug text-slate-800">
                {loading ? '…' : stats.defaultLabel}
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {err ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{err}</p>
      ) : null}

      <Card className="rounded-2xl border-slate-200/90 p-6 shadow-sm">
        <h2 className="text-sm font-semibold text-text-heading">Yeni şube</h2>
        <p className="mt-1 text-xs text-text-body">
          İlk kurulumda <strong>Merkez</strong> (MAIN) şubesi otomatik oluşur. Ek şubeleri buradan tanımlayın; varsayılan
          şubeyi satırdaki &quot;Merkez yap&quot; ile değiştirebilirsiniz.
        </p>
        <form onSubmit={handleCreate} className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label className="text-xs text-text-muted">Kod</label>
            <Input className="mt-1" value={newCode} onChange={(e) => setNewCode(e.target.value)} required maxLength={32} />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs text-text-muted">Ad</label>
            <Input className="mt-1" value={newName} onChange={(e) => setNewName(e.target.value)} required />
          </div>
          <div className="sm:col-span-3">
            <label className="text-xs text-text-muted">Açıklama (opsiyonel)</label>
            <Input className="mt-1" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
          </div>
          <div>
            <Button type="submit">Şube oluştur</Button>
          </div>
        </form>
      </Card>

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0 shadow-sm">
        <div className="border-b border-border/80 bg-slate-50/90 px-4 py-3">
          <h2 className="text-sm font-semibold text-text-heading">Şube listesi</h2>
          <p className="mt-0.5 text-xs text-text-muted">Kod benzersizdir; pasif şubeler işlemde kullanılmaz.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-border bg-white text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Kod</th>
                <th className="px-4 py-3 font-semibold">Ad</th>
                <th className="px-4 py-3 font-semibold">Sıra</th>
                <th className="px-4 py-3 font-semibold">Durum</th>
                <th className="px-4 py-3 font-semibold">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-text-muted">
                    Şube yok.
                  </td>
                </tr>
              ) : (
                rows.map((b) => (
                  <tr key={b.id} className="border-b border-border/80 transition-colors hover:bg-slate-50/60">
                    <td className="px-4 py-2 font-mono text-xs">
                      {b.code}
                      {b.is_default ? (
                        <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-semibold text-primary">
                          Merkez
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2">
                      {editingId === b.id ? (
                        <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="text-sm" />
                      ) : (
                        b.name
                      )}
                    </td>
                    <td className="px-4 py-2">
                      {editingId === b.id ? (
                        <Input
                          type="number"
                          value={editSort}
                          onChange={(e) => setEditSort(Number(e.target.value))}
                          className="w-24 text-sm"
                        />
                      ) : (
                        b.sort_order
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <span
                        className={
                          b.is_active
                            ? 'rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800'
                            : 'rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600'
                        }
                      >
                        {b.is_active ? 'Aktif' : 'Pasif'}
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap gap-2">
                        {editingId === b.id ? (
                          <>
                            <Button type="button" size="sm" onClick={() => void saveEdit(b.id)}>
                              Kaydet
                            </Button>
                            <Button type="button" size="sm" variant="secondary" onClick={() => setEditingId(null)}>
                              Vazgeç
                            </Button>
                            <div className="w-full sm:w-auto sm:min-w-[200px]">
                              <label className="text-[10px] text-text-muted">Açıklama</label>
                              <Input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="text-xs" />
                            </div>
                          </>
                        ) : (
                          <>
                            <Button type="button" size="sm" variant="secondary" onClick={() => startEdit(b)}>
                              Düzenle
                            </Button>
                            {!b.is_default ? (
                              <Button type="button" size="sm" variant="secondary" onClick={() => void setDefault(b)}>
                                Merkez yap
                              </Button>
                            ) : null}
                            <Button type="button" size="sm" variant="secondary" onClick={() => void toggleActive(b)}>
                              {b.is_active ? 'Pasifleştir' : 'Aktifleştir'}
                            </Button>
                          </>
                        )}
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
