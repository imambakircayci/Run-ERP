'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, RefreshCw } from 'lucide-react';

import { useAdminStore } from '@/features/admin/store/adminStore';
import {
  ADMIN_INPUT_CLASS,
  ADMIN_SURFACE,
  AdminHero,
  AdminHeroButton,
  C,
  adminTd,
  adminTh,
} from '@/features/admin/adminUi';
import { getAdminAudit, type AdminAuditItem } from '@/features/support/services/supportApi';
import { getAxiosErrorMessage } from '@/utils/apiError';

const PER_PAGE = 50;

function fmtDateTime(value: string): string {
  try {
    return new Date(value).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'medium' });
  } catch {
    return '—';
  }
}

export default function AdminAuditPage() {
  const token = useAdminStore((s) => s.token);

  const [rows, setRows] = useState<AdminAuditItem[]>([]);
  const [total, setTotal] = useState(0);
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const result = await getAdminAudit(token, {
        action: action.trim() || undefined,
        page,
        per_page: PER_PAGE,
      });
      setRows(result.items);
      setTotal(result.total);
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Denetim izi yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [token, action, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const lastPage = Math.max(1, Math.ceil(total / PER_PAGE));

  return (
    <div className="flex flex-col gap-4">
      <AdminHero
        eyebrow="Sistem yönetimi"
        title="Denetim izi"
        description="Platform adminlerinin yaptığı her değişiklik: kim, ne zaman, hangi şirkette, hangi işlem. Kayıtlar yalnız eklenir, silinmez."
        trailing={
          <AdminHeroButton onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </AdminHeroButton>
        }
      />

      <div className="rounded-[14px] p-3.5" style={ADMIN_SURFACE}>
        <label className="flex max-w-sm flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: C.ink2 }}>İşlem ara</span>
          <input
            className={ADMIN_INPUT_CLASS}
            placeholder="örn. support.session veya admin.manage"
            value={action}
            onChange={(e) => { setAction(e.target.value); setPage(1); }}
          />
        </label>
      </div>

      {error ? (
        <div className="rounded-[12px] px-3.5 py-2.5 text-[12.5px]" style={{ background: C.dangerSoft, color: '#b91c1c' }}>
          {error}
        </div>
      ) : null}

      <section className="overflow-hidden rounded-[14px]" style={ADMIN_SURFACE}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th style={adminTh}>Zaman</th>
                <th style={adminTh}>Admin</th>
                <th style={adminTh}>İşlem</th>
                <th style={adminTh}>Hedef</th>
                <th style={adminTh}>IP</th>
                <th style={adminTh} />
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td style={adminTd} colSpan={6}>
                    <span className="flex items-center gap-2" style={{ color: C.ink3 }}>
                      <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
                    </span>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td style={adminTd} colSpan={6}>
                    <span style={{ color: C.ink4 }}>Kayıt bulunamadı.</span>
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id}>
                    <td style={adminTd}>{fmtDateTime(row.occurred_at)}</td>
                    <td style={adminTd}>{row.actor_email ?? 'break-glass / CLI'}</td>
                    <td style={adminTd}>
                      <span className="font-mono text-[11.5px] font-semibold">{row.action}</span>
                    </td>
                    <td style={adminTd}>
                      {row.target_type ? (
                        <span className="font-mono text-[11.5px]">
                          {row.target_type}:{row.target_id ?? '—'}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td style={adminTd}>{row.actor_ip ?? '—'}</td>
                    <td style={adminTd}>
                      {row.detail ? (
                        <button
                          type="button"
                          className="text-[12px] font-semibold"
                          style={{ color: C.primary }}
                          onClick={() => setExpanded(expanded === row.id ? null : row.id)}
                        >
                          {expanded === row.id ? 'Gizle' : 'Detay'}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {expanded !== null ? (
          <div className="border-t border-slate-100 px-4 py-3">
            <pre className="max-h-64 overflow-auto rounded-[10px] bg-slate-950 p-3 text-[11.5px] text-slate-100">
              {JSON.stringify(rows.find((r) => r.id === expanded)?.detail ?? {}, null, 2)}
            </pre>
          </div>
        ) : null}

        <div className="flex items-center justify-between px-4 py-3 text-[12px]" style={{ color: C.ink3 }}>
          <span>{total} kayıt · sayfa {page}/{lastPage}</span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-[8px] border border-slate-200 px-2.5 py-1.5 font-semibold disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Önceki
            </button>
            <button
              type="button"
              disabled={page >= lastPage}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 rounded-[8px] border border-slate-200 px-2.5 py-1.5 font-semibold disabled:opacity-40"
            >
              Sonraki <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
