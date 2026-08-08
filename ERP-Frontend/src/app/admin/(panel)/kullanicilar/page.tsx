'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  KeyRound,
  Mail,
  Trash2,
  Power,
  Users,
  Clock,
} from 'lucide-react';
import {
  listAdmins,
  inviteAdmin,
  updateAdminRole,
  updateAdminActive,
  resetAdminMfa,
  resendAdminInvite,
  deleteAdmin,
  type AdminUser,
  type AdminRole,
} from '@/features/admin/services/adminApi';
import { withStepUp } from '@/features/admin/services/stepUp';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { getAxiosErrorMessage } from '@/utils/apiError';
import {
  AdminHero,
  AdminHeroButton,
  AdminKpiCard,
  AdminStatusPill,
  ADMIN_SURFACE,
  C,
  adminTd,
  adminTh,
} from '@/features/admin/adminUi';

const ROLE_OPTIONS: { value: AdminRole; label: string }[] = [
  { value: 'super_admin', label: 'Süper Yönetici' },
  { value: 'support_admin', label: 'Destek Yöneticisi' },
  { value: 'read_only', label: 'Salt Okuyucu' },
];

function fmtDate(v: string | null): string {
  if (!v) return '—';
  try {
    return new Date(v).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return '—';
  }
}

export default function AdminUsersPage() {
  const token = useAdminStore((s) => s.token);
  const role = useAdminStore((s) => s.role);
  const myEmail = useAdminStore((s) => s.email);

  const [rows, setRows] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);

  // davet formu
  const [showInvite, setShowInvite] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<AdminRole>('support_admin');
  const [inviting, setInviting] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      setRows(await listAdmins(token));
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Admin listesi yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const active = rows.filter((r) => r.is_active).length;
    const pending = rows.filter((r) => r.pending).length;
    const supers = rows.filter((r) => r.role === 'super_admin' && r.is_active).length;
    return { total: rows.length, active, pending, supers };
  }, [rows]);

  async function runAction<T>(id: string, fn: () => Promise<T>, successMsg?: string) {
    setActionId(id);
    setError('');
    setNotice('');
    try {
      await withStepUp(fn, 'Admin kullanıcı yönetimi');
      if (successMsg) setNotice(successMsg);
      await load();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'İşlem yapılamadı.'));
    } finally {
      setActionId(null);
    }
  }

  async function handleInvite() {
    if (!token) return;
    if (!inviteEmail.trim()) {
      setError('E-posta zorunludur.');
      return;
    }
    setInviting(true);
    setError('');
    setNotice('');
    try {
      const res = await withStepUp(() =>
        inviteAdmin(token, {
          email: inviteEmail.trim(),
          full_name: inviteName.trim() || null,
          role: inviteRole,
        }),
      );
      if (res.email_sent) {
        setNotice(`${res.email} davet edildi; geçici parola e-posta ile gönderildi.`);
      } else {
        setNotice(
          `${res.email} oluşturuldu ancak e-posta gönderilemedi. Geçici parola: ${res.temp_password} — bu bilgiyi güvenli bir kanaldan iletin.`,
        );
      }
      setShowInvite(false);
      setInviteEmail('');
      setInviteName('');
      setInviteRole('support_admin');
      await load();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Davet gönderilemedi.'));
    } finally {
      setInviting(false);
    }
  }

  if (role && role !== 'super_admin') {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="rounded-[16px] px-5 py-8 text-center text-[14px]" style={ADMIN_SURFACE}>
          <ShieldCheck className="mx-auto mb-3 h-8 w-8" style={{ color: C.ink4 }} />
          Bu ekran yalnızca <strong>Süper Yönetici</strong> yetkisine sahip adminler içindir.
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <AdminHero
        eyebrow="Sistem Yönetimi · Yöneticiler"
        title="Admin kullanıcıları"
        description="Yönetim paneline erişecek adminleri davet edin, rollerini belirleyin ve erişimlerini yönetin. Hassas işlemler ek doğrulama (authenticator) ister."
        trailing={
          <div className="flex items-center gap-2">
            <AdminHeroButton onClick={() => void load()} disabled={loading}>
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              )}
              Yenile
            </AdminHeroButton>
            <AdminHeroButton onClick={() => setShowInvite((v) => !v)}>
              <UserPlus className="h-3.5 w-3.5" aria-hidden />
              Yeni admin davet et
            </AdminHeroButton>
          </div>
        }
      />

      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <AdminKpiCard tone="info" icon={<Users className="h-[18px] w-[18px]" />} label="Toplam admin" value={loading ? '…' : String(stats.total)} sub="Kayıtlı yönetici" />
        <AdminKpiCard tone="success" icon={<Power className="h-[18px] w-[18px]" />} label="Aktif" value={loading ? '…' : String(stats.active)} sub="Erişimi açık" />
        <AdminKpiCard tone="warning" icon={<Clock className="h-[18px] w-[18px]" />} label="Beklemede" value={loading ? '…' : String(stats.pending)} sub="Kurulum tamamlanmadı" />
        <AdminKpiCard tone="info" icon={<ShieldCheck className="h-[18px] w-[18px]" />} label="Süper yönetici" value={loading ? '…' : String(stats.supers)} sub="En az 2 önerilir" />
      </section>

      {showInvite && (
        <div className="rounded-[16px] p-4" style={ADMIN_SURFACE}>
          <div className="mb-3 text-[13px] font-semibold" style={{ color: C.ink }}>Yeni admin davet et</div>
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_180px]">
            <input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="E-posta adresi"
              className="h-9 rounded-[10px] border bg-white px-3 text-[13px] outline-none"
              style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
            />
            <input
              type="text"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="Ad Soyad (opsiyonel)"
              className="h-9 rounded-[10px] border bg-white px-3 text-[13px] outline-none"
              style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as AdminRole)}
              className="h-9 rounded-[10px] border bg-white px-3 text-[13px] outline-none"
              style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
            >
              {ROLE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleInvite()}
              disabled={inviting}
              className="inline-flex items-center gap-1.5 rounded-[8px] px-3.5 py-2 text-[12.5px] font-semibold text-white transition disabled:opacity-50"
              style={{ background: C.primary }}
            >
              {inviting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
              Davet gönder
            </button>
            <button
              type="button"
              onClick={() => setShowInvite(false)}
              className="rounded-[8px] border px-3.5 py-2 text-[12.5px] font-semibold"
              style={{ borderColor: C.borderSoft, color: C.ink2 }}
            >
              Vazgeç
            </button>
          </div>
        </div>
      )}

      {notice ? (
        <div className="rounded-[12px] px-4 py-3 text-[13px]" style={{ background: C.primarySoft, color: C.primaryStrong, border: `1px solid ${C.borderSoft}` }}>
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-[12px] px-4 py-3 text-[13px]" style={{ background: C.dangerSoft, color: '#b91c1c', border: `1px solid ${C.borderSoft}` }}>
          {error}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-[16px]" style={ADMIN_SURFACE}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ ...adminTh, minWidth: 230 }}>Admin</th>
                <th style={{ ...adminTh, minWidth: 170 }}>Rol</th>
                <th style={{ ...adminTh, textAlign: 'center' }}>MFA</th>
                <th style={{ ...adminTh, textAlign: 'center' }}>Durum</th>
                <th style={adminTh}>Son giriş</th>
                <th style={{ ...adminTh, textAlign: 'right', minWidth: 260 }}>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6}><div className="flex items-center justify-center gap-2 py-16 text-[13px]" style={{ color: C.ink3 }}><Loader2 className="h-5 w-5 animate-spin" style={{ color: C.primary }} />Yükleniyor…</div></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={6}><div className="py-16 text-center text-[13px]" style={{ color: C.ink4 }}>Henüz admin yok.</div></td></tr>
              ) : (
                rows.map((a, i) => {
                  const busy = actionId === a.id;
                  const isSelf = !!myEmail && a.email.toLowerCase() === myEmail.toLowerCase();
                  return (
                    <tr key={a.id} style={{ background: i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff' }}>
                      <td style={adminTd}>
                        <div className="font-semibold leading-tight" style={{ color: C.ink }}>
                          {a.full_name || '—'} {isSelf && <span className="text-[11px] font-normal" style={{ color: C.ink4 }}>(siz)</span>}
                        </div>
                        <div className="font-mono text-[11px]" style={{ color: C.ink3 }}>{a.email}</div>
                      </td>
                      <td style={adminTd}>
                        <select
                          value={a.role}
                          disabled={busy || isSelf}
                          onChange={(e) => void runAction(a.id, () => updateAdminRole(token!, a.id, e.target.value as AdminRole), 'Rol güncellendi.')}
                          className="h-8 rounded-[8px] border bg-white px-2 text-[12.5px] outline-none disabled:opacity-60"
                          style={{ borderColor: 'rgba(15,45,98,0.14)', color: C.ink2 }}
                        >
                          {ROLE_OPTIONS.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
                        </select>
                      </td>
                      <td style={{ ...adminTd, textAlign: 'center' }}>
                        <AdminStatusPill tone={a.totp_enabled ? 'success' : 'neutral'}>
                          {a.totp_enabled ? 'Kurulu' : 'Beklemede'}
                        </AdminStatusPill>
                      </td>
                      <td style={{ ...adminTd, textAlign: 'center' }}>
                        <AdminStatusPill tone={a.is_active ? 'success' : 'danger'}>
                          {a.is_active ? 'Aktif' : 'Pasif'}
                        </AdminStatusPill>
                      </td>
                      <td style={adminTd}>
                        <span className="text-[12px]" style={{ color: C.ink3 }}>{fmtDate(a.last_login_at)}</span>
                      </td>
                      <td style={{ ...adminTd, textAlign: 'right' }}>
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            title={a.is_active ? 'Pasifleştir' : 'Aktifleştir'}
                            disabled={busy || isSelf}
                            onClick={() => void runAction(a.id, () => updateAdminActive(token!, a.id, !a.is_active))}
                            className="inline-flex items-center gap-1 rounded-[8px] border px-2 py-1.5 text-[11.5px] font-semibold disabled:opacity-50"
                            style={{ borderColor: C.borderSoft, color: C.ink2, background: '#fff' }}
                          >
                            <Power className="h-3.5 w-3.5" />{a.is_active ? 'Pasifleştir' : 'Aktifleştir'}
                          </button>
                          <button
                            type="button"
                            title="MFA sıfırla"
                            disabled={busy}
                            onClick={() => { if (window.confirm(`${a.email} için MFA sıfırlansın mı? Kullanıcı sonraki girişte authenticator'ı yeniden kuracak.`)) void runAction(a.id, () => resetAdminMfa(token!, a.id), 'MFA sıfırlandı.'); }}
                            className="inline-flex items-center gap-1 rounded-[8px] border px-2 py-1.5 text-[11.5px] font-semibold disabled:opacity-50"
                            style={{ borderColor: C.borderSoft, color: C.ink2, background: '#fff' }}
                          >
                            <KeyRound className="h-3.5 w-3.5" />MFA
                          </button>
                          <button
                            type="button"
                            title="Daveti/parolayı yeniden gönder"
                            disabled={busy}
                            onClick={() => void runAction(a.id, () => resendAdminInvite(token!, a.id), 'Yeni geçici parola gönderildi.')}
                            className="inline-flex items-center gap-1 rounded-[8px] border px-2 py-1.5 text-[11.5px] font-semibold disabled:opacity-50"
                            style={{ borderColor: C.borderSoft, color: C.ink2, background: '#fff' }}
                          >
                            <Mail className="h-3.5 w-3.5" />Davet
                          </button>
                          <button
                            type="button"
                            title="Sil"
                            disabled={busy || isSelf}
                            onClick={() => { if (window.confirm(`${a.email} kalıcı olarak silinsin mi?`)) void runAction(a.id, () => deleteAdmin(token!, a.id), 'Admin silindi.'); }}
                            className="inline-flex items-center gap-1 rounded-[8px] border px-2 py-1.5 text-[11.5px] font-semibold disabled:opacity-50"
                            style={{ borderColor: C.borderSoft, color: '#b91c1c', background: '#fff' }}
                          >
                            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}Sil
                          </button>
                        </div>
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
