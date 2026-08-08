'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, ShieldAlert, X } from 'lucide-react';

import { withStepUp } from '@/features/admin/services/stepUp';
import { useAdminStore } from '@/features/admin/store/adminStore';
import {
  getSupportTenantUsers,
  startSupportSession,
  type SupportTenantUser,
} from '@/features/support/services/supportApi';
import { safeTargetPath, stageSupportHandoff } from '@/features/support/supportHandoff';
import { ADMIN_INPUT_CLASS, C } from '@/features/admin/adminUi';
import { getAxiosErrorMessage } from '@/utils/apiError';

const MIN_REASON_LENGTH = 10;

/**
 * "Kullanıcı olarak bağlan" akışı: kullanıcı seçimi + ZORUNLU sebep + step-up (TOTP).
 *
 * Sebep alanı kozmetik değildir: denetim izine ve müşterinin göreceği şeffaflık
 * kaydına yazılır, bu yüzden asgari uzunluk hem burada hem sunucuda dayatılır.
 */
export default function SupportConnectModal({
  tenantId,
  tenantName,
  preselectedUserId,
  targetPath,
  defaultReason,
  onClose,
  onConnected,
}: {
  tenantId: string;
  tenantName: string;
  preselectedUserId?: string | null;
  /** Bağlanınca açılacak ekran (hata kaydından gelindiğinde hatanın alındığı ekran). */
  targetPath?: string | null;
  defaultReason?: string;
  onClose: () => void;
  onConnected?: () => void;
}) {
  const token = useAdminStore((s) => s.token);

  const [users, setUsers] = useState<SupportTenantUser[]>([]);
  const [userId, setUserId] = useState(preselectedUserId ?? '');
  const [reason, setReason] = useState(defaultReason ?? '');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const rows = await getSupportTenantUsers(token, tenantId);
      setUsers(rows);
      setUserId((current) => current || rows.find((u) => u.is_active)?.id || '');
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Kullanıcı listesi alınamadı.'));
    } finally {
      setLoading(false);
    }
  }, [token, tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const canSubmit =
    !!token && !!userId && reason.trim().length >= MIN_REASON_LENGTH && !submitting;

  async function handleConnect() {
    if (!token || !canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      // Sunucu step-up isterse withStepUp authenticator kodunu sorup işlemi tekrarlar.
      const result = await withStepUp(
        () =>
          startSupportSession(token, {
            tenant_id: tenantId,
            target_user_id: userId,
            reason: reason.trim(),
          }),
        'Destek oturumu açma',
      );

      const openPath = safeTargetPath(targetPath);
      stageSupportHandoff({
        token: result.access_token,
        sessionId: result.session_id,
        tenantId: result.tenant_id,
        tenantName: result.tenant_name,
        targetEmail: result.target_email,
        expiresAt: result.expires_at,
        targetPath: openPath,
      });
      window.open(openPath, '_blank', 'noopener');
      onConnected?.();
      onClose();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Destek oturumu açılamadı.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/45 p-4">
      <div className="w-full max-w-lg rounded-[16px] bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold" style={{ color: C.ink }}>
              Kullanıcı olarak bağlan
            </h3>
            <p className="mt-1 text-[12.5px]" style={{ color: C.ink3 }}>
              {tenantName} şirketine, seçtiğiniz kullanıcının yetkileriyle bağlanacaksınız.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          className="mt-4 flex gap-2 rounded-[10px] px-3 py-2.5 text-[12px]"
          style={{ background: C.warningSoft, color: '#92400e' }}
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Bu oturumda yaptığınız <strong>her işlem</strong> adınıza kaydedilir ve müşteri
            tarafından görülebilir. Kullanıcının ekranında “destek oturumu” bandı görünür.
          </span>
        </div>

        {targetPath ? (
          <div
            className="mt-3 rounded-[10px] px-3 py-2 text-[12px]"
            style={{ background: C.primarySoft, color: C.primaryStrong }}
          >
            Bağlandığınızda doğrudan şu ekran açılacak:{' '}
            <span className="font-mono font-semibold">{safeTargetPath(targetPath)}</span>
          </div>
        ) : null}

        <div className="mt-4 flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold" style={{ color: C.ink2 }}>
              Kullanıcı
            </span>
            <select
              className={ADMIN_INPUT_CLASS}
              value={userId}
              disabled={loading || submitting}
              onChange={(e) => setUserId(e.target.value)}
            >
              <option value="">Seçiniz…</option>
              {users.map((user) => (
                <option key={user.id} value={user.id} disabled={!user.is_active}>
                  {user.full_name} — {user.email}
                  {user.is_active ? '' : ' (pasif)'}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold" style={{ color: C.ink2 }}>
              Sebep (zorunlu)
            </span>
            <textarea
              className="min-h-[80px] w-full rounded-[10px] border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
              placeholder="Örn: Kullanıcı 12345 no'lu faturayı kesemiyor, hata inceleniyor."
              value={reason}
              disabled={submitting}
              onChange={(e) => setReason(e.target.value)}
            />
            <span className="text-[11px]" style={{ color: C.ink4 }}>
              En az {MIN_REASON_LENGTH} karakter. Denetim izine ve müşteri kaydına yazılır.
            </span>
          </label>
        </div>

        {error ? (
          <p className="mt-3 text-[12.5px]" style={{ color: C.error }}>
            {error}
          </p>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[10px] border border-slate-200 px-3.5 py-2 text-[13px] font-semibold text-slate-600 transition hover:bg-slate-50"
          >
            Vazgeç
          </button>
          <button
            type="button"
            onClick={() => void handleConnect()}
            disabled={!canSubmit}
            className="inline-flex items-center gap-2 rounded-[10px] px-3.5 py-2 text-[13px] font-semibold text-white transition disabled:opacity-50"
            style={{ background: C.primary }}
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Bağlan
          </button>
        </div>
      </div>
    </div>
  );
}
