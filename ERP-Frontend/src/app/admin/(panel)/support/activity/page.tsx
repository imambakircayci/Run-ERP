'use client';

import { Fragment, Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight, Loader2, RefreshCw } from 'lucide-react';

import ActivityDetailPanel from '@/features/support/components/ActivityDetailPanel';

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
import {
  getSupportActivity,
  getSupportTenants,
  type SupportActivityItem,
  type SupportTenantOverview,
} from '@/features/support/services/supportApi';
import { getAxiosErrorMessage } from '@/utils/apiError';

const PER_PAGE = 50;

function fmtDateTime(value: string | null): string {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'medium' });
  } catch {
    return '—';
  }
}

function statusTone(status: number): { bg: string; fg: string } {
  if (status >= 500) return { bg: C.dangerSoft, fg: '#b91c1c' };
  if (status >= 400) return { bg: C.warningSoft, fg: '#a16207' };
  return { bg: C.successSoft, fg: '#15803d' };
}

function ActivityPageInner() {
  const token = useAdminStore((s) => s.token);
  const searchParams = useSearchParams();

  const [tenants, setTenants] = useState<SupportTenantOverview[]>([]);
  const [tenantId, setTenantId] = useState('');
  const [requestId, setRequestId] = useState(searchParams.get('request_id') ?? '');
  const [search, setSearch] = useState('');
  const [onlyFailed, setOnlyFailed] = useState(false);
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<SupportActivityItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<number | null>(null);

  useEffect(() => {
    if (!token) return;
    getSupportTenants(token).then(setTenants).catch(() => undefined);
  }, [token]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const result = await getSupportActivity(token, {
        tenant_id: tenantId || undefined,
        request_id: requestId.trim() || undefined,
        search: search.trim() || undefined,
        only_failed: onlyFailed,
        page,
        per_page: PER_PAGE,
      });
      setRows(result.items);
      setTotal(result.total);
      // Destek kodu ile tek bir isteğe gelindiyse doğrudan detayı aç —
      // destek personeli bir tık daha uğraşmasın.
      if (requestId.trim() && result.items.length === 1) {
        setExpanded(result.items[0].id);
      }
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Aktivite kayıtları yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [token, tenantId, requestId, search, onlyFailed, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const lastPage = Math.max(1, Math.ceil(total / PER_PAGE));

  return (
    <div className="flex flex-col gap-4">
      <AdminHero
        eyebrow="Destek"
        title="Aktivite kayıtları"
        description="Tenant kullanıcılarının tüm yazma işlemleri ve hataya düşen istekleri. Destek kodu ile tek bir isteğe inebilirsiniz."
        trailing={
          <AdminHeroButton onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </AdminHeroButton>
        }
      />

      <div className="grid grid-cols-1 gap-3 rounded-[14px] p-3.5 sm:grid-cols-4" style={ADMIN_SURFACE}>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: C.ink2 }}>Şirket</span>
          <select
            className={ADMIN_INPUT_CLASS}
            value={tenantId}
            onChange={(e) => { setTenantId(e.target.value); setPage(1); }}
          >
            <option value="">Tümü</option>
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: C.ink2 }}>Destek kodu</span>
          <input
            className={ADMIN_INPUT_CLASS}
            value={requestId}
            onChange={(e) => { setRequestId(e.target.value); setPage(1); }}
            placeholder="request id"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: C.ink2 }}>Ara (yol / mesaj)</span>
          <input
            className={ADMIN_INPUT_CLASS}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="örn. sales/invoices"
          />
        </label>

        <label className="flex items-end gap-2 pb-2">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={onlyFailed}
            onChange={(e) => { setOnlyFailed(e.target.checked); setPage(1); }}
          />
          <span className="text-[12.5px]" style={{ color: C.ink2 }}>Yalnız hatalı istekler</span>
        </label>
      </div>

      {error ? (
        <div className="rounded-[12px] px-3.5 py-2.5 text-[12.5px]" style={{ background: C.dangerSoft, color: '#b91c1c' }}>
          {error}
        </div>
      ) : null}

      <section className="overflow-hidden rounded-[14px]" style={ADMIN_SURFACE}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th style={adminTh}>Zaman</th>
                <th style={adminTh}>Süreç</th>
                <th style={adminTh}>Ekran</th>
                <th style={adminTh}>Kullanıcı</th>
                <th style={adminTh}>İşlem</th>
                <th style={adminTh}>Durum</th>
                <th style={adminTh}>Süre</th>
                <th style={adminTh}>Destek kodu</th>
                <th style={adminTh} />
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td style={adminTd} colSpan={9}>
                    <span className="flex items-center gap-2" style={{ color: C.ink3 }}>
                      <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
                    </span>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td style={adminTd} colSpan={9}>
                    <span style={{ color: C.ink4 }}>Kayıt bulunamadı.</span>
                  </td>
                </tr>
              ) : (
                rows.map((item) => {
                  const tone = statusTone(item.status_code);
                  const isOpen = expanded === item.id;
                  return (
                    <Fragment key={item.id}>
                      <tr>
                        <td style={adminTd}>{fmtDateTime(item.occurred_at)}</td>
                        <td style={adminTd}>
                          {item.process_name ? (
                            <span
                              className="rounded-md px-2 py-0.5 text-[11.5px] font-semibold"
                              style={{ background: C.primarySoft, color: C.primaryStrong }}
                            >
                              {item.process_name}
                            </span>
                          ) : (
                            <span style={{ color: C.ink4 }}>—</span>
                          )}
                        </td>
                        <td style={adminTd}>
                          <div style={{ color: C.ink }}>{item.screen_name ?? '—'}</div>
                          {/* Çözülmüş ad tahmin olabilir (bilinmeyen alt ekran üst bölümün
                              adını alır); ham yol da gösterilir. */}
                          {item.screen_path ? (
                            <div className="font-mono text-[10.5px]" style={{ color: C.ink4 }}>
                              {item.screen_path}
                            </div>
                          ) : null}
                        </td>
                        <td style={adminTd}>
                          <div>{item.actor_email ?? '—'}</div>
                          {item.actor_type === 'support' ? (
                            <div className="text-[11px] font-semibold" style={{ color: C.warning }}>
                              destek: {item.impersonator_email}
                            </div>
                          ) : null}
                        </td>
                        <td style={adminTd}>
                          <span className="font-mono text-[11.5px]">{item.method} {item.path}</span>
                          {item.error_message ? (
                            <div className="max-w-[320px] truncate text-[11.5px]" style={{ color: C.error }}>
                              {item.error_message}
                            </div>
                          ) : null}
                        </td>
                        <td style={adminTd}>
                          <span
                            className="rounded-md px-2 py-0.5 font-mono text-[11.5px] font-semibold"
                            style={{ background: tone.bg, color: tone.fg }}
                          >
                            {item.status_code}
                          </span>
                        </td>
                        <td style={adminTd}>
                          <span className="font-mono text-[11.5px]">
                            {item.duration_ms != null ? `${item.duration_ms} ms` : '—'}
                          </span>
                        </td>
                        <td style={adminTd}>
                          <span className="font-mono text-[11.5px]">{item.request_id ?? '—'}</span>
                        </td>
                        <td style={adminTd}>
                          <button
                            type="button"
                            className="text-[12px] font-semibold"
                            style={{ color: C.primary }}
                            onClick={() => setExpanded(isOpen ? null : item.id)}
                          >
                            {isOpen ? 'Gizle' : 'Detay'}
                          </button>
                        </td>
                      </tr>
                      {isOpen ? (
                        <tr>
                          <td style={{ ...adminTd, background: 'rgba(248,251,255,.5)' }} colSpan={9}>
                            <ActivityDetailPanel
                              activityId={item.id}
                              onClose={() => setExpanded(null)}
                            />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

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

export default function SupportActivityPage() {
  // useSearchParams istemci tarafında askıya alınabilir → Suspense sınırı zorunlu.
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">Yükleniyor…</div>}>
      <ActivityPageInner />
    </Suspense>
  );
}
