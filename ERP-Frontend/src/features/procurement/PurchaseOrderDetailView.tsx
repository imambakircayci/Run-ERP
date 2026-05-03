'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2 } from 'lucide-react';
import {
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_LISTE_HREF,
  PROCUREMENT_TALEP_YENI_HREF,
  sasStatusLabel,
} from '@/features/procurement/procurementUi';
import { getPurchaseOrder, type PurchaseOrderHeaderResponse } from '@/features/procurement/services/procurementApi';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

function satFallbackNo(id: string): string {
  return `SAT-${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

export function PurchaseOrderDetailView({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<PurchaseOrderHeaderResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const row = await getPurchaseOrder(orderId);
      setOrder(row);
    } catch (e) {
      setError(getAxiosErrorMessage(e as AxiosError));
      setOrder(null);
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-3)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
        Sipariş yüklenmektedir…
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="pr-page max-w-full pb-6">
        <ProcurementErrorDialog
          open
          message={error || 'Kayıt bulunamadı.'}
          onClose={() => router.push(PROCUREMENT_SIPARIS_LISTE_HREF)}
        />
        <Link href={PROCUREMENT_SIPARIS_LISTE_HREF} className="mt-4 inline-flex text-sm font-medium text-[var(--pr-blue)] hover:underline">
          ← Sipariş listesine dön
        </Link>
      </div>
    );
  }

  return (
    <div className="pr-page max-w-full pb-6">
      <div className="pr-page-hd">
        <div className="min-w-0 flex-1">
          <div className="pr-page-eyebrow">Satın alma</div>
          <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
            Sipariş görüntüleme
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--pr-ink-3)]">
            Belge salt okunurdur. Silmek veya yeni kayıt için{' '}
            <Link href={PROCUREMENT_SIPARIS_LISTE_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
              sipariş listesi
            </Link>
            üzerinden işlem yapın.
          </p>
        </div>
        <Link href={PROCUREMENT_SIPARIS_LISTE_HREF} className="pr-btn pr-btn-ghost pr-btn-sm gap-1">
          <ArrowLeft className="h-3.5 w-3.5" />
          Listeye dön
        </Link>
      </div>

      <div className="pr-card mb-4">
        <div className="pr-card-hd">
          <div className="pr-card-title">Üst bilgiler</div>
          <span className="pr-card-hint pr-mono">{order.document_no ?? order.id.slice(0, 8)}</span>
        </div>
        <div className="pr-card-body grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Tarih</span>
            <p className="font-medium text-[var(--pr-ink)]">{order.order_date}</p>
          </div>
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Durum</span>
            <p className="font-medium text-[var(--pr-ink)]">{sasStatusLabel(order.status)}</p>
          </div>
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Para birimi</span>
            <p className="font-medium text-[var(--pr-ink)]">{order.currency_code}</p>
          </div>
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Referans</span>
            <p className="pr-mono text-[var(--pr-ink-2)]">{order.reference_no ?? '—'}</p>
          </div>
          <div className="sm:col-span-2">
            <span
              className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]"
              title="Bir önceki adım: talep (SAT)"
            >
              Talep
            </span>
            <p className="mt-0.5">
              {order.purchase_requisition_id ? (
                <Link
                  href={`${PROCUREMENT_TALEP_YENI_HREF}?id=${encodeURIComponent(order.purchase_requisition_id)}`}
                  className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                >
                  {order.purchase_requisition_document_no?.trim() || satFallbackNo(order.purchase_requisition_id)}
                </Link>
              ) : (
                '—'
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="pr-card">
        <div className="pr-card-hd">
          <div className="pr-card-title">Sipariş satırları</div>
          <span className="pr-card-hint">Mal kabul için satır bağlantısı</span>
        </div>
        <div className="pr-card-body p-0">
          <div className="pr-tbl-wrap border-0 shadow-none">
            <div className="pr-tbl-scroll">
              <table className="pr-tbl">
                <thead>
                  <tr>
                    <th>Satır</th>
                    <th>Malzeme</th>
                    <th className="text-right">Sipariş</th>
                    <th className="text-right">Teslim</th>
                    <th className="text-right">Kalan</th>
                    <th>Mal kabul</th>
                  </tr>
                </thead>
                <tbody>
                  {(order.lines ?? []).map((l) => {
                    const ord = Number(l.ordered_quantity);
                    const rec = Number(l.received_quantity);
                    const rem = ord - rec;
                    const openQty = rem > 1e-9;
                    return (
                      <tr key={l.id}>
                        <td className="tabular-nums font-medium">{l.line_no}</td>
                        <td className="pr-mono text-[12px] text-[var(--pr-ink-2)]">{l.material_id.slice(0, 8)}…</td>
                        <td className="pr-mono text-right tabular-nums">{ord.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}</td>
                        <td className="pr-mono text-right tabular-nums">{rec.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}</td>
                        <td className="pr-mono text-right tabular-nums font-medium text-[var(--pr-ink)]">
                          {rem.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}
                        </td>
                        <td>
                          {openQty ? (
                            <Link
                              href={`${PROCUREMENT_MAK_YENI_HREF}?pol=${encodeURIComponent(l.id)}`}
                              className="text-[var(--pr-blue)] underline-offset-2 hover:underline"
                              title={`Bu bağlantı yeni mal kabul belgesini seçilen sipariş satırına bağlar.`}
                            >
                              Yeni mal kabul belgesi
                            </Link>
                          ) : (
                            <span className="text-[11px] text-[var(--pr-ink-3)]">Tamamlandı</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
