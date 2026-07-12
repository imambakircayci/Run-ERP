'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  fetchIncoming,
  fetchIncomingMatches,
  reconcileAdjust,
  reconcilePreview,
  type MatchRecord,
  type ReconcileMissingInput,
  type ReconcilePreview,
} from '@/features/e-belge/services/ebelgeApi';
import type { IncomingDoc } from '@/features/e-belge/types';
import {
  listPurchaseReceipts,
  type PurchaseReceiptHeaderResponse,
} from '@/features/procurement/services/procurementApi';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import type { PartnerResponse, WarehouseResponse } from '@/types';
import { ProcurementSearchableSelect, type ProcurementSelectOption } from '@/features/procurement/ProcurementSearchableSelect';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { cn } from '@/utils/cn';

const money = (v: string | undefined, cur = 'TRY') => {
  const n = parseFloat((v || '0').replace(',', '.'));
  if (!Number.isFinite(n)) return v ?? '—';
  return `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur === 'TRY' ? '₺' : cur}`;
};

const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
};

type MissingState = Record<number, { mode: 'stock' | 'cari'; material_id: string; warehouse_id: string }>;

/**
 * Ters yön: Satınalma faturası (SAF) seç → bu tedarikçinin gelen e-faturasını seç →
 * mevcut reconcile-preview/adjust uçlarıyla aynı A2 akışı çalışır (otomatik kalem eşleşme + ön izleme).
 */
export default function MatchFromSafView({
  materialOptions,
  warehouses,
  onApplied,
}: {
  materialOptions: ProcurementSelectOption[];
  warehouses: WarehouseResponse[];
  onApplied?: () => void;
}) {
  const [safs, setSafs] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [incoming, setIncoming] = useState<IncomingDoc[]>([]);
  const [matchesMap, setMatchesMap] = useState<Map<string, MatchRecord>>(new Map());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedSafId, setSelectedSafId] = useState<string | null>(null);
  const [selectedIncomingUuid, setSelectedIncomingUuid] = useState<string | null>(null);
  const [preview, setPreview] = useState<ReconcilePreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [missing, setMissing] = useState<MissingState>({});
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const defaultWh = warehouses[0]?.id ?? '';

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [safList, sup, inc, mts] = await Promise.all([
        listPurchaseReceipts({ limit: 500, status: 'posted', has_supplier_purchase_invoice: true, kind: 'STANDARD' }),
        getSuppliers().catch(() => [] as PartnerResponse[]),
        fetchIncoming({ page: 1, pageSize: 200 }).then((r) => r.items).catch(() => [] as IncomingDoc[]),
        fetchIncomingMatches().catch(() => [] as MatchRecord[]),
      ]);
      setSafs(safList);
      setSuppliers(sup);
      setIncoming(inc);
      setMatchesMap(new Map(mts.map((m) => [m.incoming_uuid, m])));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const supplierMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);

  const filteredSafs = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr');
    if (!q) return safs;
    return safs.filter((r) => {
      const sup = r.partner_id ? supplierMap.get(r.partner_id) : undefined;
      const supName = sup ? `${sup.legal_name || sup.search_name || sup.code || ''}`.toLocaleLowerCase('tr') : '';
      const safNo = (r.purchase_invoice_document_no || r.document_no || '').toLocaleLowerCase('tr');
      const inv = (r.supplier_purchase_invoice_no || '').toLocaleLowerCase('tr');
      return safNo.includes(q) || inv.includes(q) || supName.includes(q);
    });
  }, [safs, supplierMap, search]);

  const selectedSaf = useMemo(
    () => (selectedSafId ? safs.find((r) => r.id === selectedSafId) ?? null : null),
    [selectedSafId, safs],
  );
  const selectedSupplier = useMemo(
    () => (selectedSaf?.partner_id ? supplierMap.get(selectedSaf.partner_id) ?? null : null),
    [selectedSaf, supplierMap],
  );

  /** Bu SAF tedarikçisinin daha önce eşleştirilmemiş gelen e-faturaları. */
  const candidates = useMemo(() => {
    if (!selectedSupplier?.tax_id) return [] as IncomingDoc[];
    const vkn = (selectedSupplier.tax_id || '').trim();
    if (!vkn) return [];
    return incoming.filter((d) => (d.vkn || '').trim() === vkn && !matchesMap.has(d.id));
  }, [incoming, matchesMap, selectedSupplier]);

  /** SAF seçimi değişince eski preview'ı temizle. */
  useEffect(() => {
    setSelectedIncomingUuid(null);
    setPreview(null);
    setMissing({});
    setNotice(null);
  }, [selectedSafId]);

  const runPreview = useCallback(
    async (uuid: string, safId: string) => {
      setPreviewing(true);
      setPreview(null);
      setNotice(null);
      try {
        const pv = await reconcilePreview(uuid, { receipt_id: safId });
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
    },
    [defaultWh],
  );

  const onSelectIncoming = (uuid: string) => {
    if (!selectedSafId) return;
    setSelectedIncomingUuid(uuid);
    void runPreview(uuid, selectedSafId);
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

  const stockMissingValid = missingInputs.filter((m) => m.mode === 'stock').every((m) => m.material_id && m.warehouse_id);
  const anyStockMissing = missingInputs.some((m) => m.mode === 'stock');
  const onlyCariMissing = missingInputs.length > 0 && !anyStockMissing;
  const applyReady = !!preview && !!selectedIncomingUuid && !busy && stockMissingValid && !onlyCariMissing;

  async function handleApply() {
    if (!preview || !selectedIncomingUuid) return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await reconcileAdjust(selectedIncomingUuid, {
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
      setSelectedIncomingUuid(null);
      void loadAll();
      onApplied?.();
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setNotice({ kind: 'err', text: msg ? `Hata: ${msg}` : 'İşlem başarısız.' });
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  }

  const cur = preview?.currency || selectedSaf?.currency_code || 'TRY';
  const sum = preview?.summary;

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[340px_minmax(0,1fr)]">
      {/* SOL: SAF queue */}
      <aside className="rounded-[16px] border border-slate-200/80 bg-white/92 p-2.5 shadow-sm">
        <div className="mb-2 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="SAF / fatura no / tedarikçi ara…"
              className="h-9 w-full rounded-[10px] border border-slate-200 bg-white pl-8 pr-2 text-[12.5px] outline-none focus:border-[var(--primary)]"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            title="Yenile"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="max-h-[70vh] space-y-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
            </div>
          ) : filteredSafs.length === 0 ? (
            <div className="py-10 text-center text-[12.5px] text-slate-400">Faturalanmış mal kabul bulunamadı.</div>
          ) : (
            filteredSafs.slice(0, 200).map((r) => {
              const sup = r.partner_id ? supplierMap.get(r.partner_id) : undefined;
              const active = selectedSafId === r.id;
              const safNo = r.purchase_invoice_document_no || r.document_no || r.id.slice(0, 8);
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedSafId(r.id)}
                  className={cn(
                    'w-full rounded-xl border px-3 py-2 text-left transition',
                    active ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-slate-200 bg-white hover:bg-slate-50',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[12px] font-semibold text-slate-800">{safNo}</span>
                    <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                      SAF
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px] text-slate-500">
                    {sup ? sup.legal_name || sup.search_name || sup.code : '—'}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span>{fmtDate(r.supplier_invoice_date || r.receipt_date)}</span>
                    <span className="font-mono">{r.supplier_purchase_invoice_no || ''}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* SAĞ: Detay + preview */}
      <section className="min-h-[60vh] rounded-[16px] border border-slate-200/80 bg-white/92 p-3 shadow-sm sm:p-4">
        {!selectedSaf ? (
          <div className="flex h-full min-h-[50vh] flex-col items-center justify-center gap-2 text-center text-slate-400">
            <ArrowLeftRight className="h-8 w-8" strokeWidth={1.5} />
            <p className="text-[13px]">Soldan bir satınalma faturası (SAF) seçin.</p>
            <p className="text-[11.5px]">Seçilen SAF'a karşı bu tedarikçinin gelen e-faturasını seçip eşleyebilirsiniz.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {notice ? (
              <div
                className={cn(
                  'rounded-xl border px-4 py-2.5 text-[13px] font-medium',
                  notice.kind === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-rose-200 bg-rose-50 text-rose-700',
                )}
              >
                {notice.text}
              </div>
            ) : null}

            {/* SAF header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-mono text-lg font-bold tracking-tight text-slate-900">
                    {selectedSaf.purchase_invoice_document_no || selectedSaf.document_no || '—'}
                  </h2>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                    Satınalma faturası
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-slate-500">
                  <Building2 className="h-3.5 w-3.5 text-slate-400" />
                  {selectedSupplier?.legal_name || selectedSupplier?.search_name || '—'} · VKN {selectedSupplier?.tax_id || '—'} ·{' '}
                  {fmtDate(selectedSaf.supplier_invoice_date || selectedSaf.receipt_date)}
                </div>
                <div className="mt-0.5 text-[12px] text-slate-500">
                  Tedarikçi fatura no:{' '}
                  <span className="font-mono text-slate-700">{selectedSaf.supplier_purchase_invoice_no || '—'}</span>
                </div>
              </div>
            </div>

            {/* Gelen e-fatura adayları */}
            <div className="rounded-[14px] border border-indigo-200 bg-indigo-50/40 p-3 sm:p-4">
              <div className="mb-2 flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-wide text-indigo-700">
                <FileText className="h-3.5 w-3.5" /> Bu tedarikçiden eşleştirilmemiş gelen e-faturalar
              </div>
              {candidates.length === 0 ? (
                <p className="text-[12.5px] text-slate-500">
                  Bu tedarikçiye ait, henüz eşleştirilmemiş gelen e-fatura bulunamadı.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {candidates.map((d) => {
                    const active = selectedIncomingUuid === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => onSelectIncoming(d.id)}
                        className={cn(
                          'rounded-lg border px-3 py-2 text-left transition',
                          active ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 bg-white hover:bg-slate-50',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-[12px] font-semibold text-slate-800">{d.no}</span>
                          <span className="shrink-0 text-[11px] font-mono text-slate-600">{d.amount}</span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-400">
                          <span>{d.date}</span>
                          <span>{d.type}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Preview bloğu */}
            {previewing ? (
              <div className="flex items-center gap-2 text-[13px] text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Önizleme hazırlanıyor…
              </div>
            ) : preview ? (
              <div className="space-y-3 rounded-[14px] border border-emerald-200 bg-emerald-50/30 p-3 sm:p-4">
                {/* Özet */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2">
                    <div className="text-[10.5px] font-semibold text-emerald-700">Eşleşen</div>
                    <div className="font-mono text-lg font-bold text-emerald-800">{sum?.matched_count ?? 0}</div>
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
                    <div className="text-[10.5px] font-semibold text-slate-500">Para birimi</div>
                    <div className="font-mono text-sm font-bold text-slate-800">{cur}</div>
                  </div>
                </div>

                {/* Fazla */}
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

                {/* Eksik — satır bazında stok/cari */}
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
          </div>
        )}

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
      </section>
    </div>
  );
}
