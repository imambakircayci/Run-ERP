'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, PowerOff, RefreshCw } from 'lucide-react';

import { withStepUp } from '@/features/admin/services/stepUp';
import { useAdminStore } from '@/features/admin/store/adminStore';
import {
  ADMIN_SURFACE,
  AdminHero,
  AdminHeroButton,
  C,
  adminTd,
  adminTh,
} from '@/features/admin/adminUi';
import {
  endSupportSession,
  getSupportSessions,
  type SupportSessionItem,
} from '@/features/support/services/supportApi';
import { getAxiosErrorMessage } from '@/utils/apiError';

function fmtDateTime(value: string | null): string {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return '—';
  }
}

export default function SupportSessionsPage() {
  const token = useAdminStore((s) => s.token);

  const [rows, setRows] = useState<SupportSessionItem[]>([]);
  const [activeOnly, setActiveOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [endingId, setEndingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      setRows(await getSupportSessions(token, { active_only: activeOnly, limit: 100 }));
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Destek oturumları yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [token, activeOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleEnd(sessionId: string) {
    if (!token) return;
    setEndingId(sessionId);
    setError('');
    try {
      await withStepUp(() => endSupportSession(token, sessionId), 'Destek oturumunu sonlandırma');
      await load();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Oturum sonlandırılamadı.'));
    } finally {
      setEndingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <AdminHero
        eyebrow="Destek"
        title="Destek oturumları"
        description="Kim, hangi şirkette, hangi kullanıcı adına, hangi gerekçeyle bağlandı ve kaç değişiklik yaptı."
        trailing={
          <AdminHeroButton onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </AdminHeroButton>
        }
      />

      <label className="flex w-fit items-center gap-2 text-[12.5px]" style={{ color: C.ink2 }}>
        <input
          type="checkbox"
          className="h-4 w-4"
          checked={activeOnly}
          onChange={(e) => setActiveOnly(e.target.checked)}
        />
        Yalnız açık oturumlar
      </label>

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
                <th style={adminTh}>Durum</th>
                <th style={adminTh}>Admin</th>
                <th style={adminTh}>Kullanıcı</th>
                <th style={adminTh}>Sebep</th>
                <th style={adminTh}>Başlangıç</th>
                <th style={adminTh}>Bitiş</th>
                <th style={adminTh}>Değişiklik</th>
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
                    <span style={{ color: C.ink4 }}>Kayıt yok.</span>
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id}>
                    <td style={adminTd}>
                      <span
                        className="rounded-md px-2 py-0.5 text-[11.5px] font-semibold"
                        style={
                          row.is_active
                            ? { background: C.dangerSoft, color: '#b91c1c' }
                            : { background: C.neutralSoft, color: C.ink3 }
                        }
                      >
                        {row.is_active ? 'AÇIK' : 'kapalı'}
                      </span>
                    </td>
                    <td style={adminTd}>{row.admin_email}</td>
                    <td style={adminTd}>{row.target_email}</td>
                    <td style={adminTd}>
                      <span className="block max-w-[280px] truncate" title={row.reason}>
                        {row.reason}
                      </span>
                    </td>
                    <td style={adminTd}>{fmtDateTime(row.started_at)}</td>
                    <td style={adminTd}>
                      {row.ended_at ? fmtDateTime(row.ended_at) : `bitiş: ${fmtDateTime(row.expires_at)}`}
                    </td>
                    <td style={adminTd}>
                      <span className="font-mono font-semibold">{row.write_count}</span>
                    </td>
                    <td style={adminTd}>
                      {row.is_active ? (
                        <button
                          type="button"
                          onClick={() => void handleEnd(row.id)}
                          disabled={endingId === row.id}
                          className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
                          style={{ background: C.error }}
                        >
                          {endingId === row.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <PowerOff className="h-3.5 w-3.5" />
                          )}
                          Sonlandır
                        </button>
                      ) : (
                        <span style={{ color: C.ink4 }}>—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
