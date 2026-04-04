'use client';

import { useEffect, useState, useCallback } from 'react';
import { CheckCircle, XCircle, Clock, RefreshCw, Copy, KeyRound, Sparkles } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { getRegistrations, updateRegistrationStatus } from '@/features/admin/services/adminApi';
import type { RegistrationApprovalResult } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import BrandLogo from '@/components/BrandLogo';

interface Registration {
  id: string;
  company_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  status: string;
  created_at: string;
}

const statusConfig: Record<string, { label: string; color: string; icon: typeof Clock }> = {
  pending: { label: 'Bekliyor', color: 'bg-warning/10 text-warning', icon: Clock },
  approved: { label: 'Onaylandı', color: 'bg-success/10 text-success', icon: CheckCircle },
  rejected: { label: 'Reddedildi', color: 'bg-error/10 text-error', icon: XCircle },
};

export default function AdminRegistrationsPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [approvalResult, setApprovalResult] = useState<RegistrationApprovalResult | null>(null);
  const [passwordCopied, setPasswordCopied] = useState(false);
  const [listError, setListError] = useState('');
  const [actionError, setActionError] = useState('');

  const fetchData = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setListError('');
    try {
      const data = await getRegistrations(systemKey);
      setRegistrations(data);
    } catch (err) {
      setListError(getAxiosErrorMessage(err, 'Başvurular yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  async function handleAction(id: string, status: 'approved' | 'rejected') {
    if (!systemKey) return;
    setActionLoading(id);
    setApprovalResult(null);
    setPasswordCopied(false);
    setActionError('');
    try {
      const result = await updateRegistrationStatus(systemKey, id, status);
      if (status === 'approved' && result.generated_password) {
        setApprovalResult(result);
      }
      await fetchData();
    } catch (err) {
      setActionError(getAxiosErrorMessage(err, 'İşlem tamamlanamadı.'));
    } finally {
      setActionLoading(null);
    }
  }

  function copyGeneratedPassword() {
    if (!approvalResult?.generated_password) return;
    void navigator.clipboard.writeText(approvalResult.generated_password);
    setPasswordCopied(true);
    setTimeout(() => setPasswordCopied(false), 2000);
  }

  const pending = registrations.filter((r) => r.status === 'pending');
  const processed = registrations.filter((r) => r.status !== 'pending');

  return (
    <div className="space-y-8 max-w-5xl">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Sparkles className="h-3.5 w-3.5" />
              Başvuru yönetimi
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Şirket Başvuruları</h1>
              <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/92">
                Gelen başvuruları onaylayın veya reddedin. Onay sonrası üretilen giriş bilgilerini
                aynı panelden güvenli şekilde yönetin.
              </p>
            </div>
          </div>
          <div className="shrink-0 sm:pt-0.5">
            <BrandLogo compact light />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end">
        <Button variant="secondary" onClick={fetchData} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {listError && (
        <div
          className="rounded-lg bg-error/8 border border-error/20 px-4 py-3 text-sm text-error"
          role="alert"
        >
          {listError}
        </div>
      )}

      {actionError && (
        <div
          className="rounded-lg bg-error/8 border border-error/20 px-4 py-3 text-sm text-error"
          role="alert"
        >
          {actionError}
        </div>
      )}

      {approvalResult?.generated_password && (
        <Card className="space-y-4 rounded-[1.6rem] border border-success/25 bg-success/5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
              <KeyRound className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="text-lg font-semibold text-text-heading">Hesap oluşturuldu</h2>
              <p className="text-sm text-text-body">
                Geçici şifre <span className="font-medium text-text-heading">yalnızca bu ekranda</span>{' '}
                gösterilir; kaybolursa sıfırlama için sistem yöneticisi gerekir. Yetkiliye güvenli bir
                kanalla iletin.
              </p>
              <p className="text-sm text-text-body">
                <span className="text-text-muted">Giriş e-postası:</span>{' '}
                <span className="font-mono text-text-heading">
                  {approvalResult.registration.contact_email}
                </span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 min-w-[12rem] rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono text-text-heading break-all">
                  {approvalResult.generated_password}
                </code>
                <Button type="button" size="sm" variant="secondary" onClick={copyGeneratedPassword}>
                  {passwordCopied ? (
                    <CheckCircle className="h-4 w-4 text-success" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  {passwordCopied ? 'Kopyalandı' : 'Şifreyi kopyala'}
                </Button>
              </div>
              <p className="text-xs text-text-muted">
                Giriş: müşteri uygulamasında bu e-posta ve şifre ile oturum açar. İlk girişte şifre
                değiştirmesi istenir.
              </p>
              <Button type="button" variant="ghost" size="sm" onClick={() => setApprovalResult(null)}>
                Bu bildirimi kapat
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Bekleyen başvurular */}
      <section>
        <h2 className="text-lg font-semibold text-text-heading mb-4">
          Bekleyen ({pending.length})
        </h2>
        {pending.length === 0 ? (
          <Card className="rounded-[1.6rem]">
            <p className="text-text-muted text-sm text-center py-4">Bekleyen başvuru yok.</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {pending.map((reg) => (
              <Card key={reg.id} className="metric-card flex flex-col gap-4 rounded-[1.6rem] sm:flex-row sm:items-center">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-text-heading truncate">{reg.company_name}</p>
                  <p className="text-sm text-text-body">
                    {reg.contact_name} &middot; {reg.contact_email}
                    {reg.contact_phone && ` · ${reg.contact_phone}`}
                  </p>
                  <p className="text-xs text-text-muted mt-1">
                    {new Date(reg.created_at).toLocaleDateString('tr-TR', {
                      day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
                    })}
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button
                    size="sm"
                    onClick={() => handleAction(reg.id, 'approved')}
                    loading={actionLoading === reg.id}
                    disabled={!!actionLoading}
                  >
                    <CheckCircle className="h-3.5 w-3.5" />
                    Onayla
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleAction(reg.id, 'rejected')}
                    disabled={!!actionLoading}
                    className="text-error hover:bg-error/8 hover:text-error"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reddet
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* İşlenmiş başvurular */}
      {processed.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-text-heading mb-4">
            İşlenmiş ({processed.length})
          </h2>
          <div className="space-y-3">
            {processed.map((reg) => {
              const cfg = statusConfig[reg.status] ?? statusConfig.pending;
              const StatusIcon = cfg.icon;
              return (
                <Card key={reg.id} className="flex flex-col gap-4 rounded-[1.6rem] sm:flex-row sm:items-center">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-text-heading truncate">{reg.company_name}</p>
                    <p className="text-sm text-text-body">
                      {reg.contact_name} &middot; {reg.contact_email}
                    </p>
                  </div>
                  <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium ${cfg.color}`}>
                    <StatusIcon className="h-3.5 w-3.5" />
                    {cfg.label}
                  </span>
                </Card>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
