'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Plus, RotateCcw, Scale } from 'lucide-react';
import {
  reconcilePreview,
  reconcileAdjust,
  type ReconcilePreview,
  type ReconcileMissingInput,
} from '@/features/e-belge/services/ebelgeApi';
import {
  listPurchaseReceipts,
  type PurchaseReceiptHeaderResponse,
} from '@/features/procurement/services/procurementApi';
import { ProcurementSearchableSelect, type ProcurementSelectOption } from '@/features/procurement/ProcurementSearchableSelect';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import type { WarehouseResponse } from '@/types';
import { cn } from '@/utils/cn';

const money = (v: string | undefined, cur = 'TRY') => {
  const n = parseFloat((v || '0').replace(',', '.'));
  if (!Number.isFinite(n)) return v ?? '—';
  return `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur === 'TRY' ? '₺' : cur}`;
};

type MissingState = Record<number, { mode: 'stock' | 'cari'; material_id: string; warehouse_id: string }>;

/**
 * Senaryo A2 — faturalanmış MAK+SAF ile gelen e-fatura kalem kalem mutabakat.
 * Faturalı belge seçilir → otomatik önizleme (eşleşen/fazla/eksik) → eksikler için
 * satır bazında stok/cari → onay diyaloğunda ne olacağı özetlenir → uygula.
 */
export default function A2ReconcilePanel({
  uuid,
  partnerId,
  materialOptions,
  warehouses,
  currency,
  onApplied,
}: {
  uuid: string;
  partnerId: string | null;
  materialOptions: ProcurementSelectOption[];
  warehouses: WarehouseResponse[];
  currency: string;
  onApplied: () => void;
}) {
  const [receipts, setReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [preview, setPreview] = useState<ReconcilePreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [missing, setMissing] = useState<MissingState>({});
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const defaultWh = warehouses[0]?.id ?? '';

  useEffect(() => {
    let active = true;
    setLoadingList(true);
    listPurchaseReceipts({ limit: 500, status: 'posted', has_supplier_purchase_invoice: true, kind: 'STANDARD' })
      .then((rows) => {
        if (!active) return;
        setReceipts(partnerId ? rows.filter((r) => r.partner_id === partnerId) : rows);
      })
      .catch(() => active && setReceipts([]))
      .finally(() => active && setLoadingList(false));
    return () => {
      active = false;
    };
  }, [partnerId]);

  const receiptOptions = useMemo<ProcurementSelectOption[]>(
    () =>
      receipts.map((r) => ({
        value: r.id,
        prefix: r.purchase_invoice_document_no || r.document_no || r.id.slice(0, 8),
        title: `${r.supplier_purchase_invoice_no || '—'} · ${(r.receipt_date || '').slice(0, 10)}`,
      })),
    [receipts],
  );

  const runPreview = useCallback(async (receiptId: string) => {
    setPreviewing(true);
    setNotice(null);
    setPreview(null);
    try {
      const pv = await reconcilePreview(uuid, { receipt_id: receiptId });
      setPreview(pv);
      const init: MissingState = {};
      pv.missing.forEach((m) => {
        init[m.incoming_index] = { mode: m.mode, material_id: '', warehouse_id: defaultWh };
      });
      setMissing(init);
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setNotice({ kind: 'err', text: msg ? `Önizleme: ${msg}` : 'Önizleme başarısız.' });
    } finally {
      setPreviewing(false);
    }
  }, [uuid, defaultWh]);

  const onSelectReceipt = (id: string) => {
    setSelectedId(id);
    if (id) void runPreview(id);
    else setPreview(null);
  };

  const setMiss = (idx: number, patch: Partial<MissingState[number]>) =>
    setMissing((m) => ({ ...m, [idx]: { ...m[idx], ...patch } }));

  const missingInputs: ReconcileMissingInput[] = useMemo(
    () =>
      (preview?.missing ?? []).map((m) => {
        const st = missing[m.incoming_index];
        return {
          incoming_index: m.incoming_index,
          mode: st?.mode ?? 'cari',
          material_id: st?.mode === 'stock' ? st.material_id || null : null,
          warehouse_id: st?.mode === 'stock' ? st.warehouse_id || null : null,
        };
      }),
    [preview, missing],
  );

  const stockMissingValid = missingInputs
    .filter((m) => m.mode === 'stock')
    .every((m) => m.material_id && m.warehouse_id);
  const anyStockMissing = missingInputs.some((m) => m.mode === 'stock');
  const onlyCariMissing = missingInputs.length > 0 && !anyStockMissing;
  const applyReady = !!preview && !busy && stockMissingValid && !onlyCariMissing;

  async function handleApply() {
    if (!preview) return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await reconcileAdjust(uuid, {
        receipt_id: preview.receipt_id,
        matches: preview.matches,
        missing: missingInputs,
      });
      const parts = [
        `${r.matched_line_count} eşleşti`,
        r.excess_reversed_count ? `${r.excess_reversed_count} geri alındı` : '',
        r.added_stock_count ? `${r.added_stock_count} stok eklendi` : '',
        r.added_cari_count ? `${r.added_cari_count} cari eklendi` : '',
      ].filter(Boolean);
      setNotice({ kind: 'ok', text: `Mutabakat uygulandı: ${parts.join(' · ')}` });
      setPreview(null);
      setSelectedId('');
      onApplied();
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setNotice({ kind: 'err', text: msg ? `Hata: ${msg}` : 'İşlem başarısız.' });
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  }

  const sum = preview?.summary;
  const cur = preview?.currency || currency;

  return (
    <div className="rounded-[14px] border border-indigo-200 bg-indigo-50/40 p-3 sm:p-4">
      <div className="mb-2 flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-wide text-indigo-700">
        <Scale className="h-3.5 w-3.5" /> Faturalı mal kabulünüz varsa buradan eşleştirin
      </div>
      <p className="mb-3 text-[12px] leading-relaxed text-slate-500">
        <strong>Seçim zorunlu değildir.</strong> Bu tedarikçiye ait, faturası önceden girilmiş bir mal kabul
        belgeniz varsa aşağıdan seçin; gelen e-fatura o belgeyle kalem kalem karşılaştırılır.
        Böyle bir belgeniz yoksa <strong>bu bölümü atlayın</strong> — aşağıdaki tablodan doğrudan kayıt oluşturabilirsiniz.
      </p>

      {notice ? (
        <div
          className={cn(
            'mb-3 rounded-lg border px-3 py-2 text-[12.5px] font-medium',
            notice.kind === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-rose-200 bg-rose-50 text-rose-700',
          )}
        >
          {notice.text}
        </div>
      ) : null}

      <div className="max-w-md">
        <label className="mb-1 block text-[11px] font-semibold text-slate-500">Faturası girilmiş mal kabulü seçin</label>
        <ProcurementSearchableSelect
          value={selectedId}
          onChange={onSelectReceipt}
          options={receiptOptions}
          placeholder={loadingList ? 'Yükleniyor…' : receipts.length ? 'Mal kabul belgesi seçin…' : 'Bu tedarikçide faturası girilmiş mal kabul yok'}
          searchPlaceholder="Belge no / tedarikçi fatura no…"
          presentation="modal"
          modalTitle="Faturalı mal kabul seç"
          disabled={loadingList || receipts.length === 0}
          className="w-full"
        />
      </div>

      {previewing ? (
        <div className="mt-3 flex items-center gap-2 text-[13px] text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Önizleme hazırlanıyor…
        </div>
      ) : preview ? (
        <div className="mt-3 space-y-3">
          {/* Özet */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2">
              <div className="text-[10.5px] font-semibold text-emerald-700">Eşleşen</div>
              <div className="font-mono text-lg font-bold text-emerald-800">{sum?.matched_count ?? 0}</div>
              {sum?.price_flagged_count ? (
                <div className="text-[10px] text-amber-600">{sum.price_flagged_count} fiyat sapması</div>
              ) : null}
            </div>
            <div className="rounded-lg border border-rose-200 bg-rose-50/50 px-3 py-2">
              <div className="text-[10.5px] font-semibold text-rose-700">Fazla → geri al</div>
              <div className="font-mono text-lg font-bold text-rose-800">{sum?.excess_count ?? 0}</div>
              <div className="text-[10px] text-rose-600">{money(sum?.excess_amount, cur)}</div>
            </div>
            <div className="rounded-lg border border-sky-200 bg-sky-50/50 px-3 py-2">
              <div className="text-[10.5px] font-semibold text-sky-700">Eksik → ekle</div>
              <div className="font-mono text-lg font-bold text-sky-800">{sum?.missing_count ?? 0}</div>
              <div className="text-[10px] text-sky-600">{money(sum?.missing_amount, cur)}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[10.5px] font-semibold text-slate-500">Belge</div>
              <div className="truncate font-mono text-[12px] font-bold text-slate-800" title={preview.document_no ?? ''}>
                {preview.document_no || '—'}
              </div>
            </div>
          </div>

          {/* Fazla kalemler */}
          {preview.excess.length > 0 ? (
            <div className="overflow-hidden rounded-lg border border-rose-200">
              <div className="flex items-center gap-1.5 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700">
                <RotateCcw className="h-3.5 w-3.5" /> Geri alınacak (stok 122 + cari ters)
              </div>
              <table className="w-full border-collapse text-[12px]">
                <tbody>
                  {preview.excess.map((x) => (
                    <tr key={x.receipt_line_id} className="border-t border-rose-100">
                      <td className="px-3 py-1.5 text-slate-800">{x.name}</td>
                      <td className="px-3 py-1.5 text-right font-mono text-slate-600">
                        {x.qty} × {money(x.unit_price, cur)} = {money(x.amount, cur)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {/* Eksik kalemler — satır bazında stok/cari */}
          {preview.missing.length > 0 ? (
            <div className="overflow-visible rounded-lg border border-sky-200">
              <div className="flex items-center gap-1.5 bg-sky-50 px-3 py-1.5 text-[11px] font-semibold text-sky-700">
                <Plus className="h-3.5 w-3.5" /> Eklenecek — her kalem için stok / cari seçin
              </div>
              <table className="w-full border-collapse text-[12px]">
                <tbody>
                  {preview.missing.map((m) => {
                    const st = missing[m.incoming_index];
                    return (
                      <tr key={m.incoming_index} className="border-t border-sky-100 align-top">
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-800">{m.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {m.qty} × {money(m.unit_price, cur)} · KDV %{m.vat_percent} = {money(m.amount, cur)}
                          </div>
                        </td>
                        <td className="px-3 py-2" style={{ minWidth: 110 }}>
                          <div className="inline-flex overflow-hidden rounded-lg border border-slate-200">
                            {(['cari', 'stock'] as const).map((md) => (
                              <button
                                key={md}
                                type="button"
                                onClick={() => setMiss(m.incoming_index, { mode: md })}
                                className={cn(
                                  'px-2.5 py-1 text-[11px] font-semibold',
                                  (st?.mode ?? 'cari') === md ? 'bg-[var(--primary)] text-white' : 'bg-white text-slate-600',
                                )}
                              >
                                {md === 'cari' ? 'Cari' : 'Stok'}
                              </button>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2" style={{ minWidth: 260 }}>
                          {st?.mode === 'stock' ? (
                            <div className="flex flex-col gap-1.5">
                              <ProcurementSearchableSelect
                                value={st.material_id}
                                onChange={(v) => setMiss(m.incoming_index, { material_id: v })}
                                options={materialOptions}
                                placeholder="Malzeme seç…"
                                searchPlaceholder="Malzeme no / ad…"
                                presentation="modal"
                                modalTitle="Malzeme seç"
                                className="w-full"
                              />
                              <select
                                value={st.warehouse_id}
                                onChange={(e) => setMiss(m.incoming_index, { warehouse_id: e.target.value })}
                                className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-[var(--primary)]"
                              >
                                <option value="">Depo seç…</option>
                                {warehouses.map((w) => (
                                  <option key={w.id} value={w.id}>
                                    {w.code} · {w.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <span className="text-[11.5px] text-slate-400">Cariye ek matrah (stoğa girmez)</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          {onlyCariMissing ? (
            <div className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Eksik kalemlerin tümü cari. En az bir kalemi "Stok" seçin ya da farkı manuel cari fişiyle girin.
            </div>
          ) : null}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={!applyReady}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-[10px] px-4 py-2.5 text-[13px] font-semibold text-white transition',
                applyReady ? 'bg-[var(--primary)] hover:opacity-90' : 'bg-[var(--primary)] opacity-50',
              )}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Mutabakatı uygula
            </button>
          </div>
        </div>
      ) : null}

      <ProcurementConfirmDialog
        open={confirmOpen}
        tone="warning"
        badge="e-Fatura · A2 Mutabakat"
        title="Mutabakat uygulanacak"
        message={
          preview
            ? `Aşağıdaki işlemler yapılacak:\n\n` +
              `• ${sum?.matched_count ?? 0} kalem eşleşti (kayıt bağlanır)\n` +
              (sum?.excess_count
                ? `• ${sum.excess_count} FAZLA kalem geri alınır (stok 122 + cari ters) · ${money(sum.excess_amount, cur)}\n`
                : '') +
              (sum?.missing_count
                ? `• ${sum.missing_count} EKSİK kalem eklenir (${missingInputs.filter((m) => m.mode === 'stock').length} stok, ${missingInputs.filter((m) => m.mode === 'cari').length} cari) · ${money(sum.missing_amount, cur)}\n`
                : '') +
              `\nOnaylıyor musunuz?`
            : ''
        }
        cancelLabel="Vazgeç"
        confirmLabel="Uygula"
        confirmLoading={busy}
        closeOnBackdrop={!busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleApply()}
      />
    </div>
  );
}
