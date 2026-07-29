'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Activity,
  Building2,
  Bug,
  Loader2,
  LogIn,
  RefreshCw,
  Search,
} from 'lucide-react';

import { useAdminStore } from '@/features/admin/store/adminStore';
import {
  ADMIN_INPUT_CLASS,
  ADMIN_SURFACE,
  AdminHero,
  AdminHeroButton,
  AdminKpiCard,
  C,
  adminTd,
  adminTh,
} from '@/features/admin/adminUi';
import SupportConnectModal from '@/features/support/components/SupportConnectModal';
import {
  getSupportActivity,
  getSupportErrorGroups,
  getSupportTenants,
  type SupportActivityItem,
  type SupportErrorGroup,
  type SupportTenantOverview,
} from '@/features/support/services/supportApi';
import { getAxiosErrorMessage } from '@/utils/apiError';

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

export default function SupportConsolePage() {
  const token = useAdminStore((s) => s.token);

  const [tenants, setTenants] = useState<SupportTenantOverview[]>([]);
  const [tenantId, setTenantId] = useState('');
  const [errorGroups, setErrorGroups] = useState<SupportErrorGroup[]>([]);
  const [failedActivity, setFailedActivity] = useState<SupportActivityItem[]>([]);
  const [requestId, setRequestId] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [connectOpen, setConnectOpen] = useState(false);

  const selectedTenant = useMemo(
    () => tenants.find((t) => t.id === tenantId) ?? null,
    [tenants, tenantId],
  );

  const loadTenants = useCallback(async () => {
    if (!token) return;
    try {
      setTenants(await getSupportTenants(token, 24));
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Şirket listesi yüklenemedi.'));
    }
  }, [token]);

  const loadDetail = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const [groups, activity] = await Promise.all([
        getSupportErrorGroups(token, { tenant_id: tenantId || undefined, window_hours: 168 }),
        getSupportActivity(token, {
          tenant_id: tenantId || undefined,
          only_failed: true,
          per_page: 25,
        }),
      ]);
      setErrorGroups(groups);
      setFailedActivity(activity.items);
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Destek verileri yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [token, tenantId]);

  useEffect(() => {
    void loadTenants();
  }, [loadTenants]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const totals = useMemo(() => {
    const scope = tenantId ? tenants.filter((t) => t.id === tenantId) : tenants;
    return scope.reduce(
      (acc, t) => ({
        activity: acc.activity + t.activity_count,
        failed: acc.failed + t.failed_count,
        errors: acc.errors + t.error_count,
      }),
      { activity: 0, failed: 0, errors: 0 },
    );
  }, [tenants, tenantId]);

  const searchHref = requestId.trim()
    ? `/admin/support/activity?request_id=${encodeURIComponent(requestId.trim())}`
    : '/admin/support/activity';

  return (
    <div className="flex flex-col gap-4">
      <AdminHero
        eyebrow="Destek"
        title="Destek konsolu"
        description="Müşterinin aldığı hataları ve yaptığı işlemleri görün, gerekirse kullanıcı olarak bağlanıp yerinde müdahale edin."
        trailing={
          <>
            <AdminHeroButton onClick={() => void loadDetail()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Yenile
            </AdminHeroButton>
            <AdminHeroButton
              onClick={() => setConnectOpen(true)}
              disabled={!selectedTenant || !selectedTenant.is_active}
            >
              <LogIn className="h-3.5 w-3.5" />
              Kullanıcı olarak bağlan
            </AdminHeroButton>
          </>
        }
      />

      {/* Destek kodu araması — kullanıcının ekranda gördüğü kod buraya yazılır. */}
      <div className="flex flex-col gap-3 rounded-[14px] p-3.5 sm:flex-row sm:items-end" style={ADMIN_SURFACE}>
        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: C.ink2 }}>
            Şirket
          </span>
          <select
            className={ADMIN_INPUT_CLASS}
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
          >
            <option value="">Tüm şirketler</option>
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>
                {tenant.name}
                {tenant.is_active ? '' : ' (pasif)'}
              </option>
            ))}
          </select>
        </label>

        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: C.ink2 }}>
            Destek kodu (request id)
          </span>
          <input
            className={ADMIN_INPUT_CLASS}
            placeholder="Kullanıcının ekranda gördüğü kod"
            value={requestId}
            onChange={(e) => setRequestId(e.target.value)}
          />
        </label>

        <Link
          href={searchHref}
          className="inline-flex h-10 items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-semibold text-white transition"
          style={{ background: C.primary }}
        >
          <Search className="h-4 w-4" />
          Ara
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <AdminKpiCard
          tone="info"
          icon={<Activity className="h-4 w-4" />}
          label="Son 24s işlem"
          value={totals.activity}
          sub={selectedTenant ? selectedTenant.name : 'Tüm şirketler'}
        />
        <AdminKpiCard
          tone="warning"
          icon={<AlertTriangle className="h-4 w-4" />}
          label="Son 24s başarısız istek"
          value={totals.failed}
          sub="4xx / 5xx dönen istekler"
        />
        <AdminKpiCard
          tone="danger"
          icon={<Bug className="h-4 w-4" />}
          label="Son 24s hata kaydı"
          value={totals.errors}
          sub="Sunucu + ön yüz"
        />
      </div>

      {error ? (
        <div
          className="rounded-[12px] px-3.5 py-2.5 text-[12.5px]"
          style={{ background: C.dangerSoft, color: '#b91c1c' }}
        >
          {error}
        </div>
      ) : null}

      {/* Hata grupları */}
      <section className="overflow-hidden rounded-[14px]" style={ADMIN_SURFACE}>
        <header className="flex items-center justify-between px-4 py-3">
          <div>
            <h2 className="text-[13.5px] font-semibold" style={{ color: C.ink }}>
              Sık tekrarlayan hatalar
            </h2>
            <p className="text-[11.5px]" style={{ color: C.ink4 }}>
              Son 7 gün · aynı parmak izine sahip kayıtlar gruplanır
            </p>
          </div>
          <Link href="/admin/support/errors" className="text-[12px] font-semibold" style={{ color: C.primary }}>
            Tümü →
          </Link>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th style={adminTh}>Hata</th>
                <th style={adminTh}>Kaynak</th>
                <th style={adminTh}>Yol</th>
                <th style={adminTh}>Adet</th>
                <th style={adminTh}>Şirket</th>
                <th style={adminTh}>Son görülme</th>
                <th style={adminTh} />
              </tr>
            </thead>
            <tbody>
              {loading && errorGroups.length === 0 ? (
                <tr>
                  <td style={adminTd} colSpan={7}>
                    <span className="flex items-center gap-2" style={{ color: C.ink3 }}>
                      <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
                    </span>
                  </td>
                </tr>
              ) : errorGroups.length === 0 ? (
                <tr>
                  <td style={adminTd} colSpan={7}>
                    <span style={{ color: C.ink4 }}>Bu dönemde kayıtlı hata yok.</span>
                  </td>
                </tr>
              ) : (
                errorGroups.map((group) => (
                  <tr key={`${group.fingerprint}`}>
                    <td style={adminTd}>
                      <div className="font-semibold" style={{ color: C.ink }}>
                        {group.exc_type ?? 'Hata'}
                      </div>
                      <div className="max-w-[380px] truncate" style={{ color: C.ink3 }}>
                        {group.sample_message}
                      </div>
                    </td>
                    <td style={adminTd}>{group.source === 'frontend' ? 'Ön yüz' : 'Sunucu'}</td>
                    <td style={adminTd}>
                      <span className="font-mono text-[11.5px]">{group.sample_path ?? '—'}</span>
                    </td>
                    <td style={adminTd}>
                      <span className="font-mono font-semibold">{group.occurrences}</span>
                    </td>
                    <td style={adminTd}>{group.tenant_count}</td>
                    <td style={adminTd}>{fmtDateTime(group.last_seen_at)}</td>
                    <td style={adminTd}>
                      <Link
                        href={`/admin/support/errors/${group.last_error_id}`}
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
      </section>

      {/* Başarısız istekler */}
      <section className="overflow-hidden rounded-[14px]" style={ADMIN_SURFACE}>
        <header className="flex items-center justify-between px-4 py-3">
          <div>
            <h2 className="text-[13.5px] font-semibold" style={{ color: C.ink }}>
              Son başarısız istekler
            </h2>
            <p className="text-[11.5px]" style={{ color: C.ink4 }}>
              Kullanıcının ekranda hata gördüğü anlar
            </p>
          </div>
          <Link href="/admin/support/activity" className="text-[12px] font-semibold" style={{ color: C.primary }}>
            Tüm aktivite →
          </Link>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th style={adminTh}>Zaman</th>
                <th style={adminTh}>Kullanıcı</th>
                <th style={adminTh}>İşlem</th>
                <th style={adminTh}>Durum</th>
                <th style={adminTh}>Mesaj</th>
                <th style={adminTh}>Destek kodu</th>
              </tr>
            </thead>
            <tbody>
              {failedActivity.length === 0 ? (
                <tr>
                  <td style={adminTd} colSpan={6}>
                    <span style={{ color: C.ink4 }}>
                      {loading ? 'Yükleniyor…' : 'Başarısız istek yok.'}
                    </span>
                  </td>
                </tr>
              ) : (
                failedActivity.map((item) => {
                  const tone = statusTone(item.status_code);
                  return (
                    <tr key={item.id}>
                      <td style={adminTd}>{fmtDateTime(item.occurred_at)}</td>
                      <td style={adminTd}>
                        <div>{item.actor_email ?? '—'}</div>
                        {item.actor_type === 'support' ? (
                          <div className="text-[11px]" style={{ color: C.warning }}>
                            destek: {item.impersonator_email}
                          </div>
                        ) : null}
                      </td>
                      <td style={adminTd}>
                        <span className="font-mono text-[11.5px]">
                          {item.method} {item.path}
                        </span>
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
                        <span className="block max-w-[280px] truncate" title={item.error_message ?? ''}>
                          {item.error_message ?? '—'}
                        </span>
                        {item.error_detail?.kind === 'validation' ? (
                          <span
                            className="mt-0.5 inline-block rounded px-1.5 py-0.5 text-[10.5px] font-semibold"
                            style={{ background: C.warningSoft, color: '#a16207' }}
                          >
                            {item.error_detail.errors?.length ?? 0} alan doğrulamaya takıldı
                          </span>
                        ) : null}
                      </td>
                      <td style={adminTd}>
                        {item.request_id ? (
                          <Link
                            href={`/admin/support/activity?request_id=${item.request_id}`}
                            className="font-mono text-[11.5px] font-semibold"
                            style={{ color: C.primary }}
                            title="Bu isteğin detayına git"
                          >
                            {item.request_id}
                          </Link>
                        ) : (
                          <span className="font-mono text-[11.5px]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {connectOpen && selectedTenant ? (
        <SupportConnectModal
          tenantId={selectedTenant.id}
          tenantName={selectedTenant.name}
          onClose={() => setConnectOpen(false)}
        />
      ) : null}

      {!selectedTenant ? (
        <p className="flex items-center gap-2 text-[12px]" style={{ color: C.ink4 }}>
          <Building2 className="h-3.5 w-3.5" />
          Kullanıcı olarak bağlanmak için önce bir şirket seçin.
        </p>
      ) : null}
    </div>
  );
}
