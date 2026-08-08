'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Loader2, LogIn, X } from 'lucide-react';

import { useAdminStore } from '@/features/admin/store/adminStore';
import { ADMIN_SURFACE, C } from '@/features/admin/adminUi';
import SupportConnectModal from '@/features/support/components/SupportConnectModal';
import {
  getSupportActivityDetail,
  getSupportTenants,
  type SupportActivityItem,
  type SupportErrorDetail,
  type SupportTenantOverview,
} from '@/features/support/services/supportApi';
import { getAxiosErrorMessage } from '@/utils/apiError';

/**
 * Bir isteğin destek görünümü: kullanıcı ne yapmaya çalıştı, ne gönderdi, nerede takıldı.
 *
 * Destek personelinin en sık sorduğu üç soruyu tek ekranda cevaplar:
 *   1. Kim, hangi ekrandan, hangi isteği attı?
 *   2. Ne gönderdi? (maskeli istek gövdesi)
 *   3. Hangi alan hangi kurala takıldı? (yapısal doğrulama dökümü)
 */

function fmtDateTime(value: string | null): string {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'medium' });
  } catch {
    return '—';
  }
}

/** Gönderilen değeri tabloda okunur biçimde gösterir (null/nesne/boş ayrımıyla). */
function formatInput(value: unknown): string {
  if (value === undefined) return '—';
  if (value === null) return 'null';
  if (value === '') return '(boş metin)';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex gap-2 border-b border-slate-100 py-1.5 last:border-0">
      <span className="w-32 shrink-0 text-[11.5px] font-semibold" style={{ color: C.ink3 }}>
        {label}
      </span>
      <span className="min-w-0 flex-1 break-words text-[12px]" style={{ color: C.ink2 }}>
        {value ?? '—'}
      </span>
    </div>
  );
}

export function ValidationBreakdown({ detail }: { detail: SupportErrorDetail }) {
  if (detail.kind === 'login') {
    return (
      <div className="rounded-[10px] px-3 py-2 text-[12px]" style={{ background: C.warningSoft, color: '#92400e' }}>
        Giriş denemesi — kullanılan e-posta:{' '}
        <span className="font-mono font-semibold">{detail.attempted_email ?? '—'}</span>
        <div className="mt-1 text-[11px] opacity-80">
          Parola hiçbir koşulda kaydedilmez.
        </div>
      </div>
    );
  }

  const issues = detail.errors ?? [];
  if (issues.length === 0) return null;

  return (
    <div className="overflow-x-auto rounded-[10px] border border-slate-200">
      <table className="w-full min-w-[560px] border-collapse text-[12px]">
        <thead>
          <tr style={{ background: 'rgba(248,251,255,.7)' }}>
            <th className="px-3 py-2 text-left font-semibold" style={{ color: C.ink3 }}>Alan</th>
            <th className="px-3 py-2 text-left font-semibold" style={{ color: C.ink3 }}>Sorun</th>
            <th className="px-3 py-2 text-left font-semibold" style={{ color: C.ink3 }}>Gönderilen değer</th>
          </tr>
        </thead>
        <tbody>
          {issues.map((issue, index) => (
            <tr key={`${issue.field}-${issue.rule}-${index}`} className="border-t border-slate-100">
              <td className="px-3 py-2 align-top">
                <span className="font-mono font-semibold" style={{ color: C.ink }}>
                  {issue.field}
                </span>
                {issue.location ? (
                  <div className="text-[10.5px]" style={{ color: C.ink4 }}>{issue.location}</div>
                ) : null}
              </td>
              <td className="px-3 py-2 align-top">
                <div style={{ color: C.error }}>{issue.message}</div>
                <div className="text-[10.5px] font-mono" style={{ color: C.ink4 }}>
                  {issue.rule}
                  {issue.raw_message ? ` · ${issue.raw_message}` : ''}
                </div>
              </td>
              <td className="px-3 py-2 align-top">
                <span className="font-mono break-all" style={{ color: C.ink2 }}>
                  {formatInput(issue.input)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {detail.truncated ? (
        <div className="px-3 py-1.5 text-[11px]" style={{ color: C.ink4 }}>
          +{detail.truncated} hata daha (kayıt sınırı)
        </div>
      ) : null}
    </div>
  );
}

export default function ActivityDetailPanel({
  activityId,
  onClose,
}: {
  activityId: number;
  onClose: () => void;
}) {
  const token = useAdminStore((s) => s.token);
  const [item, setItem] = useState<SupportActivityItem | null>(null);
  const [tenants, setTenants] = useState<SupportTenantOverview[]>([]);
  const [connectOpen, setConnectOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    getSupportTenants(token).then(setTenants).catch(() => undefined);
  }, [token]);

  const tenant = tenants.find((t) => t.id === item?.tenant_id) ?? null;
  // Bağlanmak için şirket, kullanıcı ve gidilecek ekran belli olmalı.
  const canConnect = Boolean(
    item?.tenant_id && item?.actor_user_id && item?.screen_path && tenant?.is_active,
  );

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      setItem(await getSupportActivityDetail(token, activityId));
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Kayıt detayı yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [token, activityId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="rounded-[12px] p-3.5" style={ADMIN_SURFACE}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <h3 className="text-[13px] font-semibold" style={{ color: C.ink }}>
          İstek detayı #{activityId}
        </h3>
        <div className="flex items-center gap-2">
          {item ? (
            <button
              type="button"
              onClick={() => setConnectOpen(true)}
              disabled={!canConnect}
              title={
                canConnect
                  ? undefined
                  : 'Bağlanmak için şirket, kullanıcı ve ekran bilgisi gerekli.'
              }
              className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[12px] font-semibold text-white transition disabled:opacity-40"
              style={{ background: C.primary }}
            >
              <LogIn className="h-3.5 w-3.5" />
              {item.screen_name ? `"${item.screen_name}" ekranına bağlan` : 'Kullanıcı olarak bağlan'}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Detayı kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-[12px]" style={{ color: C.ink3 }}>
          <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center gap-2 text-[12px]" style={{ color: C.error }}>
          <AlertCircle className="h-4 w-4" /> {error}
        </div>
      ) : null}

      {item ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section>
            <h4 className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
              Künye
            </h4>
            <Row label="Zaman" value={fmtDateTime(item.occurred_at)} />
            <Row label="Şirket" value={tenant?.name ?? item.tenant_id ?? '—'} />
            <Row label="Süreç" value={item.process_name ?? '—'} />
            <Row
              label="Ekran"
              value={
                <>
                  {item.screen_name ?? '—'}
                  {item.screen_path ? (
                    <div className="font-mono text-[11px]" style={{ color: C.ink4 }}>
                      {item.screen_path}
                    </div>
                  ) : null}
                </>
              }
            />
            <Row
              label="Kullanıcı"
              value={
                <>
                  {item.actor_email ?? '—'}
                  {item.actor_type === 'support' ? (
                    <div className="text-[11px] font-semibold" style={{ color: C.warning }}>
                      destek oturumu · gerçek aktör: {item.impersonator_email}
                    </div>
                  ) : null}
                </>
              }
            />
            <Row
              label="İstek"
              value={<span className="font-mono">{item.method} {item.path}</span>}
            />
            <Row label="Rota" value={<span className="font-mono">{item.route_template ?? '—'}</span>} />
            <Row label="Sonuç" value={<span className="font-mono">{item.status_code}</span>} />
            <Row
              label="Süre"
              value={item.duration_ms != null ? `${item.duration_ms} ms` : '—'}
            />
            <Row label="IP" value={item.ip ?? '—'} />
            <Row
              label="Destek kodu"
              value={
                item.request_id ? (
                  <Link
                    href={`/admin/support/errors?request_id=${item.request_id}`}
                    className="font-mono font-semibold"
                    style={{ color: C.primary }}
                  >
                    {item.request_id} →
                  </Link>
                ) : (
                  '—'
                )
              }
            />
          </section>

          <section className="flex flex-col gap-3">
            <div>
              <h4 className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
                Gönderilen gövde{' '}
                <span className="font-normal normal-case" style={{ color: C.ink4 }}>
                  (parola/token maskeli)
                </span>
              </h4>
              {item.request_body ? (
                <pre className="max-h-56 overflow-auto rounded-[10px] bg-slate-950 p-2.5 text-[11px] leading-relaxed text-slate-100">
                  {JSON.stringify(item.request_body, null, 2)}
                </pre>
              ) : (
                <p className="text-[12px]" style={{ color: C.ink4 }}>
                  Gövde kaydedilmedi (okuma isteği, dosya yükleme veya kimlik ucu).
                </p>
              )}
            </div>

            {item.error_detail ? (
              <div>
                <h4 className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
                  Nerede takıldı
                </h4>
                <ValidationBreakdown detail={item.error_detail} />
              </div>
            ) : item.error_message ? (
              <div>
                <h4 className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
                  Hata
                </h4>
                <div
                  className="rounded-[10px] px-3 py-2 text-[12px]"
                  style={{ background: C.dangerSoft, color: '#b91c1c' }}
                >
                  {item.error_code ? (
                    <span className="font-mono font-semibold">{item.error_code} · </span>
                  ) : null}
                  {item.error_message}
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {connectOpen && item?.tenant_id ? (
        <SupportConnectModal
          tenantId={item.tenant_id}
          tenantName={tenant?.name ?? 'Şirket'}
          preselectedUserId={item.actor_user_id}
          targetPath={item.screen_path}
          defaultReason={
            `Aktivite #${item.id} inceleniyor: ${item.method} ${item.path} → ` +
            `${item.status_code}${item.error_message ? ` (${item.error_message.slice(0, 80)})` : ''}`
          }
          onClose={() => setConnectOpen(false)}
        />
      ) : null}
    </div>
  );
}
