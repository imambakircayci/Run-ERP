'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Eye, Pencil } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { PartnerCariForm } from '@/features/partners/PartnerCariForm';
import {
  CARI_STATUS,
  CARI_UPDATE,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import {
  getPartner,
  patchPartner,
} from '@/features/partners/services/partnerApi';
import {
  partnerDisplayName,
  partnerTypeLabel,
  statusLabel,
} from '@/features/partners/partnerLabels';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

type ConfirmState = {
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'primary' | 'danger';
  nextStatus: 'ACTIVE' | 'PASSIVE';
};

export default function CariGoruntulePage() {
  const params = useParams();
  const router = useRouter();
  const id = typeof params.id === 'string' ? params.id : '';
  const { hasAllPermissions } = usePermissions();
  const canUpdate = hasAllPermissions([CARI_UPDATE]);
  const canToggleStatus = hasAllPermissions([CARI_STATUS]);

  const [partner, setPartner] = useState<PartnerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const fetchPartner = useCallback(async () => {
    if (!id) {
      setLoading(false);
      setLoadError('Geçersiz adres.');
      return;
    }

    setLoading(true);
    setLoadError('');
    try {
      const response = await getPartner(id);
      setPartner(response);
    } catch {
      setPartner(null);
      setLoadError('Cari kaydı yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void fetchPartner();
  }, [fetchPartner]);

  const roleItems = useMemo(() => {
    if (!partner) return [];
    return [
      partner.roles.is_customer ? 'Müşteri' : null,
      partner.roles.is_supplier ? 'Satıcı' : null,
      partner.roles.is_personnel ? 'Personel' : null,
    ].filter(Boolean) as string[];
  }, [partner]);

  async function handleConfirmAction() {
    if (!partner || !confirmState) return;

    setConfirmLoading(true);
    setActionError('');
    try {
      const updated = await patchPartner(partner.id, { status: confirmState.nextStatus });
      setPartner(updated);
      setConfirmState(null);
    } catch (error) {
      setActionError(getAxiosErrorMessage(error, 'Durum güncellenemedi.'));
    } finally {
      setConfirmLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-600">
        Yükleniyor…
      </div>
    );
  }

  if (loadError || !partner) {
    return (
      <div className="space-y-4">
        <p className="text-error">{loadError || 'Kayıt bulunamadı.'}</p>
        <Link href="/dashboard/cari/liste" className="font-semibold text-emerald-800 hover:underline">
          Listeye dön
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="rounded-2xl border-slate-200/90 p-6 sm:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
              <Eye className="h-3.5 w-3.5" />
              Cari detay
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-text-heading">{partnerDisplayName(partner)}</h1>
              <p className="mt-1 text-sm text-text-body">
                {partnerTypeLabel[partner.partner_type] ?? partner.partner_type} tipindeki cari kaydinin detaylari.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {roleItems.map((role) => (
                <span
                  key={role}
                  className="rounded-full border border-primary/10 bg-primary-soft/70 px-3 py-1 text-xs font-semibold text-primary"
                >
                  {role}
                </span>
              ))}
              <span
                className={
                  partner.status === 'ACTIVE'
                    ? 'rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800'
                    : 'rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600'
                }
              >
                {statusLabel[partner.status] ?? partner.status}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {canUpdate && (
              <Button type="button" variant="secondary" onClick={() => router.push(`/dashboard/cari/duzenle/${partner.id}`)}>
                <Pencil className="h-4 w-4" />
                Düzenle
              </Button>
            )}
            {canToggleStatus && (
              <Button
                type="button"
                variant={partner.status === 'ACTIVE' ? 'ghost' : 'secondary'}
                onClick={() =>
                  setConfirmState(
                    partner.status === 'ACTIVE'
                      ? {
                          title: 'Cari pasife alınsın mı?',
                          description: 'Kayıt silinmez, sadece pasif duruma geçer. İşlemi onaylıyor musunuz?',
                          confirmLabel: 'Pasife al',
                          tone: 'danger',
                          nextStatus: 'PASSIVE',
                        }
                      : {
                          title: 'Cari aktife alınsın mı?',
                          description: 'Bu kayıt yeniden aktif duruma geçecek. İşlemi onaylıyor musunuz?',
                          confirmLabel: 'Aktife al',
                          tone: 'primary',
                          nextStatus: 'ACTIVE',
                        },
                  )
                }
              >
                {partner.status === 'ACTIVE' ? 'Pasife al' : 'Aktife al'}
              </Button>
            )}
            <Link
              href="/dashboard/cari/liste"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-primary/15 bg-white/80 px-5 text-sm font-medium text-primary shadow-sm transition hover:border-primary/30 hover:bg-primary-soft/80"
            >
              Listeye dön
            </Link>
          </div>
        </div>
      </Card>

      {actionError && (
        <div className="rounded-xl border border-error/20 bg-error/8 px-4 py-3 text-sm text-error">
          {actionError}
        </div>
      )}

      <PartnerCariForm mode="view" partnerId={id} initialPartner={partner} />

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? 'Onayla'}
        tone={confirmState?.tone ?? 'primary'}
        loading={confirmLoading}
        onConfirm={handleConfirmAction}
        onClose={() => {
          if (!confirmLoading) {
            setConfirmState(null);
          }
        }}
      />
    </div>
  );
}
