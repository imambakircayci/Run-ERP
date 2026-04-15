'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { LEDGER_MANAGE, LEDGER_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { createGlacc, listGlacc, type FiGlacc } from '@/features/finance/services/fiLedgerApi';

export default function FinanceGlaccPage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([LEDGER_VIEW]);
  const canManage = hasAllPermissions([LEDGER_MANAGE]);
  const [rows, setRows] = useState<FiGlacc[]>([]);
  const [loading, setLoading] = useState(true);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      setRows(await listGlacc());
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await createGlacc({ code: code.trim(), name: name.trim() });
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
        <h1 className="text-lg font-semibold text-text-heading">glacc — ana hesap</h1>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {canManage && (
        <Card className="rounded-2xl border-border p-6">
          <h2 className="text-sm font-semibold text-text-heading">Yeni hesap</h2>
          <form onSubmit={handleCreate} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="text-xs text-text-muted">Kod</label>
              <input
                className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
            </div>
            <div className="flex-[2]">
              <label className="text-xs text-text-muted">Ad</label>
              <input
                className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <Button type="submit">Kaydet</Button>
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
                <th className="px-4 py-3 font-semibold">B/A</th>
                <th className="px-4 py-3 font-semibold">Post</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-text-muted">
                    Kayıt yok.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b border-border/80">
                    <td className="px-4 py-2 font-mono text-xs">{r.code}</td>
                    <td className="px-4 py-2">{r.name}</td>
                    <td className="px-4 py-2">{r.normal_balance}</td>
                    <td className="px-4 py-2">{r.is_postable ? 'Evet' : 'Hayır'}</td>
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
