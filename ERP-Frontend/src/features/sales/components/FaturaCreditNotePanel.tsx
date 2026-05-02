'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, RotateCcw, Trash2, Zap } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import {
  createReturnOrderDraft,
  getInvoiceReturnableLines,
  getSalesInvoice,
  getSalesOrder,
  listSalesInvoices,
  sendSalesInvoiceEInvoice,
  type SalesInvoiceHeaderResponse,
  type SalesInvoiceListItem,
  type SalesInvoiceReturnableLine,
} from '@/features/sales/services/salesApi';
import {
  createSalesCreditNoteDraft,
  postSalesCreditNote,
  updateSalesCreditNoteDraft,
} from '@/features/sales/services/salesReturnInvoiceApi';
import {
  applyLineDiscounts,
  lineGrossExVat,
  lineOtvAmount,
  lineVatAmount,
} from '@/features/sales/utils/salesTotals';
import { canSendSalesInvoiceEInvoice, isSalesInvoiceEInvoiceLocked } from '@/features/sales/utils/salesInvoiceEInvoice';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

type EditableLine = SalesInvoiceReturnableLine & { removed: boolean; returnQty: string };

function num(s: string): number {
  const n = Number(String(s ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function mergeCreditQuery(params: {
  sourceInvoiceId: string;
  creditNoteId: string;
  returnOrderId: string;
  returnTo: string;
}): string {
  if (params.returnOrderId.trim()) {
    const qs = new URLSearchParams();
    qs.set('creditFlow', '1');
    qs.set('orderId', params.returnOrderId.trim());
    if (params.sourceInvoiceId) qs.set('sourceInvoiceId', params.sourceInvoiceId);
    if (params.creditNoteId) qs.set('creditNoteId', params.creditNoteId);
    if (params.returnTo) qs.set('returnTo', params.returnTo);
    return qs.toString();
  }
  const qs = new URLSearchParams();
  if (params.sourceInvoiceId) qs.set('sourceInvoiceId', params.sourceInvoiceId);
  if (params.creditNoteId) qs.set('creditNoteId', params.creditNoteId);
  if (params.returnOrderId) qs.set('returnOrderId', params.returnOrderId);
  if (params.returnTo) qs.set('returnTo', params.returnTo);
  return qs.toString();
}

export type FaturaCreditNotePanelProps = {
  initialSourceInvoiceId: string;
  initialCreditNoteId: string;
  returnOrderId: string;
  returnTo: string;
  /** Ana fatura sayfasında gösterilirken SalesWorkspaceShell kullanılmaz */
  embedded?: boolean;
};

export function FaturaCreditNotePanel({
  initialSourceInvoiceId,
  initialCreditNoteId,
  returnOrderId,
  returnTo,
  embedded = false,
}: FaturaCreditNotePanelProps) {
  const router = useRouter();
  const backListHref = returnTo.startsWith('/') ? returnTo : '/dashboard/sales/teklif-listesi?tab=invoice';

  const selfHref = useMemo(() => {
    const q = mergeCreditQuery({
      sourceInvoiceId: initialSourceInvoiceId,
      creditNoteId: initialCreditNoteId,
      returnOrderId,
      returnTo,
    });
    return q ? `/dashboard/sales/fatura?${q}` : '/dashboard/sales/fatura';
  }, [initialSourceInvoiceId, initialCreditNoteId, returnOrderId, returnTo]);

  const [pickLoading, setPickLoading] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const [postedInvoices, setPostedInvoices] = useState<SalesInvoiceListItem[]>([]);
  const [pickQuery, setPickQuery] = useState('');

  const [sourceInvoiceId, setSourceInvoiceId] = useState(initialSourceInvoiceId);
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [returnReason, setReturnReason] = useState('');
  const [linesLoading, setLinesLoading] = useState(false);
  const [linesError, setLinesError] = useState<string | null>(null);
  const [rows, setRows] = useState<EditableLine[]>([]);
  const [draftId, setDraftId] = useState(initialCreditNoteId);
  const [postedHeader, setPostedHeader] = useState<SalesInvoiceHeaderResponse | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [eInvoiceBusy, setEInvoiceBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sourceHasSalesOrder, setSourceHasSalesOrder] = useState(Boolean(returnOrderId.trim()));

  /** RETURN siparişi bu panelde değil; ana faturada iade siparişi kabuğuna yönlendir. */
  useEffect(() => {
    const rid = returnOrderId.trim();
    if (!rid) return;
    let cancelled = false;
    void (async () => {
      try {
        const ord = await getSalesOrder(rid);
        if (cancelled) return;
        if ((ord.order_kind ?? '').toUpperCase() !== 'RETURN') return;
        const qs = new URLSearchParams();
        qs.set('creditFlow', '1');
        qs.set('orderId', rid);
        if (initialSourceInvoiceId.trim()) qs.set('sourceInvoiceId', initialSourceInvoiceId.trim());
        if (initialCreditNoteId.trim()) qs.set('creditNoteId', initialCreditNoteId.trim());
        if (returnTo.trim()) qs.set('returnTo', returnTo.trim());
        router.replace(qs.toString() ? `/dashboard/sales/fatura?${qs.toString()}` : '/dashboard/sales/fatura');
      } catch {
        /* geçersiz id veya ağ */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [returnOrderId, initialSourceInvoiceId, initialCreditNoteId, returnTo, router]);

  const loadPostedList = useCallback(async () => {
    setPickLoading(true);
    setPickError(null);
    try {
      const data = await listSalesInvoices({
        status: 'POSTED',
        invoice_kind: 'STANDARD',
        limit: 200,
        ...(returnOrderId ? { sales_order_id: returnOrderId } : {}),
      });
      setPostedInvoices(data);
    } catch (e) {
      setPickError(getAxiosErrorMessage(e, 'Fatura listesi alınamadı.'));
    } finally {
      setPickLoading(false);
    }
  }, [returnOrderId]);

  useEffect(() => {
    void loadPostedList();
  }, [loadPostedList]);

  useEffect(() => {
    if (!initialSourceInvoiceId || initialCreditNoteId) return;
    let cancelled = false;
    void getSalesInvoice(initialSourceInvoiceId)
      .then((inv) => {
        if (!cancelled) setSourceHasSalesOrder(Boolean(inv.sales_order_id));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialSourceInvoiceId, initialCreditNoteId]);

  useEffect(() => {
    setSourceInvoiceId(initialSourceInvoiceId);
  }, [initialSourceInvoiceId]);

  useEffect(() => {
    setDraftId(initialCreditNoteId);
  }, [initialCreditNoteId]);

  const loadReturnable = useCallback(async (invId: string, existingDraft?: string) => {
    if (!invId) return;
    setLinesLoading(true);
    setLinesError(null);
    setPostedHeader(null);
    try {
      const raw = await getInvoiceReturnableLines(invId);
      setRows(
        raw.map((r) => ({
          ...r,
          removed: false,
          returnQty: String(r.max_returnable || '0'),
        })),
      );
      try {
        const srcHdr = await getSalesInvoice(invId);
        setSourceHasSalesOrder(Boolean(srcHdr.sales_order_id));
      } catch {
        /* ignore */
      }
      if (existingDraft) setDraftId(existingDraft);
      else setDraftId('');
    } catch (e) {
      setLinesError(getAxiosErrorMessage(e, 'İade edilebilir satırlar yüklenemedi.'));
      setRows([]);
    } finally {
      setLinesLoading(false);
    }
  }, []);

  const loadPostedCredit = useCallback(async (cnId: string) => {
    if (!cnId) return;
    setLinesLoading(true);
    setLinesError(null);
    try {
      const inv = await getSalesInvoice(cnId);
      if (String(inv.invoice_kind ?? '').toUpperCase() !== 'CREDIT_NOTE') {
        setLinesError('Belge iade faturası değil.');
        setPostedHeader(null);
        return;
      }
      const st = String(inv.status ?? '').toUpperCase();
      if (st === 'POSTED') {
        setPostedHeader(inv);
        setDraftId(cnId);
        if (inv.source_invoice_id) setSourceInvoiceId(inv.source_invoice_id);
        setRows([]);
        return;
      }
      if (st === 'DRAFT' && inv.source_invoice_id) {
        setPostedHeader(null);
        const raw = await getInvoiceReturnableLines(inv.source_invoice_id);
        const bySrc = new Map<string, number>();
        for (const ln of inv.lines ?? []) {
          if (ln.source_invoice_line_id) {
            bySrc.set(ln.source_invoice_line_id, num(ln.quantity));
          }
        }
        setRows(
          raw.map((r) => {
            const dq = bySrc.get(r.source_invoice_line_id);
            return {
              ...r,
              removed: false,
              returnQty: String(dq != null && dq > 0 ? dq : r.max_returnable || '0'),
            };
          }),
        );
        setDraftId(inv.id);
        setSourceInvoiceId(inv.source_invoice_id);
        if (inv.invoice_date)         setInvoiceDate(String(inv.invoice_date).slice(0, 10));
        setReturnReason(inv.return_reason ?? '');
        if (inv.source_invoice_id) {
          try {
            const srcHdr = await getSalesInvoice(inv.source_invoice_id);
            setSourceHasSalesOrder(Boolean(srcHdr.sales_order_id));
          } catch {
            /* ignore */
          }
        }
        return;
      }
      setLinesError('İade faturası durumu bu ekranda desteklenmiyor.');
    } catch (e) {
      setLinesError(getAxiosErrorMessage(e, 'İade faturası yüklenemedi.'));
    } finally {
      setLinesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialCreditNoteId) {
      void loadPostedCredit(initialCreditNoteId);
    } else if (initialSourceInvoiceId) {
      void loadReturnable(initialSourceInvoiceId);
    }
  }, [initialCreditNoteId, initialSourceInvoiceId, loadPostedCredit, loadReturnable]);

  const syncUrl = useCallback(
    (next: { sourceInvoiceId: string; creditNoteId: string }) => {
      const q = mergeCreditQuery({
        sourceInvoiceId: next.sourceInvoiceId,
        creditNoteId: next.creditNoteId,
        returnOrderId,
        returnTo,
      });
      router.replace(q ? `/dashboard/sales/fatura?${q}` : '/dashboard/sales/fatura');
    },
    [router, returnOrderId, returnTo],
  );

  const filteredPick = useMemo(() => {
    const q = pickQuery.trim().toLowerCase();
    if (!q) return postedInvoices;
    return postedInvoices.filter((x) => {
      const hay = `${x.document_no ?? ''} ${x.order_document_no ?? ''} ${x.id}`.toLowerCase();
      return hay.includes(q);
    });
  }, [postedInvoices, pickQuery]);

  const totals = useMemo(() => {
    let subtotal = 0;
    let discount = 0;
    let net = 0;
    let otv = 0;
    let vat = 0;
    let grand = 0;
    let n = 0;
    for (const li of rows) {
      if (li.removed) continue;
      const q = num(li.returnQty);
      const cap = num(li.max_returnable);
      const qq = Math.min(Math.max(q, 0), cap);
      if (qq <= 0) continue;
      const up = num(li.unit_price ?? '0');
      const dp = li.line_discount_percent != null && li.line_discount_percent !== '' ? num(li.line_discount_percent) : null;
      const da = li.line_discount_amount != null && li.line_discount_amount !== '' ? num(li.line_discount_amount) : null;
      const vr = num(li.vat_rate ?? '0');
      const or = num(li.otv_rate ?? '0');
      const gross = lineGrossExVat(qq, up);
      const netAfter = applyLineDiscounts(gross, dp, da);
      const otvA = lineOtvAmount(netAfter, or);
      const vatA = lineVatAmount(netAfter + otvA, vr);
      subtotal += gross;
      discount += gross - netAfter;
      net += netAfter;
      otv += otvA;
      vat += vatA;
      grand += netAfter + otvA + vatA;
      n += 1;
    }
    return { subtotal, discount, net, otv, vat, grand, n };
  }, [rows]);

  const onSaveDraft = async () => {
    if (!sourceInvoiceId) {
      setToast('Kaynak fatura seçin.');
      return;
    }
    const payloadLines = rows
      .filter((r) => !r.removed && num(r.returnQty) > 0)
      .map((r) => ({
        source_invoice_line_id: r.source_invoice_line_id,
        quantity: Math.min(num(r.returnQty), num(r.max_returnable)),
      }));
    if (!payloadLines.length) {
      setToast('En az bir satırda pozitif iade miktarı girin.');
      return;
    }
    setActionBusy(true);
    setToast(null);
    try {
      if (draftId) {
        await updateSalesCreditNoteDraft(draftId, {
          invoice_date: invoiceDate,
          return_reason: returnReason || null,
          lines: payloadLines,
        });
        setToast('Taslak güncellendi.');
      } else {
        const cn = await createSalesCreditNoteDraft({
          source_invoice_id: sourceInvoiceId,
          invoice_date: invoiceDate,
          return_reason: returnReason || null,
          lines: payloadLines,
          ...(returnOrderId ? { return_order_id: returnOrderId } : {}),
        });
        setDraftId(cn.id);
        syncUrl({ sourceInvoiceId, creditNoteId: cn.id });
        setToast('İade faturası taslağı oluşturuldu.');
      }
    } catch (e) {
      setToast(getAxiosErrorMessage(e, 'Taslak kaydı başarısız.'));
    } finally {
      setActionBusy(false);
    }
  };

  const onPost = async () => {
    setActionBusy(true);
    setToast(null);
    try {
      let id = draftId;
      if (!id) {
        if (!sourceInvoiceId) {
          setToast('Kaynak fatura seçin.');
          return;
        }
        const payloadLines = rows
          .filter((r) => !r.removed && num(r.returnQty) > 0)
          .map((r) => ({
            source_invoice_line_id: r.source_invoice_line_id,
            quantity: Math.min(num(r.returnQty), num(r.max_returnable)),
          }));
        if (!payloadLines.length) {
          setToast('En az bir satırda pozitif iade miktarı girin.');
          return;
        }
        const cn = await createSalesCreditNoteDraft({
          source_invoice_id: sourceInvoiceId,
          invoice_date: invoiceDate,
          return_reason: returnReason || null,
          lines: payloadLines,
          ...(returnOrderId ? { return_order_id: returnOrderId } : {}),
        });
        id = cn.id;
        setDraftId(cn.id);
        syncUrl({ sourceInvoiceId, creditNoteId: cn.id });
      }
      await postSalesCreditNote(id);
      setToast('İade faturası onaylandı.');
      if (returnOrderId.trim()) {
        const q = new URLSearchParams();
        q.set('creditFlow', '1');
        q.set('orderId', returnOrderId.trim());
        if (returnTo.trim()) q.set('returnTo', returnTo.trim());
        router.push(q.toString() ? `/dashboard/sales/fatura?${q.toString()}` : '/dashboard/sales/fatura');
      } else {
        router.push(backListHref);
      }
    } catch (e) {
      setToast(getAxiosErrorMessage(e, 'Onay başarısız.'));
    } finally {
      setActionBusy(false);
    }
  };

  const onReturnOrder = async () => {
    if (!sourceInvoiceId) {
      setToast('Kaynak fatura seçin.');
      return;
    }
    setActionBusy(true);
    setToast(null);
    try {
      const ord = await createReturnOrderDraft({ source_invoice_id: sourceInvoiceId });
      router.push(`/dashboard/sales/siparis?id=${encodeURIComponent(ord.id)}`);
    } catch (e) {
      setToast(getAxiosErrorMessage(e, 'İade siparişi oluşturulamadı.'));
    } finally {
      setActionBusy(false);
    }
  };

  const onSendEInvoice = async () => {
    if (!postedHeader?.id) return;
    setEInvoiceBusy(true);
    setToast(null);
    try {
      await sendSalesInvoiceEInvoice(postedHeader.id);
      const inv = await getSalesInvoice(postedHeader.id);
      setPostedHeader(inv);
      setToast('e-Fatura gönderim kaydı oluşturuldu.');
    } catch (e) {
      setToast(getAxiosErrorMessage(e, 'e-Fatura kaydı başarısız.'));
    } finally {
      setEInvoiceBusy(false);
    }
  };

  const viewPosted = postedHeader && String(postedHeader.status).toUpperCase() === 'POSTED';
  const showEditor = !viewPosted;

  const inner = (
        <div className="mx-auto max-w-6xl space-y-6 px-3 pb-16 sm:px-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              {!embedded ? (
              <Link
                href={backListHref}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-white text-text-body shadow-sm transition hover:bg-primary-soft hover:text-primary"
                aria-label="Geri"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              ) : null}
              {!embedded ? (
              <div>
                <h1 className="text-2xl font-semibold text-text-heading">İade faturası</h1>
                <p className="mt-1 max-w-2xl text-sm text-text-muted">
                  Kaynak olarak yalnızca kayıtlı (POSTED) normal faturalar seçilir; miktar üst sınırı sunucuda denetlenir.
                </p>
              </div>
              ) : (
              <p className="max-w-2xl text-sm text-text-muted">
                Kaynak olarak yalnızca kayıtlı (POSTED) normal faturalar seçilir; miktar üst sınırı sunucuda denetlenir.
              </p>
              )}
            </div>
            {viewPosted && postedHeader && canSendSalesInvoiceEInvoice(postedHeader) ? (
              <Button
                type="button"
                variant="secondary"
                className="rounded-xl"
                disabled={eInvoiceBusy}
                onClick={() => void onSendEInvoice()}
              >
                {eInvoiceBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Zap className="mr-2 h-4 w-4" />}
                e-Fatura gönder
              </Button>
            ) : null}
          </div>

          {viewPosted && postedHeader && isSalesInvoiceEInvoiceLocked(postedHeader) ? (
            <p className="text-xs text-text-muted">
              e-Fatura: {postedHeader.e_invoice_status ?? '—'} {postedHeader.e_invoice_uuid ? `· ${postedHeader.e_invoice_uuid}` : ''}
            </p>
          ) : null}

          {viewPosted && postedHeader ? (
            <Card className="rounded-2xl border-border p-4 shadow-sm">
              <h2 className="text-sm font-bold text-text-heading">Kayıtlı iade faturası</h2>
              <p className="mt-2 font-mono text-sm text-text-body">{postedHeader.document_no ?? postedHeader.id}</p>
              <p className="mt-1 text-xs text-text-muted">{postedHeader.invoice_date}</p>
            </Card>
          ) : null}

          {(Boolean(returnOrderId.trim()) || sourceHasSalesOrder) && !viewPosted ? (
            <Card className="rounded-2xl border border-teal-200/90 bg-gradient-to-br from-teal-50/90 to-white p-4 shadow-sm">
              <h2 className="text-sm font-bold text-text-heading">İade siparişi (siparişe bağlı faturalar)</h2>
              <p className="mt-1 text-xs text-text-muted">
                Kaynak fatura bir satış siparişine bağlıysa, teslimat akışı için buradan iade siparişi taslağı açabilirsiniz.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-teal-100/80 pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-xl"
                  disabled={actionBusy || !sourceInvoiceId}
                  onClick={() => void onReturnOrder()}
                >
                  <RotateCcw className="h-4 w-4" />
                  İade siparişi taslağı
                </Button>
                {!sourceInvoiceId ? (
                  <span className="text-[11px] text-amber-800">Önce kaynak fatura seçin.</span>
                ) : null}
              </div>
            </Card>
          ) : !viewPosted ? (
            <p className="text-xs text-text-muted">
              Serbest satış faturası: doğrudan iade faturası düzenlenir; iade siparişi oluşturulmaz.
            </p>
          ) : null}

          {toast ? (
            <p className="rounded-xl border border-border bg-slate-50 px-4 py-3 text-sm text-text-body">{toast}</p>
          ) : null}

          {showEditor ? (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <Card className="rounded-2xl border-border p-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                    <h2 className="text-sm font-bold text-text-heading">1. Kaynak fatura</h2>
                    <Button type="button" variant="ghost" className="text-xs" disabled={pickLoading} onClick={() => void loadPostedList()}>
                      {pickLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Yenile'}
                    </Button>
                  </div>
                  {pickError ? <p className="mt-2 text-xs text-rose-700">{pickError}</p> : null}
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <Link
                      href={`/dashboard/sales/teklif-listesi?tab=invoice&pickReturnTarget=invoice&returnTo=${encodeURIComponent(selfHref)}`}
                      className="font-semibold text-primary underline"
                    >
                      Belge listesinde ara
                    </Link>
                  </div>
                  <div className="mt-3 space-y-2">
                    <Input
                      className="rounded-xl"
                      placeholder="Belge no veya UUID ile süz…"
                      value={pickQuery}
                      onChange={(e) => setPickQuery(e.target.value)}
                    />
                    <div className="max-h-56 overflow-y-auto rounded-xl border border-border">
                      {filteredPick.length === 0 ? (
                        <p className="p-4 text-center text-xs text-text-muted">Kayıt yok.</p>
                      ) : (
                        <ul className="divide-y divide-border">
                          {filteredPick.map((inv) => (
                            <li key={inv.id}>
                              <button
                                type="button"
                                className={cn(
                                  'flex w-full flex-col items-start gap-0.5 px-3 py-2.5 text-left text-sm transition hover:bg-primary-soft/40',
                                  sourceInvoiceId === inv.id && 'bg-primary-soft/60',
                                )}
                                onClick={() => {
                                  setSourceInvoiceId(inv.id);
                                  setSourceHasSalesOrder(Boolean(inv.sales_order_id));
                                  void loadReturnable(inv.id);
                                  syncUrl({ sourceInvoiceId: inv.id, creditNoteId: '' });
                                }}
                              >
                                <span className="font-mono font-semibold text-text-heading">
                                  {inv.document_no?.trim() ? inv.document_no : inv.id.slice(0, 8)}
                                </span>
                                <span className="text-xs text-text-muted">
                                  {inv.invoice_date} · {inv.order_document_no?.trim() ? `Sip: ${inv.order_document_no}` : 'Serbest'}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </Card>

                <Card className="rounded-2xl border-border p-4 shadow-sm">
                  <h2 className="border-b border-border pb-3 text-sm font-bold text-text-heading">2. İade başlığı</h2>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-medium text-text-muted">
                      İade tarihi
                      <Input type="date" className="mt-1 rounded-xl" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
                    </label>
                    <label className="text-xs font-medium text-text-muted sm:col-span-2">
                      İade nedeni (isteğe bağlı)
                      <Input className="mt-1 rounded-xl" value={returnReason} onChange={(e) => setReturnReason(e.target.value)} />
                    </label>
                  </div>
                  {draftId ? (
                    <p className="mt-3 text-xs text-text-muted">
                      Taslak: <span className="font-mono text-text-body">{draftId}</span>
                    </p>
                  ) : null}
                </Card>
              </div>

              <Card className="rounded-2xl border-border p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <h2 className="text-sm font-bold text-text-heading">3. Satırlar</h2>
                  {linesLoading ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : null}
                </div>
                {linesError ? <p className="mt-2 text-xs text-rose-700">{linesError}</p> : null}
                {!sourceInvoiceId ? (
                  <p className="mt-6 text-center text-sm text-text-muted">Önce kaynak fatura seçin.</p>
                ) : rows.length === 0 && !linesLoading ? (
                  <p className="mt-6 text-center text-sm text-text-muted">Bu faturada iade edilebilir satır yok.</p>
                ) : (
                  <>
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full min-w-[960px] text-left text-sm">
                        <thead>
                          <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                            <th className="px-2 py-2">Malzeme</th>
                            <th className="px-2 py-2">Fatura</th>
                            <th className="px-2 py-2">İade edildi</th>
                            <th className="px-2 py-2">Kalan</th>
                            <th className="px-2 py-2">İade miktarı</th>
                            <th className="w-10 px-2 py-2" />
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r) =>
                            r.removed ? null : (
                              <tr key={r.source_invoice_line_id} className="border-b border-border/70">
                                <td className="px-2 py-2 align-top text-xs">
                                  <div className="font-medium text-text-heading">{r.material_name_snapshot ?? '—'}</div>
                                  <div className="text-text-muted">{r.material_number_snapshot ?? ''}</div>
                                </td>
                                <td className="px-2 py-2 align-top text-xs tabular-nums">{r.invoice_quantity}</td>
                                <td className="px-2 py-2 align-top text-xs tabular-nums">{r.already_returned}</td>
                                <td className="px-2 py-2 align-top text-xs tabular-nums text-emerald-800">{r.max_returnable}</td>
                                <td className="px-2 py-2 align-top">
                                  <Input
                                    className="h-9 w-28 rounded-lg text-right tabular-nums"
                                    inputMode="decimal"
                                    value={r.returnQty}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      setRows((prev) =>
                                        prev.map((x) =>
                                          x.source_invoice_line_id === r.source_invoice_line_id ? { ...x, returnQty: v } : x,
                                        ),
                                      );
                                    }}
                                  />
                                </td>
                                <td className="px-2 py-2 align-top">
                                  <button
                                    type="button"
                                    className="rounded-lg border border-border p-2 text-rose-700 hover:bg-rose-50"
                                    title="Satırı kaldır"
                                    onClick={() =>
                                      setRows((prev) =>
                                        prev.map((x) =>
                                          x.source_invoice_line_id === r.source_invoice_line_id ? { ...x, removed: true } : x,
                                        ),
                                      )
                                    }
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </td>
                              </tr>
                            ),
                          )}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-border pt-4">
                      <div className="space-y-1 text-xs text-text-muted">
                        <div>
                          Ara toplam: <span className="font-semibold tabular-nums text-text-heading">{totals.subtotal.toFixed(2)}</span>
                        </div>
                        <div>
                          İskonto: <span className="font-semibold tabular-nums text-text-heading">{totals.discount.toFixed(2)}</span>
                        </div>
                        <div>
                          KDV dahil genel: <span className="font-semibold tabular-nums text-primary">{totals.grand.toFixed(2)}</span>
                        </div>
                        <div className="text-[10px]">Geçerli satır: {totals.n}</div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="secondary" className="rounded-xl" disabled={actionBusy} onClick={() => void onSaveDraft()}>
                          Taslağı kaydet
                        </Button>
                        <Button type="button" variant="primary" className="rounded-xl" disabled={actionBusy} onClick={() => void onPost()}>
                          {actionBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                          Onayla (stok + cari)
                        </Button>
                      </div>
                    </div>
                  </>
                )}
              </Card>
            </>
          ) : null}
        </div>
  );

  if (embedded) {
    return <div className="overflow-y-auto py-2 sm:py-3">{inner}</div>;
  }

  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto py-3 sm:py-4">{inner}</SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
