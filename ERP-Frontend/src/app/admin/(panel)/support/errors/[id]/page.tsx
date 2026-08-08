'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Loader2, LogIn } from 'lucide-react';

import { useAdminStore } from '@/features/admin/store/adminStore';
import {
  ADMIN_SURFACE,
  AdminHero,
  AdminHeroButton,
  C,
  adminTd,
  adminTh,
} from '@/features/admin/adminUi';
import { ValidationBreakdown } from '@/features/support/components/ActivityDetailPanel';
import SupportConnectModal from '@/features/support/components/SupportConnectModal';
import {
  getSupportErrorDetail,
  getSupportTenants,
  type SupportErrorDetail,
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

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex gap-2 border-b border-slate-100 py-2 last:border-0">
      <span className="w-40 shrink-0 text-[12px] font-semibold" style={{ color: C.ink3 }}>
        {label}
      </span>
      <span className="min-w-0 flex-1 break-words text-[12.5px]" style={{ color: C.ink2 }}>
        {value ?? '—'}
      </span>
    </div>
  );
}

export default function SupportErrorDetailPage() {
  const token = useAdminStore((s) => s.token);
  const params = useParams<{ id: string }>();
  const errorId = Number(params?.id);

  const [detail, setDetail] = useState<SupportErrorDetail | null>(null);
  const [tenants, setTenants] = useState<SupportTenantOverview[]>([]);
  const [connectOpen, setConnectOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    getSupportTenants(token).then(setTenants).catch(() => undefined);
  }, [token]);

  const tenant = tenants.find((t) => t.id === detail?.tenant_id) ?? null;
  // Bağlanma ancak hangi şirket ve hangi kullanıcı olduğu biliniyorsa anlamlı.
  const canConnect = Boolean(detail?.tenant_id && detail?.user_id && tenant?.is_active);

  const load = useCallback(async () => {
    if (!token || !Number.isFinite(errorId)) return;
    setLoading(true);
    setError('');
    try {
      setDetail(await getSupportErrorDetail(token, errorId));
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Hata kaydı yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [token, errorId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-4">
      <AdminHero
        eyebrow="Destek"
        title={detail ? `${detail.exc_type ?? 'Hata'} #${detail.id}` : 'Hata kaydı'}
        description={detail?.message ?? 'Stack trace, istek gövdesi ve aynı istekteki kullanıcı aktivitesi.'}
        trailing={
          detail ? (
            <AdminHeroButton onClick={() => setConnectOpen(true)} disabled={!canConnect}>
              <LogIn className="h-3.5 w-3.5" />
              {detail.screen_name
                ? `"${detail.screen_name}" ekranına bağlan`
                : 'Kullanıcı olarak bağlan'}
            </AdminHeroButton>
          ) : null
        }
      />

      <Link
        href="/admin/support"
        className="inline-flex w-fit items-center gap-1.5 text-[12.5px] font-semibold"
        style={{ color: C.primary }}
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Destek konsoluna dön
      </Link>

      {error ? (
        <div className="rounded-[12px] px-3.5 py-2.5 text-[12.5px]" style={{ background: C.dangerSoft, color: '#b91c1c' }}>
          {error}
        </div>
      ) : null}

      {loading && !detail ? (
        <div className="flex items-center gap-2 text-[13px]" style={{ color: C.ink3 }}>
          <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
        </div>
      ) : null}

      {detail ? (
        <>
          <section className="rounded-[14px] px-4 py-3" style={ADMIN_SURFACE}>
            <h2 className="mb-2 text-[13.5px] font-semibold" style={{ color: C.ink }}>Künye</h2>
            <InfoRow label="Zaman" value={fmtDateTime(detail.occurred_at)} />
            <InfoRow label="Şirket" value={tenant?.name ?? detail.tenant_id ?? '—'} />
            <InfoRow label="Süreç" value={detail.process_name ?? '—'} />
            <InfoRow
              label="Ekran"
              value={
                <>
                  {detail.screen_name ?? '—'}
                  {detail.screen_path ? (
                    <div className="font-mono text-[11px]" style={{ color: C.ink4 }}>
                      {detail.screen_path}
                    </div>
                  ) : null}
                </>
              }
            />
            <InfoRow label="Kaynak" value={detail.source === 'frontend' ? 'Ön yüz (tarayıcı)' : 'Sunucu'} />
            <InfoRow label="Kullanıcı" value={detail.user_email ?? '—'} />
            <InfoRow
              label="İstek"
              value={<span className="font-mono">{[detail.method, detail.path].filter(Boolean).join(' ') || '—'}</span>}
            />
            <InfoRow label="HTTP durumu" value={detail.http_status ?? '—'} />
            <InfoRow
              label="Destek kodu"
              value={<span className="font-mono">{detail.request_id ?? '—'}</span>}
            />
            <InfoRow
              label="Parmak izi"
              value={<span className="font-mono text-[11.5px]">{detail.fingerprint ?? '—'}</span>}
            />
            <InfoRow label="Tarayıcı" value={detail.user_agent ?? '—'} />
          </section>

          {detail.request_body ? (
            <section className="rounded-[14px] px-4 py-3" style={ADMIN_SURFACE}>
              <h2 className="mb-2 text-[13.5px] font-semibold" style={{ color: C.ink }}>
                İstek gövdesi{' '}
                <span className="font-normal" style={{ color: C.ink4 }}>
                  (parola/token alanları maskelidir)
                </span>
              </h2>
              <pre className="max-h-72 overflow-auto rounded-[10px] bg-slate-950 p-3 text-[11.5px] leading-relaxed text-slate-100">
                {JSON.stringify(detail.request_body, null, 2)}
              </pre>
            </section>
          ) : null}

          {detail.stack_trace ? (
            <section className="rounded-[14px] px-4 py-3" style={ADMIN_SURFACE}>
              <h2 className="mb-2 text-[13.5px] font-semibold" style={{ color: C.ink }}>Stack trace</h2>
              <pre className="max-h-96 overflow-auto rounded-[10px] bg-slate-950 p-3 text-[11.5px] leading-relaxed text-slate-100">
                {detail.stack_trace}
              </pre>
            </section>
          ) : null}

          <section className="overflow-hidden rounded-[14px]" style={ADMIN_SURFACE}>
            <header className="px-4 py-3">
              <h2 className="text-[13.5px] font-semibold" style={{ color: C.ink }}>
                Aynı istekteki aktivite
              </h2>
              <p className="text-[11.5px]" style={{ color: C.ink4 }}>
                Kullanıcı tam olarak ne yaparken bu hatayı aldı
              </p>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-[12.5px]">
                <thead>
                  <tr>
                    <th style={adminTh}>Zaman</th>
                    <th style={adminTh}>Kullanıcı</th>
                    <th style={adminTh}>İşlem</th>
                    <th style={adminTh}>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.related_activity.length === 0 ? (
                    <tr>
                      <td style={adminTd} colSpan={4}>
                        <span style={{ color: C.ink4 }}>Eşleşen aktivite kaydı yok.</span>
                      </td>
                    </tr>
                  ) : (
                    detail.related_activity.map((item) => (
                      <Fragment key={item.id}>
                        <tr>
                          <td style={adminTd}>{fmtDateTime(item.occurred_at)}</td>
                          <td style={adminTd}>{item.actor_email ?? '—'}</td>
                          <td style={adminTd}>
                            <span className="font-mono text-[11.5px]">{item.method} {item.path}</span>
                          </td>
                          <td style={adminTd}>
                            <span className="font-mono">{item.status_code}</span>
                          </td>
                        </tr>
                        {item.error_detail ? (
                          <tr>
                            <td style={adminTd} colSpan={4}>
                              <ValidationBreakdown detail={item.error_detail} />
                            </td>
                          </tr>
                        ) : null}
                        {item.request_body ? (
                          <tr>
                            <td style={adminTd} colSpan={4}>
                              <div
                                className="mb-1 text-[11.5px] font-semibold uppercase tracking-wide"
                                style={{ color: C.ink3 }}
                              >
                                Gönderilen gövde (maskeli)
                              </div>
                              <pre className="max-h-56 overflow-auto rounded-[10px] bg-slate-950 p-2.5 text-[11px] text-slate-100">
                                {JSON.stringify(item.request_body, null, 2)}
                              </pre>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}

      {connectOpen && detail?.tenant_id ? (
        <SupportConnectModal
          tenantId={detail.tenant_id}
          tenantName={tenant?.name ?? 'Şirket'}
          preselectedUserId={detail.user_id}
          targetPath={detail.screen_path}
          defaultReason={
            `#${detail.id} hata kaydı inceleniyor: ` +
            `${detail.exc_type ?? 'hata'} — ${(detail.message || '').slice(0, 120)}`
          }
          onClose={() => setConnectOpen(false)}
        />
      ) : null}
    </div>
  );
}
