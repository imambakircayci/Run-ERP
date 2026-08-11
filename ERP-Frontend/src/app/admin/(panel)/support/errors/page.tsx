'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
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
import {
  getSupportErrors,
  getSupportTenants,
  type SupportErrorItem,
  type SupportTenantOverview,
} from '@/features/support/services/supportApi';
import { getAxiosErrorMessage } from '@/utils/apiError';

const PER_PAGE = 50;

function fmtDateTime(value: string): string {
  try {
    return new Date(value).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'medium' });
  } catch {
    return '—';
  }
}

function ErrorListInner() {
  const token = useAdminStore((s) => s.token);
  const searchParams = useSearchParams();

  const [tenants, setTenants] = useState<SupportTenantOverview[]>([]);
  const [tenantId, setTenantId] = useState('');
  const [source, setSource] = useState('');
  const [search, setSearch] = useState('');
  const [requestId, setRequestId] = useState(searchParams.get('request_id') ?? '');
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<SupportErrorItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    getSupportTenants(token).then(setTenants).catch(() => undefined);
  }, [token]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const result = await getSupportErrors(token, {
        tenant_id: tenantId || undefined,
        source: source || undefined,
        search: search.trim() || undefined,
        request_id: requestId.trim() || undefined,
        page,
        per_page: PER_PAGE,
      });
      setRows(result.items);
      setTotal(result.total);
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Hata kayıtları yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [token, tenantId, source, search, requestId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const lastPage = Math.max(1, Math.ceil(total / PER_PAGE));

  return (
    <div className="flex flex-col gap-4">
      <AdminHero
        eyebrow="Destek"
        title="Hata kayıtları"
        description="Sunucu ve tarayıcı hataları; her kayıt stack trace ve istek bağlamıyla birlikte saklanır."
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
          <select className={ADMIN_INPUT_CLASS} value={tenantId} onChange={(e) => { setTenantId(e.target.value); setPage(1); }}>
            <option value="">Tümü</option>
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: C.ink2 }}>Kaynak</span>
          <select className={ADMIN_INPUT_CLASS} value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }}>
            <option value="">Tümü</option>
            <option value="backend">Sunucu</option>
            <option value="frontend">Ön yüz</option>
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: C.ink2 }}>Destek kodu</span>
          <input className={ADMIN_INPUT_CLASS} value={requestId} onChange={(e) => { setRequestId(e.target.value); setPage(1); }} />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: C.ink2 }}>Ara (mesaj / yol)</span>
          <input className={ADMIN_INPUT_CLASS} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </label>
      </div>

      {error ? (
        <div className="rounded-[12px] px-3.5 py-2.5 text-[12.5px]" style={{ background: C.dangerSoft, color: '#b91c1c' }}>
          {error}
        </div>
      ) : null}

      <section className="overflow-hidden rounded-[14px]" style={ADMIN_SURFACE}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th style={adminTh}>Zaman</th>
                <th style={adminTh}>Süreç</th>
                <th style={adminTh}>Ekran</th>
                <th style={adminTh}>Tür</th>
                <th style={adminTh}>Mesaj</th>
                <th style={adminTh}>Kullanıcı</th>
                <th style={adminTh}>Destek kodu</th>
                <th style={adminTh} />
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td style={adminTd} colSpan={8}>
                    <span className="flex items-center gap-2" style={{ color: C.ink3 }}>
                      <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
                    </span>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td style={adminTd} colSpan={8}>
                    <span style={{ color: C.ink4 }}>Kayıt bulunamadı.</span>
                  </td>
                </tr>
              ) : (
                rows.map((item) => (
                  <tr key={item.id}>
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
                      {/* Çözülmüş ad her zaman kesin değil (bilinmeyen alt ekran üst
                          bölümün adını alır); ham yol da gösterilir. */}
                      {item.screen_path ? (
                        <div className="font-mono text-[10.5px]" style={{ color: C.ink4 }}>
                          {item.screen_path}
                        </div>
                      ) : null}
                    </td>
                    <td style={adminTd}>
                      <div className="font-semibold" style={{ color: C.ink }}>{item.exc_type ?? '—'}</div>
                      <div className="text-[11px]" style={{ color: C.ink4 }}>
                        {item.source === 'frontend' ? 'ön yüz' : 'sunucu'}
                      </div>
                    </td>
                    <td style={adminTd}>
                      <span className="block max-w-[280px] truncate" title={item.message}>
                        {item.message}
                      </span>
                      <span className="font-mono text-[10.5px]" style={{ color: C.ink4 }}>
                        {item.path ?? ''}
                      </span>
                    </td>
                    <td style={adminTd}>{item.user_email ?? '—'}</td>
                    <td style={adminTd}>
                      <span className="font-mono text-[11.5px]">{item.request_id ?? '—'}</span>
                    </td>
                    <td style={adminTd}>
                      <Link
                        href={`/admin/support/errors/${item.id}`}
                        className="text-[12px] font-semibold"
                        style={{ color: C.primary }}
                      >
                        İncele →
                      </Link>
                    </td>
                  </tr>
                ))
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

export default function SupportErrorsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">Yükleniyor…</div>}>
      <ErrorListInner />
    </Suspense>
  );
}
