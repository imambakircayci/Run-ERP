'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAuthStore } from '@/features/auth/store/authStore';
import { LEDGER_MANAGE, LEDGER_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import {
  listBranches,
  type AccountingBranch,
} from '@/features/finance/services/accountingSetupApi';
import { createBnkacc, listBnkacc, listGlacc, type FiBnkacc, type FiGlacc } from '@/features/finance/services/fiLedgerApi';

export default function FinanceBnkaccPage() {
  const tenantId = useAuthStore((s) => s.tenantId);
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([LEDGER_VIEW]);
  const canManage = hasAllPermissions([LEDGER_MANAGE]);
  const [rows, setRows] = useState<FiBnkacc[]>([]);
  const [glacc, setGlacc] = useState<FiGlacc[]>([]);
  const [loading, setLoading] = useState(true);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [waers, setWaers] = useState('TRY');
  const [glaccId, setGlaccId] = useState('');
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [branchId, setBranchId] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      const [a, g, br] = await Promise.all([listBnkacc(), listGlacc(), listBranches().catch(() => [])]);
      setRows(a);
      setGlacc(g);
      const active = br.filter((b) => b.is_active);
      setBranches(active);
      const def = active.find((b) => b.is_default) ?? active[0];
      setBranchId((prev) => prev || def?.id || '');
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (glacc.length > 0 && !glaccId) {
      setGlaccId(glacc[0].id);
    }
  }, [glacc, glaccId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      const bid = branchId.trim();
      if (!bid) {
        setErr('Şube seçimi zorunludur.');
        return;
      }
      await createBnkacc({
        code: code.trim(),
        name: name.trim(),
        waers: waers.trim().toUpperCase(),
        glacc_id: glaccId,
        branch_id: bid,
      });
      setCode('');
      setName('');
      await load();
    } catch (ex: unknown) {
      setErr(ex instanceof Error ? ex.message : 'Kayıt başarısız.');
    }
  }

  if (!canView) {
    return <p className="text-sm text-text-muted">Yetkiniz yok.</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold text-text-heading">bnkacc — banka</h1>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {canManage && (
        <Card className="rounded-2xl border-border p-6">
          <h2 className="text-sm font-semibold text-text-heading">Yeni banka hesabı</h2>
          <p className="mt-1 text-xs text-text-muted">
            Şirket kodu (tenant): <span className="font-mono">{tenantId || '—'}</span> —{' '}
            <code className="rounded bg-slate-100 px-1">cmp_tenant_id</code>
          </p>
          <form onSubmit={handleCreate} className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs text-text-muted">Kod</label>
              <input
                className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="text-xs text-text-muted">Ad</label>
              <input
                className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="text-xs text-text-muted">Para (waers)</label>
              <input
                className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm"
                value={waers}
                onChange={(e) => setWaers(e.target.value)}
                maxLength={3}
              />
            </div>
            <div>
              <label className="text-xs text-text-muted">glacc</label>
              <select
                className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm"
                value={glaccId}
                onChange={(e) => setGlaccId(e.target.value)}
                required
              >
                {glacc.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.code} — {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs text-text-muted">Şube</label>
              <select
                className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                required
              >
                {branches.length === 0 ? (
                  <option value="">Şube yükleniyor…</option>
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
            <div className="sm:col-span-2">
              <Button type="submit">Kaydet</Button>
            </div>
          </form>
          {err ? <p className="mt-2 text-sm text-error">{err}</p> : null}
        </Card>
      )}

      <Card className="overflow-hidden rounded-2xl border-border p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-border bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Kod</th>
                <th className="px-4 py-3 font-semibold">Ad</th>
                <th className="px-4 py-3 font-semibold">Döviz</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-text-muted">
                    Kayıt yok.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b border-border/80">
                    <td className="px-4 py-2 font-mono text-xs">{r.code}</td>
                    <td className="px-4 py-2">{r.name}</td>
                    <td className="px-4 py-2">{r.waers}</td>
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
