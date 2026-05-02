'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, FileText, Loader2, Trash2 } from 'lucide-react';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  PROCUREMENT_FATURA_YENI_HREF,
  PROCUREMENT_MAK_LISTE_HREF,
  PROCUREMENT_MAK_YENI_HREF,
} from '@/features/procurement/procurementUi';
import {
  deletePurchaseReceipt,
  getPurchaseReceipt,
  type PurchaseReceiptHeaderResponse,
  type PurchaseReceiptLineResponse,
} from '@/features/procurement/services/procurementApi';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import type { PartnerResponse } from '@/types';

function fmtMoney(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function partnerLabel(partnerId: string | null, suppliers: PartnerResponse[]): string {
  if (!partnerId) return '—';
  const p = suppliers.find((x) => x.id === partnerId);
  if (!p) return partnerId.slice(0, 8);
  return `${p.code} — ${p.legal_name || p.search_name || p.id}`;
}

function receiptTotalsFromLines(lines: PurchaseReceiptLineResponse[] | undefined): {
  net: number;
  vat: number;
  otv: number;
  gross: number;
} {
  let net = 0;
  let vat = 0;
  let otv = 0;
  for (const line of lines ?? []) {
    const qty = Number(line.quantity) || 0;
    const price = Number(line.unit_price) || 0;
    const vatPct = Number(line.vat_rate_percent) || 0;
    const otvPct = Number(line.additional_tax_rate_percent) || 0;
    const lineNet = qty * price;
    net += lineNet;
    vat += lineNet * (vatPct / 100);
    otv += lineNet * (otvPct / 100);
  }
  return { net, vat, otv, gross: net + vat + otv };
}

function receiptStatusLabel(status: string): string {
  const s = (status ?? '').toLowerCase();
  if (s === 'posted') return 'Kesinleşmiş';
  if (s === 'draft') return 'Mal kabul açık';
  return status || '—';
}

function faturaOlusturHref(receiptId: string): string {
  const p = new URLSearchParams();
  p.set('mak', receiptId);
  return `${PROCUREMENT_FATURA_YENI_HREF}?${p.toString()}`;
}

function supplierPurchaseInvoiceRegistered(r: PurchaseReceiptHeaderResponse): boolean {
  return Boolean(String(r.supplier_purchase_invoice_no ?? '').trim());
}

function canShowFaturaEntryLink(r: PurchaseReceiptHeaderResponse): boolean {
  return String(r.status ?? '').toLowerCase() === 'posted' && !supplierPurchaseInvoiceRegistered(r);
}

function canDeletePostedMak(r: PurchaseReceiptHeaderResponse): boolean {
  if (String(r.status ?? '').toLowerCase() !== 'posted') return false;
  return !String(r.supplier_purchase_invoice_no ?? '').trim();
}

const MAK_DELETE_CONFIRM_MESSAGE =
  'Bu işlem geri alınamaz. Belge kaldırıldığında sistem şunları günceller:\n\n' +
  '• Stok 102 giriş hareketi geri alınır\n' +
  '• Sipariş teslim miktarları düzeltilir\n' +
  '• Malzeme birim fiyat geçmişi ilgili kayıtlarda güncellenir';

export function MalKabulReceiptDetailView({ receiptId }: { receiptId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [receipt, setReceipt] = useState<PurchaseReceiptHeaderResponse | null>(null);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [row, sup] = await Promise.all([getPurchaseReceipt(receiptId), getSuppliers()]);
      setReceipt(row);
      setSuppliers(sup ?? []);
    } catch (e) {
      setLoadError(getAxiosErrorMessage(e as AxiosError));
      setReceipt(null);
    } finally {
      setLoading(false);
    }
  }, [receiptId]);

  useEffect(() => {
    void load();
  }, [load]);

  const runDeletePostedMak = useCallback(async () => {
    if (!receipt || !canDeletePostedMak(receipt)) return;
    setDeleting(true);
    setActionError('');
    try {
      await deletePurchaseReceipt(receipt.id);
      setDeleteDialogOpen(false);
      router.push(PROCUREMENT_MAK_LISTE_HREF);
    } catch (e) {
      setActionError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setDeleting(false);
    }
  }, [receipt, router]);

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-3)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
        Mal kabul belgesi yüklenmektedir…
      </div>
    );
  }

  if (loadError || !receipt) {
    return (
      <div className="pr-page max-w-full pb-6">
        <ProcurementErrorDialog
          open
          message={loadError || 'Kayıt bulunamadı.'}
          onClose={() => router.push(PROCUREMENT_MAK_LISTE_HREF)}
        />
        <Link href={PROCUREMENT_MAK_LISTE_HREF} className="mt-4 inline-flex text-sm font-medium text-[var(--pr-blue)] hover:underline">
          ← Mal kabul listesine dön
        </Link>
      </div>
    );
  }

  const t = receiptTotalsFromLines(receipt.lines);
  const docLabel = receipt.document_no?.trim() || receipt.id.slice(0, 8);

  return (
    <div className="pr-page max-w-full pb-6">
      <div className="pr-page-hd">
        <div className="min-w-0 flex-1">
          <div className="pr-page-eyebrow">Satın alma</div>
          <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
            Mal kabul görüntüleme
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--pr-ink-3)]">
            Belge salt okunurdur; yeni giriş veya düzeltme için mal kabul akışını kullanın.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canShowFaturaEntryLink(receipt) ? (
            <Link
              href={faturaOlusturHref(receipt.id)}
              className="pr-row-po-create"
              title="Satın alma faturası ekranını aç"
              aria-label="Fatura — satın alma faturası ekranı"
            >
              <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
              Fatura
            </Link>
          ) : null}
          {canDeletePostedMak(receipt) ? (
            <button
            type="button"
            className="pr-btn pr-btn-outline pr-btn-sm border-rose-200 text-rose-800 hover:border-rose-300 hover:bg-rose-50"
            onClick={() => setDeleteDialogOpen(true)}
            disabled={deleting}
            >
              {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              Belgeyi kaldır
            </button>
          ) : null}
          <Link href={PROCUREMENT_MAK_LISTE_HREF} className="pr-btn pr-btn-ghost pr-btn-sm gap-1">
            <ArrowLeft className="h-3.5 w-3.5" />
            Listeye dön
          </Link>
        </div>
      </div>

      <div className="pr-card mb-4">
        <div className="pr-card-hd">
          <div className="pr-card-title">Üst bilgiler</div>
          <span className="pr-card-hint pr-mono">{docLabel}</span>
        </div>
        <div className="pr-card-body grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Tarih</span>
            <p className="font-medium text-[var(--pr-ink)]">{receipt.receipt_date?.slice(0, 10) ?? '—'}</p>
          </div>
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Durum</span>
            <p className="font-medium text-[var(--pr-ink)]">{receiptStatusLabel(receipt.status)}</p>
          </div>
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Tedarikçi</span>
            <p className="font-medium text-[var(--pr-ink)]">{partnerLabel(receipt.partner_id, suppliers)}</p>
          </div>
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Para birimi</span>
            <p className="font-medium text-[var(--pr-ink)]">{receipt.currency_code}</p>
          </div>
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Depo</span>
            <p className="pr-mono text-[var(--pr-ink-2)]">{receipt.warehouse_id ? `${receipt.warehouse_id.slice(0, 8)}…` : '—'}</p>
          </div>
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Referans</span>
            <p className="pr-mono text-[var(--pr-ink-2)]">{receipt.reference_no ?? '—'}</p>
          </div>
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Kesinleşme</span>
            <p className="pr-mono text-[12px] text-[var(--pr-ink-2)]">{receipt.posted_at?.slice(0, 19)?.replace('T', ' ') ?? '—'}</p>
          </div>
          <div className="sm:col-span-2">
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--pr-ink-3)]">Tutarlar</span>
            <p className="mt-0.5 tabular-nums text-[var(--pr-ink)]">
              Net {fmtMoney(t.net)} · KDV {fmtMoney(t.vat)} · ÖTV {fmtMoney(t.otv)} ·{' '}
              <span className="font-semibold text-[var(--pr-blue)]">Toplam {fmtMoney(t.gross)}</span>
            </p>
          </div>
        </div>
      </div>

      <div className="pr-card">
        <div className="pr-card-hd">
          <div className="pr-card-title">Mal kabul satırları</div>
          <span className="pr-card-hint">{(receipt.lines ?? []).length} satır</span>
        </div>
        <div className="pr-card-body p-0">
          <div className="pr-tbl-wrap border-0 shadow-none">
            <div className="pr-tbl-scroll">
              <table className="pr-tbl">
                <thead>
                  <tr>
                    <th>Satır</th>
                    <th>Malzeme</th>
                    <th className="text-right">Miktar</th>
                    <th className="text-right">Birim fiyat</th>
                    <th className="text-right">Satır tutarı</th>
                    <th>KDV %</th>
                    <th>Sipariş satırı</th>
                  </tr>
                </thead>
                <tbody>
                  {(receipt.lines ?? []).map((l) => {
                    const qty = Number(l.quantity) || 0;
                    const price = Number(l.unit_price) || 0;
                    const lineAmt = Number(l.line_amount) || qty * price;
                    return (
                      <tr key={l.id}>
                        <td className="tabular-nums font-medium">{l.line_no}</td>
                        <td className="pr-mono text-[12px] text-[var(--pr-ink-2)]">{l.material_id.slice(0, 8)}…</td>
                        <td className="pr-mono text-right tabular-nums">{qty.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}</td>
                        <td className="pr-mono text-right tabular-nums">{fmtMoney(price)}</td>
                        <td className="pr-mono text-right tabular-nums font-medium">{fmtMoney(lineAmt)}</td>
                        <td className="tabular-nums text-[12px]">{l.vat_rate_percent}%</td>
                        <td>
                          {l.purchase_order_line_id ? (
                            <Link
                              href={`${PROCUREMENT_MAK_YENI_HREF}?pol=${encodeURIComponent(l.purchase_order_line_id)}`}
                              className="text-[var(--pr-blue)] underline-offset-2 hover:underline"
                              title={l.purchase_order_line_id}
                            >
                              Bağlı sipariş satırı
                            </Link>
                          ) : (
                            <span className="text-[11px] text-[var(--pr-ink-3)]">—</span>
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

      <ProcurementErrorDialog
        open={Boolean(actionError)}
        message={actionError}
        onClose={() => setActionError('')}
      />
      <ProcurementConfirmDialog
        open={deleteDialogOpen}
        tone="danger"
        badge="Mal kabul"
        title={`«${docLabel}» belgesini kaldırın`}
        message={MAK_DELETE_CONFIRM_MESSAGE}
        cancelLabel="Vazgeç"
        confirmLabel="Belgeyi kaldır"
        closeOnBackdrop={!deleting}
        confirmLoading={deleting}
        onCancel={() => {
          if (deleting) return;
          setDeleteDialogOpen(false);
        }}
        onConfirm={() => void runDeletePostedMak()}
      />
    </div>
  );
}
