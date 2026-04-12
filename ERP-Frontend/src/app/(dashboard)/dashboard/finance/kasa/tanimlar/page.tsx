'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAuthStore } from '@/features/auth/store/authStore';
import { LEDGER_MANAGE, LEDGER_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { createKasa, listGlacc, listKasa, type FiGlacc, type FiKasa } from '@/features/finance/services/fiLedgerApi';

export default function FinanceKasaPage() {
  const tenantId = useAuthStore((s) => s.tenantId);
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([LEDGER_VIEW]);
  const canManage = hasAllPermissions([LEDGER_MANAGE]);
  const [rows, setRows] = useState<FiKasa[]>([]);
  const [glacc, setGlacc] = useState<FiGlacc[]>([]);
  const [loading, setLoading] = useState(true);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [waers, setWaers] = useState('TRY');
  const [glaccId, setGlaccId] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      const [a, g] = await Promise.all([listKasa(), listGlacc()]);
      setRows(a);
      setGlacc(g);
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
      await createKasa({
        code: code.trim(),
        name: name.trim(),
        waers: waers.trim().toUpperCase(),
        glacc_id: glaccId,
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
        <h1 className="text-lg font-semibold text-text-heading">kasa — kasa tanımı</h1>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {canManage && (
        <Card className="rounded-2xl border-border p-6">
          <h2 className="text-sm font-semibold text-text-heading">Yeni kasa</h2>
          <p className="mt-1 text-xs text-text-muted">
            Şirket kodu (tenant): <span className="font-mono">{tenantId || '—'}</span> — kayıtta{' '}
            <code className="rounded bg-slate-100 px-1">cmp_tenant_id</code> olarak saklanır.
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
