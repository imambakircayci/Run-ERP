'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Boxes, ClipboardList, Factory, Loader2, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import {
  getSalesRequirementPlan,
  patchSalesRequirementPlanLines,
  type SalesRequirementPlanDetail,
} from '@/features/sales/services/salesApi';
import { getAxiosErrorMessage } from '@/utils/apiError';

function fmtQtyDisplay(s: string | number | null | undefined): string {
  if (s == null || s === '') return '—';
  const n = typeof s === 'string' ? Number(String(s).replace(',', '.')) : s;
  if (!Number.isFinite(n)) return String(s);
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
}

/** TR girişi → API için ondalık noktalı sayı dizgesi */
function toApiQty(input: string): string {
  const t = input.trim().replace(/\s/g, '').replace(',', '.');
  if (t === '' || t === '.' || t === '-' || t === '-.') return '';
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(n);
}

const th = 'px-3 py-2.5 text-left text-[11px] font-semibold text-text-muted';
const td = 'px-3 py-2 text-xs text-text-body';

export function SalesRequirementPlanView({
  orderId,
  embedded = false,
}: {
  orderId: string;
  embedded?: boolean;
}) {
  const [detail, setDetail] = useState<SalesRequirementPlanDetail | null>(null);
  const [purchaseDraft, setPurchaseDraft] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<'purchase' | 'production'>('purchase');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const applyDetail = useCallback((d: SalesRequirementPlanDetail) => {
    setDetail(d);
    const next: Record<string, string> = {};
    for (const ln of d.lines_purchase) {
      const pq = ln.purchase_qty ?? ln.suggested_qty ?? ln.requirement_qty ?? '0';
      next[ln.id] = String(pq).replace('.', ',');
    }
    setPurchaseDraft(next);
  }, []);

  const load = useCallback(
    async (opts?: { refresh?: boolean }) => {
      const oid = orderId.trim();
      if (!oid) {
        setDetail(null);
        setLoading(false);
        return;
      }
      const isRefresh = Boolean(opts?.refresh);
      setError('');
      setInfo('');
      if (isRefresh) {
        setRefreshBusy(true);
      } else {
        setLoading(true);
      }
      try {
        const d = await getSalesRequirementPlan(oid, isRefresh ? { refresh: true } : undefined);
        applyDetail(d);
      } catch (e) {
        setDetail(null);
        setPurchaseDraft({});
        setError(getAxiosErrorMessage(e));
      } finally {
        setLoading(false);
        setRefreshBusy(false);
      }
    },
    [applyDetail, orderId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const isDraft = (detail?.status ?? '').trim().toUpperCase() === 'DRAFT';
  const hasPurchaseLines = (detail?.lines_purchase ?? []).length > 0;

  const dirty = useMemo(() => {
    if (!detail || !isDraft || !hasPurchaseLines) return false;
    return detail.lines_purchase.some((ln) => {
      const edited = purchaseDraft[ln.id] ?? '';
      const apiQty = toApiQty(edited);
      const cur = ln.purchase_qty ?? ln.suggested_qty ?? ln.requirement_qty ?? '0';
      const serverNum = Number(String(cur).replace(',', '.'));
      if (apiQty === '') return edited.trim() !== '';
      const draftNum = Number(apiQty);
      if (!Number.isFinite(serverNum) || !Number.isFinite(draftNum)) return true;
      return Math.abs(draftNum - serverNum) > 1e-6;
    });
  }, [detail, hasPurchaseLines, isDraft, purchaseDraft]);

  const handleSave = async () => {
    const oid = orderId.trim();
    if (!detail || !isDraft || !hasPurchaseLines) return;
    setSaveBusy(true);
    setError('');
    setInfo('');
    try {
      const lines = detail.lines_purchase.map((ln) => {
        const raw = purchaseDraft[ln.id] ?? String(ln.purchase_qty ?? ln.suggested_qty ?? '');
        const q = toApiQty(raw);
        if (!q) throw new Error('Tüm satın alma satırlarında pozitif sipariş miktarı girin.');
        return { line_id: ln.id, purchase_qty: q };
      });
      applyDetail(await patchSalesRequirementPlanLines(oid, lines));
      setInfo('Kayıt güncellendi.');
    } catch (e) {
      setError(e instanceof Error ? e.message : getAxiosErrorMessage(e));
    } finally {
      setSaveBusy(false);
    }
  };

  if (!orderId.trim()) {
    return (
      <Card className="p-8 text-center text-sm text-text-muted">
        Sipariş seçilmedi. URL&apos;de <code className="rounded bg-slate-100 px-1">orderId</code> parametresi gerekir.
      </Card>
    );
  }

  if (loading && !detail) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-text-muted">
        <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden />
        Plan yükleniyor…
      </div>
    );
  }

  const purchaseRows = detail?.lines_purchase ?? [];
  const prodRows = detail?.lines_production ?? [];
  const shellClass = embedded ? 'space-y-4' : 'mx-auto max-w-[1400px] space-y-4 p-4 md:p-6';

  return (
    <div className={shellClass}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary/20 to-sky-100 text-primary">
            <ClipboardList className="h-6 w-6" aria-hidden />
          </div>
          <div>
            <h1 className="text-xl font-bold text-text-heading">Sipariş ihtiyaç planlaması</h1>
            <p className="mt-0.5 text-sm text-text-muted">
              Sipariş:{' '}
              <Link className="font-semibold text-primary hover:underline" href={`/dashboard/sales/siparis?id=${orderId}&mode=view`}>
                {orderId.slice(0, 8)}…
              </Link>
              {detail?.warehouse_id ? (
                <>
                  {' '}
                  · Depo UUID:{' '}
                  <span className="font-mono text-xs">{detail.warehouse_id.slice(0, 8)}…</span>
                </>
              ) : null}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-3 py-1 text-xs font-bold ${
              isDraft ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            {detail?.status ?? '—'}
          </span>
          <Link href={`/dashboard/production/satis-talepleri?sales_order_id=${encodeURIComponent(orderId)}`} className="text-xs font-semibold text-primary hover:underline">
            Siparişe bağlı üretim talepleri
          </Link>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={refreshBusy || loading || !isDraft}
            onClick={() => void load({ refresh: true })}
            title="Taslak planı siparişe göre yeniden oluşturur (kayıtlı miktar sıfırlanır)."
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${refreshBusy ? 'animate-spin' : ''}`} />
            Planı yenile
          </Button>
          <Button type="button" variant="secondary" size="sm" disabled={saveBusy || !isDraft || !hasPurchaseLines} onClick={() => void handleSave()}>
            {saveBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Kaydet
          </Button>
        </div>
      </div>

      {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{error}</div> : null}
      {info ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{info}</div> : null}

      {detail?.procurement_requisition_ids && detail.procurement_requisition_ids.length > 0 ? (
        <Card className="p-4">
          <p className="text-sm font-semibold text-text-heading">Oluşturulan satın alma talepleri</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {detail.procurement_requisition_ids.map((id) => (
              <li key={id}>
                <Link
                  href={`/dashboard/procurement/talep/yeni?id=${encodeURIComponent(id)}`}
                  className="rounded-lg border border-border bg-primary-soft/40 px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary-soft"
                >
                  SAT {id.slice(0, 8)}…
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card noPadding className="overflow-hidden border border-border/90 shadow-[0_10px_30px_rgba(2,8,23,0.05)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-gradient-to-r from-slate-50 to-white px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-text-heading">Malzeme ihtiyaç görünümü</h2>
            <p className="text-[11px] text-text-muted">Satınalma ve üretim kalemlerini sekmelerden yönetin.</p>
          </div>
          <div className="inline-flex rounded-xl border border-border bg-white p-1">
            <button
              type="button"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                activeTab === 'purchase' ? 'bg-primary text-white' : 'text-text-muted hover:bg-slate-50'
              }`}
              onClick={() => setActiveTab('purchase')}
            >
              <Boxes className="h-3.5 w-3.5" />
              Satınalma
            </button>
            <button
              type="button"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                activeTab === 'production' ? 'bg-primary text-white' : 'text-text-muted hover:bg-slate-50'
              }`}
              onClick={() => setActiveTab('production')}
            >
              <Factory className="h-3.5 w-3.5" />
              Üretim
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          {activeTab === 'purchase' ? (
            <table className="w-full min-w-[960px]">
              <thead>
                <tr className="border-b border-border bg-slate-100/70">
                  <th className={th}>Sr.</th>
                  <th className={th}>Malzeme</th>
                  <th className={`${th} text-right`}>Sipariş mik.</th>
                  <th className={`${th} text-right`}>Eldeki</th>
                  <th className={`${th} text-right`}>İhtiyaç</th>
                  <th className={`${th} text-right`}>Min sipariş</th>
                  <th className={`${th} text-right`}>Öneri</th>
                  <th className={`${th} text-right`}>Sipariş miktarı</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {purchaseRows.length === 0 ? (
                  <tr>
                    <td className={`${td} py-8 text-center text-text-muted`} colSpan={8}>
                      Satın alınacak kalem yok veya miktar sıfır.
                    </td>
                  </tr>
                ) : (
                  purchaseRows.map((ln) => (
                    <tr key={ln.id} className="hover:bg-slate-50/60">
                      <td className={td}>{ln.sales_order_line_no ?? '—'}</td>
                      <td className={td}>
                        <div className="font-medium text-text-heading">
                          {ln.material_number ?? '—'} — {ln.material_name ?? '—'}
                        </div>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{fmtQtyDisplay(ln.order_qty_snapshot)}</td>
                      <td className={`${td} text-right tabular-nums`}>{fmtQtyDisplay(ln.on_hand_qty)}</td>
                      <td className={`${td} text-right tabular-nums`}>{fmtQtyDisplay(ln.requirement_qty)}</td>
                      <td className={`${td} text-right tabular-nums`}>{fmtQtyDisplay(ln.min_order_qty)}</td>
                      <td className={`${td} text-right tabular-nums text-text-muted`}>{fmtQtyDisplay(ln.suggested_qty)}</td>
                      <td className={`${td} text-right`}>
                        {isDraft ? (
                          <input
                            className="w-[120px] rounded-lg border border-border px-2 py-1 text-right tabular-nums outline-none focus:border-primary"
                            value={purchaseDraft[ln.id] ?? ''}
                            onChange={(ev) =>
                              setPurchaseDraft((prev) => ({
                                ...prev,
                                [ln.id]: ev.target.value,
                              }))
                            }
                            inputMode="decimal"
                            aria-label="Sipariş miktarı"
                          />
                        ) : (
                          <span className="tabular-nums">{fmtQtyDisplay(ln.purchase_qty ?? ln.suggested_qty)}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[880px]">
              <thead>
                <tr className="border-b border-border bg-slate-100/70">
                  <th className={th}>Sr.</th>
                  <th className={th}>Malzeme</th>
                  <th className={`${th} text-right`}>Sipariş mik.</th>
                  <th className={`${th} text-right`}>Eldeki</th>
                  <th className={`${th} text-right`}>Üretim ihtiyaç</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {prodRows.length === 0 ? (
                  <tr>
                    <td className={`${td} py-8 text-center text-text-muted`} colSpan={5}>
                      Üretim gerektiren kalem yok.
                    </td>
                  </tr>
                ) : (
                  prodRows.map((ln) => (
                    <tr key={ln.id} className="hover:bg-slate-50/60">
                      <td className={td}>{ln.sales_order_line_no ?? '—'}</td>
                      <td className={td}>
                        <div className="font-medium text-text-heading">
                          {ln.material_number ?? '—'} — {ln.material_name ?? '—'}
                        </div>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{fmtQtyDisplay(ln.order_qty_snapshot)}</td>
                      <td className={`${td} text-right tabular-nums`}>{fmtQtyDisplay(ln.on_hand_qty)}</td>
                      <td className={`${td} text-right tabular-nums font-semibold text-primary`}>{fmtQtyDisplay(ln.requirement_qty)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {dirty && isDraft ? (
        <p className="text-center text-[11px] text-amber-800">Kaydedilmemiş satır değişiklikleri var. &quot;Kaydet&quot; ile güncelleyebilirsiniz.</p>
      ) : null}
    </div>
  );
}
