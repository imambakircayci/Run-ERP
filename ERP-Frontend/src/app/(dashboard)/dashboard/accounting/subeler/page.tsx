'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { ArrowLeft, Building2, RefreshCw, Settings2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';

import {
  createBranch,
  listBranches,
  updateBranch,
  type AccountingBranch,
} from '@/features/finance/services/accountingSetupApi';

export default function BranchManagementPage() {
  const can = true;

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
        Bu sayfa şu anda kullanılamıyor.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="page-banner rounded-[var(--radius-xl)] px-5 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/65">Organizasyon</p>
            <h1 className="font-display text-[1.6rem] font-semibold leading-tight tracking-tight text-white sm:text-[1.75rem]">
              Şube yönetimi
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-white/78">
              Organizasyon şubelerinizi tanımlayın; cari ve stok kayıtları seçilen şube kapsamına göre çalışır. Kasa ve
              banka tanımları için muhasebe tanımları sayfasını kullanın.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                href="/dashboard/accounting"
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/95 backdrop-blur transition hover:bg-white/16"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                Muhasebe
              </Link>
              <Link
                href="/dashboard/accounting/tanimlar"
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/95 backdrop-blur transition hover:bg-white/16"
              >
                <Settings2 className="h-3.5 w-3.5" aria-hidden />
                Tanımlar (kasa, banka)
              </Link>
            </div>
          </div>
          <div
            aria-hidden
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/22 bg-white/12 text-white/95 shadow-inner backdrop-blur"
          >
            <Building2 className="h-5 w-5" />
          </div>
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="surface-panel metric-card rounded-[var(--radius-xl)] p-4 pl-5 sm:p-5 sm:pl-6">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">Toplam şube</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-text-heading">
            {loading ? '…' : stats.total}
          </p>
          <p className="mt-1 text-xs text-text-muted">Kayıtlı toplam</p>
        </div>
        <div className="surface-panel rounded-[var(--radius-xl)] p-4 sm:p-5 relative overflow-hidden">
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 w-1"
            style={{ background: 'linear-gradient(180deg,#34d399,#16a34a)' }}
          />
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted pl-1.5">Aktif şube</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-text-heading pl-1.5">
            {loading ? '…' : stats.active}
          </p>
          <p className="mt-1 text-xs text-text-muted pl-1.5">İşleme açık</p>
        </div>
        <div className="surface-panel rounded-[var(--radius-xl)] p-4 sm:p-5 relative overflow-hidden">
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 w-1"
            style={{ background: 'linear-gradient(180deg,#fbbf24,#d97706)' }}
          />
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted pl-1.5">Merkez (varsayılan)</p>
          <p className="mt-2 text-sm font-semibold leading-snug text-text-heading pl-1.5">
            {loading ? '…' : stats.defaultLabel}
          </p>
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

      <Card className="surface-panel rounded-[var(--radius-xl)] border-0 p-6 shadow-none">
        <h2 className="text-sm font-semibold text-text-heading">Yeni şube</h2>
        <p className="mt-1 text-xs text-text-body">
          İlk kurulumda <strong>Merkez</strong> (MAIN) şubesi otomatik oluşur. Ek şubeleri buradan tanımlayın; varsayılan
          şubeyi satırdaki &quot;Merkez yap&quot; ile değiştirebilirsiniz.
        </p>
        <form onSubmit={handleCreate} className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label className="text-xs font-medium text-text-muted">Kod</label>
            <Input className="mt-1 font-mono" value={newCode} onChange={(e) => setNewCode(e.target.value)} required maxLength={32} />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-medium text-text-muted">Ad</label>
            <Input className="mt-1" value={newName} onChange={(e) => setNewName(e.target.value)} required />
          </div>
          <div className="sm:col-span-3">
            <label className="text-xs font-medium text-text-muted">Açıklama (opsiyonel)</label>
            <Input className="mt-1" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
          </div>
          <div>
            <Button type="submit">Şube oluştur</Button>
          </div>
        </form>
      </Card>

      <Card className="surface-panel overflow-hidden rounded-[var(--radius-xl)] border-0 p-0 shadow-none">
        <div className="border-b border-border-soft bg-white/60 px-5 py-3.5 backdrop-blur">
          <h2 className="text-sm font-semibold text-text-heading">Şube listesi</h2>
          <p className="mt-0.5 text-xs text-text-muted">Kod benzersizdir; pasif şubeler işlemde kullanılmaz.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-border-soft bg-white/40 text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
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
                  <tr key={b.id} className="row-hover border-b border-border-soft transition-colors">
                    <td className="px-4 py-2.5 font-mono text-xs tabular-nums">
                      {b.code}
                      {b.is_default ? (
                        <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-semibold text-primary ring-1 ring-primary/15">
                          Merkez
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5">
                      {editingId === b.id ? (
                        <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="text-sm" />
                      ) : (
                        <span className="font-medium text-text-heading">{b.name}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-text-body">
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
                    <td className="px-4 py-2.5">
                      <span
                        className={
                          b.is_active
                            ? 'inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200/60'
                            : 'inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200'
                        }
                      >
                        <span
                          className={b.is_active ? 'h-1.5 w-1.5 rounded-full bg-emerald-500' : 'h-1.5 w-1.5 rounded-full bg-slate-400'}
                          aria-hidden
                        />
                        {b.is_active ? 'Aktif' : 'Pasif'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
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
