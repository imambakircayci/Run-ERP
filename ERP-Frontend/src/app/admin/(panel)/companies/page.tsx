'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, CheckCircle2, Loader2, Power, RefreshCw, Search, Users, XCircle } from 'lucide-react';
import { getTenants, updateTenantStatus } from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type { TenantAdminListItem } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import {
  AdminAvatar,
  AdminHero,
  AdminHeroButton,
  AdminKpiCard,
  AdminStatusPill,
  ADMIN_SURFACE,
  C,
  adminTd,
  adminTh,
} from '@/features/admin/adminUi';

export default function AdminCompaniesPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [rows, setRows] = useState<TenantAdminListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setError('');
    try {
      setRows(await getTenants(systemKey));
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Liste yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleActive(t: TenantAdminListItem) {
    if (!systemKey) return;
    setActionId(t.id);
    setError('');
    try {
      await updateTenantStatus(systemKey, t.id, { is_active: !t.is_active });
      await load();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Güncellenemedi.'));
    } finally {
      setActionId(null);
    }
  }

  const stats = useMemo(() => {
    const active = rows.filter((r) => r.is_active).length;
    const users = rows.reduce((s, r) => s + (r.total_user_count ?? 0), 0);
    return { total: rows.length, active, passive: rows.length - active, users };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    if (!q) return rows;
    return rows.filter((r) =>
      [r.name, r.slug, r.registration_contact_email, r.primary_user?.full_name, r.primary_user?.email]
        .filter(Boolean)
        .some((v) => String(v).toLocaleLowerCase('tr').includes(q)),
    );
  }, [rows, query]);

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <AdminHero
        eyebrow="Sistem Yönetimi · Şirketler"
        title="Tenant şirket listesi"
        description="Run ERP üzerinde kayıtlı tüm müşteri şirketlerini, birincil kullanıcılarını ve erişim durumlarını buradan yönetin."
        trailing={
          <AdminHeroButton onClick={() => void load()} disabled={loading}>
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            )}
            Yenile
          </AdminHeroButton>
        }
      />

      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <AdminKpiCard
          tone="info"
          icon={<Building2 className="h-[18px] w-[18px]" />}
          label="Toplam şirket"
          value={loading ? '…' : String(stats.total)}
          sub="Kayıtlı tenant firma"
        />
        <AdminKpiCard
          tone="success"
          icon={<CheckCircle2 className="h-[18px] w-[18px]" />}
          label="Aktif şirket"
          value={loading ? '…' : String(stats.active)}
          sub="Erişimi açık"
        />
        <AdminKpiCard
          tone="danger"
          icon={<XCircle className="h-[18px] w-[18px]" />}
          label="Pasif şirket"
          value={loading ? '…' : String(stats.passive)}
          sub="Erişimi kapalı"
        />
        <AdminKpiCard
          tone="warning"
          icon={<Users className="h-[18px] w-[18px]" />}
          label="Toplam kullanıcı"
          value={loading ? '…' : String(stats.users)}
          sub="Tüm şirketlerde"
        />
      </section>

      <div className="flex flex-wrap items-center gap-2.5 rounded-[14px] px-3 py-2.5" style={ADMIN_SURFACE}>
        <div className="relative w-full sm:max-w-[22rem]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
            style={{ color: C.ink4 }}
            strokeWidth={2}
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Şirket, slug veya kullanıcı ara…"
            aria-label="Şirket araması"
            className="h-9 w-full rounded-[10px] border bg-white pl-9 pr-3 text-[13px] outline-none"
            style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
          />
        </div>
        <span className="text-[12px]" style={{ color: C.ink3 }}>
          {filtered.length} / {rows.length} şirket
        </span>
      </div>

      {error ? (
        <div
          className="rounded-[12px] px-4 py-3 text-[13px]"
          style={{ background: C.dangerSoft, color: '#b91c1c', border: `1px solid ${C.borderSoft}` }}
        >
          {error}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-[16px]" style={ADMIN_SURFACE}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ ...adminTh, minWidth: 220 }}>Şirket</th>
                <th style={{ ...adminTh, minWidth: 200 }}>Birincil kullanıcı</th>
                <th style={adminTh}>Paket</th>
                <th style={{ ...adminTh, textAlign: 'right' }}>Kullanıcılar</th>
                <th style={{ ...adminTh, textAlign: 'center' }}>Durum</th>
                <th style={{ ...adminTh, textAlign: 'right' }}>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6}>
                    <div className="flex items-center justify-center gap-2 py-16 text-[13px]" style={{ color: C.ink3 }}>
                      <Loader2 className="h-5 w-5 animate-spin" style={{ color: C.primary }} />
                      Şirketler yükleniyor…
                    </div>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className="py-16 text-center text-[13px]" style={{ color: C.ink4 }}>
                      {rows.length === 0 ? 'Henüz kayıtlı şirket yok.' : 'Aramaya uyan şirket bulunamadı.'}
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((t, i) => {
                  const busy = actionId === t.id;
                  return (
                    <tr key={t.id} style={{ background: i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff' }}>
                      <td style={adminTd}>
                        <div className="flex items-center gap-3">
                          <AdminAvatar name={t.name} />
                          <div className="min-w-0">
                            <div className="font-semibold leading-tight" style={{ color: C.ink }}>
                              {t.name}
                            </div>
                            <div className="font-mono text-[11px]" style={{ color: C.ink3 }}>
                              {t.slug}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={adminTd}>
                        {t.primary_user ? (
                          <div className="min-w-0">
                            <div className="text-[12.5px]" style={{ color: C.ink2 }}>
                              {t.primary_user.full_name}
                            </div>
                            <div className="truncate text-[11px]" style={{ color: C.ink3 }}>
                              {t.primary_user.email}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[12px]" style={{ color: C.ink4 }}>
                            {t.registration_contact_email ?? '—'}
                          </span>
                        )}
                      </td>
                      <td style={adminTd}>
                        <span className="text-[12.5px]" style={{ color: C.ink2 }}>
                          {t.registration_package_name ?? '—'}
                        </span>
                      </td>
                      <td style={{ ...adminTd, textAlign: 'right' }}>
                        <span className="font-mono text-[13px] font-semibold" style={{ color: C.ink }}>
                          {t.total_user_count ?? 0}
                        </span>
                        <span className="ml-1.5 font-mono text-[11px]" style={{ color: C.ink3 }}>
                          ({t.active_user_count ?? 0} aktif)
                        </span>
                      </td>
                      <td style={{ ...adminTd, textAlign: 'center' }}>
                        <AdminStatusPill tone={t.is_active ? 'success' : 'danger'}>
                          {t.is_active ? 'Aktif' : 'Pasif'}
                        </AdminStatusPill>
                      </td>
                      <td style={{ ...adminTd, textAlign: 'right' }}>
                        <button
                          type="button"
                          onClick={() => void toggleActive(t)}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1.5 text-[12px] font-semibold transition disabled:opacity-50"
                          style={{
                            borderColor: t.is_active ? C.borderSoft : C.primary,
                            background: t.is_active ? '#fff' : C.primarySoft,
                            color: t.is_active ? C.ink2 : C.primaryStrong,
                          }}
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                          ) : (
                            <Power className="h-3.5 w-3.5" aria-hidden />
                          )}
                          {t.is_active ? 'Pasifleştir' : 'Aktifleştir'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
