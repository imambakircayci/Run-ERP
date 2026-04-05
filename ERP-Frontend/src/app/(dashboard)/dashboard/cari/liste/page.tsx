'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Pencil, RefreshCw } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import {
  CARI_STATUS,
  CARI_UPDATE,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getPartners, patchPartner } from '@/features/partners/services/partnerApi';
import {
  partnerDisplayName,
  partnerTypeLabel,
  statusLabel,
} from '@/features/partners/partnerLabels';
import type { PartnerResponse } from '@/types';

type ConfirmState = {
  title: string;
  description: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => Promise<void> | void;
};

export default function CariListePage() {
  const { hasAllPermissions } = usePermissions();
  const [list, setList] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [patchLoading, setPatchLoading] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const canUpdate = hasAllPermissions([CARI_UPDATE]);
  const canToggleStatus = hasAllPermissions([CARI_STATUS]);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getPartners();
      setList(data);
    } catch {
      setList([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  async function handlePassive(id: string) {
    setConfirmState({
      title: 'Cari pasife alınsın mı?',
      description: 'Kayıt silinmez, sadece pasif duruma geçer. İşlemi onaylıyor musunuz?',
      confirmLabel: 'Pasife al',
      tone: 'danger',
      onConfirm: async () => {
        setPatchLoading(id);
        try {
          await patchPartner(id, { status: 'PASSIVE' });
          await fetchList();
        } catch {
          /* interceptor */
        } finally {
          setPatchLoading(null);
        }
      },
    });
  }

  async function handleActivate(id: string) {
    setConfirmState({
      title: 'Cari aktife alınsın mı?',
      description: 'Bu kayıt yeniden aktif duruma geçecek. İşlemi onaylıyor musunuz?',
      confirmLabel: 'Aktife al',
      tone: 'primary',
      onConfirm: async () => {
        setPatchLoading(id);
        try {
          await patchPartner(id, { status: 'ACTIVE' });
          await fetchList();
        } catch {
          /* interceptor */
        } finally {
          setPatchLoading(null);
        }
      },
    });
  }

  async function handleConfirmAction() {
    if (!confirmState) return;
    setConfirmLoading(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } finally {
      setConfirmLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => fetchList()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="border-b border-border px-6 py-4">
          <h2 className="text-lg font-semibold text-text-heading">Partner listesi</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-left text-sm">
            <thead className="border-b border-border bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Kod</th>
                <th className="px-4 py-3 font-semibold">Ünvan / Ad</th>
                <th className="px-4 py-3 font-semibold">Yapı</th>
                <th className="px-4 py-3 font-semibold">Roller</th>
                <th className="px-4 py-3 font-semibold">Durum</th>
                <th className="px-4 py-3 font-semibold">İletişim</th>
                <th className="min-w-[200px] px-4 py-3 font-semibold text-right">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-text-muted">
                    Yükleniyor...
                  </td>
                </tr>
              ) : list.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-text-muted">
                    Henüz partner kaydı yok.
                  </td>
                </tr>
              ) : (
                list.map((row) => (
                  <tr key={row.id} className="border-b border-border/80 hover:bg-slate-50/50">
                    <td className="px-6 py-4 font-mono text-sm font-medium text-text-heading">{row.code}</td>
                    <td className="px-4 py-4 font-medium text-text-heading">{partnerDisplayName(row)}</td>
                    <td className="px-4 py-4 text-text-body">
                      {partnerTypeLabel[row.partner_type] ?? row.partner_type}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-1">
                        {row.roles.is_customer && (
                          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800">
                            Müşteri
                          </span>
                        )}
                        {row.roles.is_supplier && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
                            Satıcı
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={
                          row.status === 'ACTIVE'
                            ? 'rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800'
                            : 'rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600'
                        }
                      >
                        {statusLabel[row.status] ?? row.status}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-text-body">
                      <div className="max-w-[200px] truncate">{row.phone1 || row.email1 || '—'}</div>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {canUpdate && (
                          <Link
                            href={`/dashboard/cari/duzenle/${row.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden />
                            Düzenle
                          </Link>
                        )}
                        {canToggleStatus &&
                          (row.status === 'ACTIVE' ? (
                            <button
                              type="button"
                              onClick={() => handlePassive(row.id)}
                              disabled={patchLoading === row.id}
                              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                            >
                              {patchLoading === row.id ? '…' : 'Pasife al'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleActivate(row.id)}
                              disabled={patchLoading === row.id}
                              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                            >
                              {patchLoading === row.id ? '…' : 'Aktife al'}
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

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
