'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, Trash2, Zap } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import {
  getSalesInvoice,
  sendSalesInvoiceEInvoice,
  type SalesInvoiceHeaderResponse,
} from '@/features/sales/services/salesApi';
import {
  createSalesCreditNoteDraft,
  getReturnCreditContext,
  postSalesCreditNote,
  updateSalesCreditNoteDraft,
  type ReturnCreditContextInvoice,
  type ReturnCreditContextLine,
  type SalesOrderReturnCreditContext,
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

type EditableLine = ReturnCreditContextLine & {
  removed: boolean;
  returnQty: string;
  unit_price: string | null;
  line_discount_percent: string | null;
  line_discount_amount: string | null;
  vat_rate: string;
  otv_rate: string;
};

function num(s: string): number {
  const n = Number(String(s ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function mergeWorkspaceQuery(params: {
  orderId: string;
  sourceInvoiceId: string;
  creditNoteId: string;
  returnTo: string;
  navigation: 'iade-siparisi' | 'fatura';
}): string {
  if (params.navigation === 'fatura') {
    const qs = new URLSearchParams();
    qs.set('creditFlow', '1');
    qs.set('orderId', params.orderId.trim());
    if (params.sourceInvoiceId.trim()) qs.set('sourceInvoiceId', params.sourceInvoiceId.trim());
    if (params.creditNoteId.trim()) qs.set('creditNoteId', params.creditNoteId.trim());
    if (params.returnTo.trim()) qs.set('returnTo', params.returnTo.trim());
    return qs.toString();
  }
  const qs = new URLSearchParams();
  qs.set('orderId', params.orderId);
  if (params.sourceInvoiceId) qs.set('sourceInvoiceId', params.sourceInvoiceId);
  if (params.creditNoteId) qs.set('creditNoteId', params.creditNoteId);
  if (params.returnTo) qs.set('returnTo', params.returnTo);
  return qs.toString();
}

export type ReturnOrderCreditWorkspaceProps = {
  orderId: string;
  initialSourceInvoiceId: string;
  initialCreditNoteId: string;
  returnTo: string;
  /** Varsayılan: tam sayfa `/dashboard/sales/iade-siparisi`. `fatura`: ana fatura sayfasında gömülü akış. */
  navigation?: 'iade-siparisi' | 'fatura';
  /** true ise workspace kabuğu (SalesWorkspaceShell) çizilmez — üst sayfa toolbar kullanılır. */
  embedded?: boolean;
};

function linesToRows(
  lines: ReturnCreditContextLine[],
  pricing: Map<
    string,
    {
      unit_price: string | null;
      line_discount_percent: string | null;
      line_discount_amount: string | null;
      vat_rate: string;
      otv_rate: string;
    }
  >,
): EditableLine[] {
  return lines.map((r) => {
    const p = pricing.get(r.source_invoice_line_id);
    return {
      ...r,
      removed: false,
      returnQty: String(r.open_credit_qty ?? '0'),
      unit_price: p?.unit_price ?? null,
      line_discount_percent: p?.line_discount_percent ?? null,
      line_discount_amount: p?.line_discount_amount ?? null,
      vat_rate: p?.vat_rate ?? '0',
      otv_rate: p?.otv_rate ?? '0',
    };
  });
}

export function ReturnOrderCreditWorkspace({
  orderId,
  initialSourceInvoiceId,
  initialCreditNoteId,
  returnTo,
  navigation = 'iade-siparisi',
  embedded = false,
}: ReturnOrderCreditWorkspaceProps) {
  const router = useRouter();
  const backHref = returnTo.startsWith('/') ? returnTo : '/dashboard/sales/teklif-listesi?tab=invoice';

  const selfHref = useMemo(() => {
    const q = mergeWorkspaceQuery({
      orderId,
      sourceInvoiceId: initialSourceInvoiceId,
      creditNoteId: initialCreditNoteId,
      returnTo,
      navigation,
    });
    const base = navigation === 'fatura' ? '/dashboard/sales/fatura' : '/dashboard/sales/iade-siparisi';
    return `${base}?${q}`;
  }, [orderId, initialSourceInvoiceId, initialCreditNoteId, returnTo, navigation]);

  const [ctxLoading, setCtxLoading] = useState(true);
  const [ctxError, setCtxError] = useState<string | null>(null);
  const [context, setContext] = useState<SalesOrderReturnCreditContext | null>(null);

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
  const [pickQuery, setPickQuery] = useState('');

  const refreshContext = useCallback(async () => {
    setCtxLoading(true);
    setCtxError(null);
    try {
      const data = await getReturnCreditContext(orderId, {
        creditNoteId: draftId.trim() || undefined,
      });
      setContext(data);
      return data;
    } catch (e) {
      setCtxError(getAxiosErrorMessage(e, 'İade bağlamı yüklenemedi.'));
      setContext(null);
      return null;
    } finally {
      setCtxLoading(false);
    }
  }, [orderId, draftId]);

  const initRef = useRef(false);

  useEffect(() => {
    initRef.current = false;
  }, [orderId]);

  useEffect(() => {
    void refreshContext();
  }, [refreshContext]);

  /** Tüm aday kaynak belgeler (açık miktarı olmayanlar da listelenir; tıklanınca satır durumu görülür). */
  const pickableInvoices = useMemo(() => context?.source_invoices ?? [], [context]);

  const filteredPick = useMemo(() => {
    const q = pickQuery.trim().toLowerCase();
    if (!q) return pickableInvoices;
    return pickableInvoices.filter((x) => {
      const hay = `${x.document_no ?? ''} ${x.id}`.toLowerCase();
      return hay.includes(q);
    });
  }, [pickableInvoices, pickQuery]);

  const loadPricingAndRows = useCallback(
    async (inv: ReturnCreditContextInvoice, existingDraft?: string) => {
      setLinesLoading(true);
      setLinesError(null);
      setPostedHeader(null);
      try {
        const src = await getSalesInvoice(inv.id);
        const pricing = new Map<
          string,
          {
            unit_price: string | null;
            line_discount_percent: string | null;
            line_discount_amount: string | null;
            vat_rate: string;
            otv_rate: string;
          }
        >();
        for (const ln of src.lines ?? []) {
          if (!ln.id) continue;
          pricing.set(ln.id, {
            unit_price: ln.unit_price != null ? String(ln.unit_price) : null,
            line_discount_percent: ln.line_discount_percent != null ? String(ln.line_discount_percent) : null,
            line_discount_amount: ln.line_discount_amount != null ? String(ln.line_discount_amount) : null,
            vat_rate: String(ln.vat_rate ?? '0'),
            otv_rate: String(ln.otv_rate ?? '0'),
          });
        }
        setRows(linesToRows(inv.lines, pricing));
        if (existingDraft) setDraftId(existingDraft);
      } catch (e) {
        setLinesError(getAxiosErrorMessage(e, 'Kaynak fatura satırları yüklenemedi.'));
        setRows([]);
      } finally {
        setLinesLoading(false);
      }
    },
    [],
  );

  const loadPostedCredit = useCallback(
    async (cnId: string) => {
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
          const data = await getReturnCreditContext(orderId, { creditNoteId: cnId });
          setContext(data);
          const invctx = data.source_invoices.find((x) => x.id === inv.source_invoice_id);
          if (!invctx) {
            setLinesError('Kaynak fatura bu iade siparişi bağlamında bulunamadı.');
            setRows([]);
            return;
          }
          setSourceInvoiceId(invctx.id);
          const src = await getSalesInvoice(invctx.id);
          const pricing = new Map<
            string,
            {
              unit_price: string | null;
              line_discount_percent: string | null;
              line_discount_amount: string | null;
              vat_rate: string;
              otv_rate: string;
            }
          >();
          for (const ln of src.lines ?? []) {
            if (!ln.id) continue;
            pricing.set(ln.id, {
              unit_price: ln.unit_price != null ? String(ln.unit_price) : null,
              line_discount_percent: ln.line_discount_percent != null ? String(ln.line_discount_percent) : null,
              line_discount_amount: ln.line_discount_amount != null ? String(ln.line_discount_amount) : null,
              vat_rate: String(ln.vat_rate ?? '0'),
              otv_rate: String(ln.otv_rate ?? '0'),
            });
          }
          const baseRows = linesToRows(invctx.lines, pricing);
          const bySrc = new Map<string, number>();
          for (const ln of inv.lines ?? []) {
            if (ln.source_invoice_line_id) {
              bySrc.set(ln.source_invoice_line_id, num(ln.quantity));
            }
          }
          setRows(
            baseRows.map((r) => ({
              ...r,
              returnQty: String(bySrc.get(r.source_invoice_line_id) ?? r.returnQty),
            })),
          );
          setDraftId(cnId);
        }
      } catch (e) {
        setLinesError(getAxiosErrorMessage(e, 'İade faturası yüklenemedi.'));
      } finally {
        setLinesLoading(false);
      }
    },
    [orderId],
  );

  useEffect(() => {
    if (!context || ctxLoading) return;
    if (initRef.current) return;
    if (initialCreditNoteId) {
      initRef.current = true;
      void loadPostedCredit(initialCreditNoteId);
      return;
    }
    initRef.current = true;
    const sid =
      initialSourceInvoiceId ||
      context.source_invoices.find((x) => x.has_open_credit)?.id ||
      context.source_invoices[0]?.id ||
      '';
    if (!sid) return;
    const inv = context.source_invoices.find((x) => x.id === sid);
    if (!inv) return;
    setSourceInvoiceId(sid);
    void loadPricingAndRows(inv);
  }, [context, ctxLoading, initialCreditNoteId, initialSourceInvoiceId, loadPostedCredit, loadPricingAndRows]);

  const syncUrl = useCallback(
    (next: { sourceInvoiceId: string; creditNoteId: string }) => {
      const q = mergeWorkspaceQuery({
        orderId,
        sourceInvoiceId: next.sourceInvoiceId,
        creditNoteId: next.creditNoteId,
        returnTo,
        navigation,
      });
      const base = navigation === 'fatura' ? '/dashboard/sales/fatura' : '/dashboard/sales/iade-siparisi';
      router.replace(`${base}?${q}`);
    },
    [router, orderId, returnTo, navigation],
  );

  const lineCap = useCallback((r: EditableLine) => {
    const maxSrc = num(r.max_returnable_source_line);
    const open = num(r.open_credit_qty);
    return Math.max(0, Math.min(maxSrc, open));
  }, []);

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
      const cap = lineCap(li);
      const q = Math.min(Math.max(num(li.returnQty), 0), cap);
      if (q <= 0) continue;
      const up = num(li.unit_price ?? '0');
      const dp =
        li.line_discount_percent != null && li.line_discount_percent !== '' ? num(li.line_discount_percent) : null;
      const da =
        li.line_discount_amount != null && li.line_discount_amount !== '' ? num(li.line_discount_amount) : null;
      const vr = num(li.vat_rate ?? '0');
      const or = num(li.otv_rate ?? '0');
      const gross = lineGrossExVat(q, up);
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
  }, [rows, lineCap]);

  const onSaveDraft = async () => {
    if (!sourceInvoiceId) {
      setToast('Kaynak fatura seçin.');
      return;
    }
    const payloadLines = rows
      .filter((r) => !r.removed && num(r.returnQty) > 0)
      .map((r) => ({
        source_invoice_line_id: r.source_invoice_line_id,
        quantity: Math.min(num(r.returnQty), lineCap(r)),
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
        await refreshContext();
        if (draftId) await loadPostedCredit(draftId);
      } else {
        const cn = await createSalesCreditNoteDraft({
          source_invoice_id: sourceInvoiceId,
          invoice_date: invoiceDate,
          return_reason: returnReason || null,
          lines: payloadLines,
          return_order_id: orderId,
        });
        setDraftId(cn.id);
        syncUrl({ sourceInvoiceId, creditNoteId: cn.id });
        setToast('İade faturası taslağı oluşturuldu.');
        await refreshContext();
        await loadPostedCredit(cn.id);
      }
    } catch (e) {
      setToast(getAxiosErrorMessage(e, 'Taslak kaydı başarısız.'));
    } finally {
      setActionBusy(false);
    }
  };

  const afterPostHref = useMemo(() => {
    if (navigation === 'fatura') {
      const q = new URLSearchParams();
      q.set('creditFlow', '1');
      q.set('orderId', orderId);
      if (returnTo.trim()) q.set('returnTo', returnTo.trim());
      return `/dashboard/sales/fatura?${q.toString()}`;
    }
    const q = new URLSearchParams();
    q.set('orderId', orderId);
    if (returnTo.trim()) q.set('returnTo', returnTo.trim());
    return `/dashboard/sales/iade-siparisi?${q.toString()}`;
  }, [orderId, returnTo, navigation]);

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
            quantity: Math.min(num(r.returnQty), lineCap(r)),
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
          return_order_id: orderId,
        });
        id = cn.id;
        setDraftId(cn.id);
        syncUrl({ sourceInvoiceId, creditNoteId: cn.id });
      }
      await postSalesCreditNote(id);
      setToast('İade faturası onaylandı.');
      router.push(afterPostHref);
    } catch (e) {
      setToast(getAxiosErrorMessage(e, 'Onay başarısız.'));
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

  const headerSummary = context
    ? `${context.return_order_document_no?.trim() || context.return_order_id.slice(0, 8)} — kaynak belge seçin`
    : 'İade siparişi';

  const workspaceOuterClass = embedded ? 'overflow-y-auto py-2 sm:py-3' : 'overflow-y-auto py-3 sm:py-4';

  if (ctxLoading && !context) {
    const spinner = (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
    if (embedded) return spinner;
    return (
      <SalesWorkspaceShell>
        <SalesWorkspaceBody className="flex items-center justify-center py-24">{spinner}</SalesWorkspaceBody>
      </SalesWorkspaceShell>
    );
  }

  if (ctxError && !context) {
    const errBlock = (
      <div className="mx-auto max-w-lg space-y-4 px-4 py-8">
        <p className="text-sm text-rose-700">{ctxError}</p>
        <Link href={backHref} className="text-sm font-semibold text-primary underline">
          Geri
        </Link>
      </div>
    );
    if (embedded) return errBlock;
    return (
      <SalesWorkspaceShell>
        <SalesWorkspaceBody>{errBlock}</SalesWorkspaceBody>
      </SalesWorkspaceShell>
    );
  }

  const inner = (
    <div className={`mx-auto max-w-6xl space-y-6 px-3 pb-16 sm:px-4 ${embedded ? '' : ''}`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              {!embedded ? (
              <Link
                href={backHref}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-white text-text-body shadow-sm transition hover:bg-primary-soft hover:text-primary"
                aria-label="Geri"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              ) : null}
              {!embedded ? (
              <div>
                <h1 className="text-2xl font-semibold text-text-heading">İade siparişi — iade faturası</h1>
                <p className="mt-1 max-w-2xl text-sm text-text-muted">{headerSummary}</p>
              </div>
              ) : (
              <p className="text-sm text-text-muted">{headerSummary}</p>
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

          <div className="flex flex-wrap gap-2 text-xs text-text-muted">
            <Link
              href={`/dashboard/sales/teklif-listesi?tab=invoice&pickReturnTarget=invoice&returnTo=${encodeURIComponent(selfHref)}`}
              className="font-semibold text-primary underline"
            >
              Belge listesinde ara
            </Link>
          </div>

          {viewPosted && postedHeader && isSalesInvoiceEInvoiceLocked(postedHeader) ? (
            <p className="text-xs text-text-muted">
              e-Fatura: {postedHeader.e_invoice_status ?? '—'}{' '}
              {postedHeader.e_invoice_uuid ? `· ${postedHeader.e_invoice_uuid}` : ''}
            </p>
          ) : null}

          {viewPosted && postedHeader ? (
            <Card className="rounded-2xl border-border p-4 shadow-sm">
              <h2 className="text-sm font-bold text-text-heading">Kayıtlı iade faturası</h2>
              <p className="mt-2 font-mono text-sm text-text-body">{postedHeader.document_no ?? postedHeader.id}</p>
              <p className="mt-1 text-xs text-text-muted">{postedHeader.invoice_date}</p>
            </Card>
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
                    <Button type="button" variant="ghost" className="text-xs" disabled={ctxLoading} onClick={() => void refreshContext()}>
                      {ctxLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Yenile'}
                    </Button>
                  </div>
                  <p className="mt-2 text-xs text-text-muted">
                    Açık iade miktarı olan kayıtlı normal faturalar listelenir (RETURN satırlarına göre).
                  </p>
                  <div className="mt-3 space-y-2">
                    <Input
                      className="rounded-xl"
                      placeholder="Belge no veya UUID ile süz…"
                      value={pickQuery}
                      onChange={(e) => setPickQuery(e.target.value)}
                    />
                    <div className="max-h-56 overflow-y-auto rounded-xl border border-border">
                      {filteredPick.length === 0 ? (
                        <p className="p-4 text-center text-xs text-text-muted">
                          Bu iade siparişi için kaynak fatura satırı tanımlı değil veya liste henüz yüklenemedi.
                        </p>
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
                                  void loadPricingAndRows(inv);
                                  syncUrl({ sourceInvoiceId: inv.id, creditNoteId: draftId });
                                }}
                              >
                                <span className="font-mono font-semibold text-text-heading">
                                  {inv.document_no?.trim() ? inv.document_no : inv.id.slice(0, 8)}
                                </span>
                                <span className="text-xs text-text-muted">{inv.invoice_date}</span>
                                {!inv.has_open_credit ? (
                                  <span className="text-[10px] font-medium text-amber-800">Bu belgede açık iade satırı yok</span>
                                ) : null}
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
                  <p className="mt-6 text-center text-sm text-text-muted">Bu bağlamda iade edilebilir satır yok.</p>
                ) : (
                  <>
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full min-w-[1120px] text-left text-sm">
                        <thead>
                          <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                            <th className="px-2 py-2">Malzeme</th>
                            <th className="px-2 py-2">Fatura</th>
                            <th className="px-2 py-2">İade sip.</th>
                            <th className="px-2 py-2">Teslim</th>
                            <th className="px-2 py-2">Teslimat açığı</th>
                            <th className="px-2 py-2">Bu sip. iade</th>
                            <th className="px-2 py-2">Kalan (kaynak)</th>
                            <th className="px-2 py-2">Önerilen</th>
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
                                <td className="px-2 py-2 align-top text-xs tabular-nums">{r.invoice_line_quantity}</td>
                                <td className="px-2 py-2 align-top text-xs tabular-nums">{r.return_order_line_qty}</td>
                                <td className="px-2 py-2 align-top text-xs tabular-nums">{r.delivered_quantity ?? '—'}</td>
                                <td className="px-2 py-2 align-top text-xs tabular-nums text-teal-900">{r.logistics_open_qty ?? '—'}</td>
                                <td className="px-2 py-2 align-top text-xs tabular-nums">{r.credited_qty_for_return_order}</td>
                                <td className="px-2 py-2 align-top text-xs tabular-nums text-emerald-800">{r.max_returnable_source_line}</td>
                                <td className="px-2 py-2 align-top text-xs tabular-nums text-sky-900">{r.open_credit_qty}</td>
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
    return <div className={workspaceOuterClass}>{inner}</div>;
  }

  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className={workspaceOuterClass}>{inner}</SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
