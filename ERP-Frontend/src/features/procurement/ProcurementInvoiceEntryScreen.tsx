'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  Check,
  ClipboardList,
  FileText,
  Link2,
  ListChecks,
  Loader2,
  RefreshCw,
  Send,
} from 'lucide-react';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  getPurchaseReceipt,
  listPurchaseReceipts,
  type PurchaseReceiptHeaderResponse,
  type PurchaseReceiptLineResponse,
} from '@/features/procurement/services/procurementApi';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import { inputClass } from '@/features/procurement/purchaseRequisitionFormUtils';
import {
  PROCUREMENT_FATURA_HREF,
  PROCUREMENT_FATURA_LISTE_HREF,
  PROCUREMENT_MAK_LISTE_HREF,
} from '@/features/procurement/procurementUi';
import type { PartnerResponse } from '@/types';
import { cn } from '@/utils/cn';

function partnerLabel(partnerId: string | null, suppliers: PartnerResponse[]): string {
  if (!partnerId) return '—';
  const p = suppliers.find((x) => x.id === partnerId);
  if (!p) return partnerId.slice(0, 8) + '…';
  return `${p.code} — ${(p.legal_name || p.search_name || p.code).trim() || p.id}`;
}

function receiptDateDisplay(iso: string | undefined): string {
  if (!iso) return '—';
  const d = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : iso;
}

function isPostedReceipt(r: PurchaseReceiptHeaderResponse): boolean {
  return String(r.status ?? '').toLowerCase() === 'posted';
}

/** `YYYY-MM-DD` + tam gün (yerel takvim). */
function addCalendarDays(isoYmd: string, daysToAdd: number): string {
  const parts = isoYmd.trim().split('-').map((x) => Number(x));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const [y, m, d] = parts;
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + daysToAdd);
  const yy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function fmtMoneyTr(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function ProcurementInvoiceEntryScreen() {
  const searchParams = useSearchParams();
  const can = true;

  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [makRef, setMakRef] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [currency, setCurrency] = useState('TRY');
  const [dueDate, setDueDate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('30');
  const [docType, setDocType] = useState('efatura');
  const [postedReceipts, setPostedReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [receiptsLoading, setReceiptsLoading] = useState(false);

  const loadReceiptsAndSuppliers = useCallback(async () => {
    setReceiptsLoading(true);
    try {
      const makParam = searchParams.get('mak')?.trim() ?? '';
      const [rows, sup] = await Promise.all([
        listPurchaseReceipts({ limit: 200 }),
        getSuppliers().catch(() => [] as PartnerResponse[]),
      ]);
      let posted = rows.filter(isPostedReceipt);
      if (makParam && !posted.some((r) => r.id === makParam)) {
        try {
          const one = await getPurchaseReceipt(makParam);
          if (isPostedReceipt(one)) {
            posted = [one, ...posted.filter((r) => r.id !== one.id)];
          }
        } catch {
          /* yok */
        }
      }
      setPostedReceipts(posted);
      setSuppliers(sup);
      if (makParam && posted.some((r) => r.id === makParam)) {
        setMakRef(makParam);
      }
    } catch {
      setPostedReceipts([]);
      setSuppliers([]);
    } finally {
      setReceiptsLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    const t = new Date();
    setInvoiceDate(t.toISOString().slice(0, 10));
  }, []);

  useEffect(() => {
    void loadReceiptsAndSuppliers();
  }, [loadReceiptsAndSuppliers]);

  /** Vade = fatura tarihi + ödeme koşulu (gün). Fatura tarihi veya vade seçimi değişince güncellenir. */
  useEffect(() => {
    const inv = invoiceDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inv)) return;
    const raw = parseInt(paymentTerms, 10);
    const days = Number.isFinite(raw) && raw >= 0 ? raw : 0;
    setDueDate(addCalendarDays(inv, days));
  }, [invoiceDate, paymentTerms]);

  const selectedReceipt = useMemo(
    () => postedReceipts.find((r) => r.id === makRef),
    [postedReceipts, makRef],
  );

  const partnerId = selectedReceipt?.partner_id?.trim() ?? '';

  const makLinkOptions = useMemo(
    () =>
      postedReceipts.map((r) => {
        const docBit = r.document_no?.trim() || 'Belgesiz';
        const pName = partnerLabel(r.partner_id, suppliers);
        return {
          value: r.id,
          prefix: docBit.length > 14 ? docBit.slice(0, 14) + '…' : docBit,
          title: `Mal kabul · ${receiptDateDisplay(r.receipt_date)}`,
          subtitle: `${pName} · ${(r.currency_code || 'TRY').trim()}`,
        };
      }),
    [postedReceipts, suppliers],
  );

  const currencyOptions = useMemo(
    () => [
      { value: 'TRY', title: 'TRY', subtitle: 'Türk lirası' },
      { value: 'USD', title: 'USD', subtitle: 'ABD doları' },
      { value: 'EUR', title: 'EUR', subtitle: 'Euro' },
    ],
    [],
  );

  const paymentOptions = useMemo(
    () => [
      { value: '0', title: 'Peşin', subtitle: 'Vade: anında' },
      { value: '30', title: '30 gün', subtitle: 'Vade: 30 gün net' },
      { value: '60', title: '60 gün', subtitle: 'Vade: 60 gün net' },
    ],
    [],
  );

  const docTypeOptions = useMemo(
    () => [
      { value: 'efatura', title: 'e-Fatura', subtitle: 'Elektronik ortam' },
      { value: 'paper', title: 'Kağıt fatura', subtitle: 'Basılı belge' },
    ],
    [],
  );

  /** Mal kabul satırlarından matrah (satır tutarı), KDV, ÖTV ve genel toplam — fatura ön muhasebe ile uyumlu. */
  const makTaxTotals = useMemo(() => {
    if (!selectedReceipt?.lines?.length) return { net: 0, vat: 0, otv: 0, gross: 0 };
    let net = 0;
    let vat = 0;
    let otv = 0;
    for (const l of selectedReceipt.lines) {
      const n = Number(l.line_amount) || 0;
      const vp = (Number(l.vat_rate_percent) || 0) / 100;
      const ep = (Number(l.additional_tax_rate_percent) || 0) / 100;
      net += n;
      vat += n * vp;
      otv += n * ep;
    }
    return { net, vat, otv, gross: net + vat + otv };
  }, [selectedReceipt]);

  const makDisplayCurrency = selectedReceipt?.currency_code?.trim() || 'TRY';

  const inp = cn(inputClass, 'pr-inp w-full');
  const lbl = 'pr-field-label';

  const supplierReadonlyText = !makRef
    ? 'Mal kabul kaydı seçildiğinde tedarikçi unvanı burada görüntülenir.'
    : partnerId
      ? partnerLabel(partnerId, suppliers)
      : 'Seçilen mal kabul başlığında tedarikçi atanmamıştır.';

  const stepActive = useMemo(() => {
    if (!makRef.trim() || !selectedReceipt) return 1;
    if (!invoiceDate.trim() || !invoiceNo.trim()) return 2;
    return 3;
  }, [makRef, selectedReceipt, invoiceDate, invoiceNo]);

  const completionChecks = useMemo(
    () =>
      [
        { ok: Boolean(makRef.trim() && selectedReceipt), label: 'İşlenmiş mal kabul bağlantısı seçildi' },
        { ok: Boolean(partnerId), label: 'Tedarikçi cari kaydı mal kabul üzerinden tanımlı' },
        { ok: Boolean(invoiceDate.trim() && /^\d{4}-\d{2}-\d{2}$/.test(invoiceDate.trim())), label: 'Fatura tarihi geçerli (YYYY-AA-GG)' },
        { ok: Boolean(invoiceNo.trim()), label: 'Fatura numarası girildi' },
      ] as const,
    [makRef, selectedReceipt, partnerId, invoiceDate, invoiceNo],
  );

  if (!can) {
    return (
      <div className="rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] p-6 text-sm text-[var(--pr-ink-2)]">
        Bu modül için tedarikçi faturası girişi yetkisi gerekmektedir.
      </div>
    );
  }

  return (
    <div className="pr-page max-w-full">
      <div className="pr-page-hd">
        <div className="min-w-0 flex-1">
          <div className="pr-page-eyebrow">Satın alma</div>
          <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
            Tedarikçi alış faturası — yeni kayıt
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
            Kayıt; stok ve muhasebe işlemi tamamlanmış mal kabul belgesi ile ilişkilendirilir. Tedarikçi bilgisi yalnızca
            seçilen mal kabul üzerinden gelir ve değiştirilemez.{' '}
            <Link href={PROCUREMENT_FATURA_LISTE_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
              Belge listesi
            </Link>
            {' · '}
            <Link href={PROCUREMENT_MAK_LISTE_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
              Mal kabul belge listesi
            </Link>
            {' · '}
            <Link href={PROCUREMENT_FATURA_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
              Fatura özeti
            </Link>
            .
          </p>
        </div>
        <button
          type="button"
          className="pr-btn pr-btn-outline pr-btn-sm shrink-0 gap-1.5 self-start sm:self-center"
          onClick={() => void loadReceiptsAndSuppliers()}
          disabled={receiptsLoading}
        >
          <RefreshCw className={cn('h-3.5 w-3.5', receiptsLoading && 'animate-spin')} />
          Verileri yenile
        </button>
      </div>

      <div className="pr-stepper" aria-hidden>
        {(
          [
            { n: 1, label: 'Bağlantı ve üst bilgiler', desc: 'Mal kabul seçimi, tedarikçi ve fatura tanımları' },
            { n: 2, label: 'Mal kabul özeti', desc: 'Seçilen belge satırları ve tutar doğrulaması' },
            { n: 3, label: 'Kayıt tamamlama', desc: 'Ön muhasebe üst kaydı; kalem grid ve fiş üretimi sonraki adım' },
          ] as const
        ).map((s) => (
          <div
            key={s.n}
            className={cn(
              'pr-step-item',
              stepActive === s.n && 'pr-step-item-active',
              stepActive > s.n && 'pr-step-item-done',
            )}
          >
            <div className="pr-step-num">{stepActive > s.n ? '✓' : s.n}</div>
            <div>
              <div className="pr-step-label">{s.label}</div>
              <div className="pr-step-desc">{s.desc}</div>
            </div>
          </div>
        ))}
      </div>

      <div
        className="mb-4 rounded-xl border border-amber-200/90 bg-amber-50/90 px-3 py-2.5 text-sm text-amber-950"
        role="status"
      >
        <span className="font-semibold">Fatura kaydı geçici olarak kapalı.</span>{' '}
        Sunucudaki tedarikçi alış faturası kayıt uç noktası kaldırıldı; form yalnızca önizleme ve alan denemesi içindir.
        Yeni akış hazır olduğunda buradan tekrar kayıt açılacaktır.
      </div>

      {receiptsLoading && postedReceipts.length === 0 ? (
        <div className="flex items-center gap-2 py-12 text-sm text-[var(--pr-ink-3)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
          Tanım ve belge verileri yüklenmektedir…
        </div>
      ) : (
        <>
          <div className="pr-form-layout">
            <div>
              <div className="pr-card">
                <div className="pr-card-hd">
                  <div className="pr-card-title">
                    <span className="pr-card-num">1</span>
                    Üst bilgiler
                  </div>
                  <span className="pr-card-hint">Mal kabul bağlantısı, tedarikçi (salt okunur), fatura alanları</span>
                </div>
                <div className="pr-card-body space-y-4">
                  <div>
                    <label className={cn(lbl, 'flex items-center gap-1')}>
                      <Link2 className="h-3.5 w-3.5 text-[var(--pr-blue)]" aria-hidden />
                      Mal kabul bağlantısı
                    </label>
                    <ProcurementSearchableSelect
                      value={makRef}
                      onChange={setMakRef}
                      options={makLinkOptions}
                      placeholder="İşlenmiş mal kabul seçiniz (zorunlu)"
                      searchPlaceholder="Belge numarası, tarih, cari veya kayıt tanımlayıcısı…"
                      disabled={receiptsLoading && postedReceipts.length === 0}
                      loading={receiptsLoading && postedReceipts.length === 0}
                      debounceMs={120}
                      searchHelp="Yalnızca işlenmiş (posted) mal kabul başlıkları listelenmektedir."
                      aria-label="Mal kabul bağlantısı"
                      className="w-full"
                      allowEmpty
                      emptyLabel="Seçimi kaldır"
                      emptyDescription="Bağlantı olmadan tedarikçi bilgisi getirilmez."
                    />
                  </div>

                  <div>
                    <label className={cn(lbl, 'flex items-center gap-1')} htmlFor="inv-supplier-ro">
                      <Building2 className="h-3.5 w-3.5 text-[var(--pr-blue)]" aria-hidden />
                      Tedarikçi (mal kabul üzerinden)
                    </label>
                    <input
                      id="inv-supplier-ro"
                      type="text"
                      readOnly
                      className={cn(inp, 'cursor-not-allowed bg-[var(--pr-paper)]/80 text-[var(--pr-ink-2)]')}
                      value={supplierReadonlyText}
                      aria-readonly="true"
                    />
                  </div>

                  <div>
                    <label className={cn(lbl, 'flex items-center gap-1')} htmlFor="inv-no">
                      <FileText className="h-3.5 w-3.5 text-[var(--pr-blue)]" aria-hidden />
                      Fatura numarası
                    </label>
                    <input
                      id="inv-no"
                      type="text"
                      className={inp}
                      value={invoiceNo}
                      onChange={(e) => setInvoiceNo(e.target.value)}
                      placeholder="Tedarikçi faturasındaki seri ve sıra no"
                    />
                    <p className="mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                      Bu alan tedarikçinin size kestiği faturada yazan resmi belge numarasıdır; sistem bu numarayı önceden
                      bilemez. İrsaliye veya iç belge numarası değil, fatura üzerindeki numarayı girin.
                    </p>
                  </div>

                  <div className="pr-grid-2 pr-grid-gap">
                    <div>
                      <label className={lbl} htmlFor="inv-date">
                        Fatura tarihi
                      </label>
                      <input
                        id="inv-date"
                        type="date"
                        className={inp}
                        value={invoiceDate}
                        onChange={(e) => setInvoiceDate(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className={lbl} htmlFor="inv-due">
                        Vade tarihi
                      </label>
                      <input
                        id="inv-due"
                        type="date"
                        className={inp}
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        aria-describedby="inv-due-hint"
                      />
                      <p id="inv-due-hint" className="mt-1 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                        Fatura tarihi ve ödeme koşuluna göre otomatik hesaplanır; farklı vade gerekiyorsa tarihi elle
                        değiştirebilirsiniz (fatura tarihi veya ödeme koşulu değişince yeniden hesaplanır).
                      </p>
                    </div>
                  </div>

                  <div className="pr-grid-2 pr-grid-gap">
                    <div>
                      <label className={lbl} htmlFor="inv-cur">
                        Para birimi
                      </label>
                      <ProcurementSearchableSelect
                        value={currency}
                        onChange={setCurrency}
                        options={currencyOptions}
                        placeholder="Para birimi seçiniz"
                        searchPlaceholder="Para birimi ara…"
                        aria-label="Para birimi"
                      />
                    </div>
                    <div>
                      <label className={lbl} htmlFor="inv-pay">
                        Ödeme koşulu
                      </label>
                      <ProcurementSearchableSelect
                        value={paymentTerms}
                        onChange={setPaymentTerms}
                        options={paymentOptions}
                        placeholder="Ödeme koşulu seçiniz"
                        searchPlaceholder="Ödeme koşulu ara…"
                        aria-label="Ödeme koşulu"
                      />
                    </div>
                  </div>

                  <div>
                    <label className={lbl} htmlFor="inv-doctype">
                      Fatura belge türü
                    </label>
                    <ProcurementSearchableSelect
                      value={docType}
                      onChange={setDocType}
                      options={docTypeOptions}
                      placeholder="Belge türü seçiniz"
                      searchPlaceholder="Belge türü ara…"
                      aria-label="Fatura belge türü"
                    />
                  </div>
                </div>
              </div>

              <div className="pr-card">
                <div className="pr-card-hd">
                  <div className="pr-card-title">
                    <span className="pr-card-num">2</span>
                    Seçilen mal kabul özeti
                  </div>
                  <span className="pr-card-hint">Bağlı belge satırları ve para birimi</span>
                </div>
                <div className="pr-card-body">
                  {!makRef ? (
                    <p className="text-xs text-[var(--pr-ink-3)]">
                      Özet bilgileri görüntülemek için üst bölümden mal kabul kaydı seçiniz.
                    </p>
                  ) : receiptsLoading && !selectedReceipt ? (
                    <p className="flex items-center gap-2 text-xs text-[var(--pr-ink-3)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--pr-blue)]" />
                      Kayıt yüklenmektedir…
                    </p>
                  ) : !selectedReceipt ? (
                    <p className="text-xs text-[var(--pr-ink-3)]">
                      İlgili mal kabul kaydına erişilememiştir. Verileri yenileyiniz veya belge listesinden yeniden
                      açınız.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--pr-ink-2)]">
                        <span>
                          <span className="text-[var(--pr-ink-3)]">Belge numarası: </span>
                          {selectedReceipt.document_no?.trim() || '—'}
                        </span>
                        <span>
                          <span className="text-[var(--pr-ink-3)]">Belge tarihi: </span>
                          {receiptDateDisplay(selectedReceipt.receipt_date)}
                        </span>
                        <span>
                          <span className="text-[var(--pr-ink-3)]">Para birimi: </span>
                          {(selectedReceipt.currency_code || 'TRY').trim()}
                        </span>
                      </div>
                      {(selectedReceipt.lines?.length ?? 0) === 0 ? (
                        <p className="text-xs text-[var(--pr-ink-3)]">Seçilen mal kabulda kalem satırı bulunmamaktadır.</p>
                      ) : (
                        <ul className="divide-y divide-[var(--pr-line)] rounded-lg border border-[var(--pr-line)] bg-[var(--pr-paper)]/40">
                          {(selectedReceipt.lines as PurchaseReceiptLineResponse[]).map((ln) => (
                            <li
                              key={ln.id}
                              className="flex flex-wrap items-baseline justify-between gap-2 px-2.5 py-2 text-[11px]"
                            >
                              <span className="font-mono text-[var(--pr-ink-3)]">Satır {ln.line_no}</span>
                              <span className="pr-mono tabular-nums text-[var(--pr-ink)]">
                                {Number(ln.line_amount || 0).toLocaleString('tr-TR', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}{' '}
                                {(selectedReceipt.currency_code || 'TRY').trim()}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="pr-card">
                <div className="pr-card-hd">
                  <div className="pr-card-title">
                    <span className="pr-card-num">3</span>
                    Fatura kalemleri
                  </div>
                  <span className="pr-card-hint">Muhasebe fişi ve kalem detayı (sistem entegrasyonu sonrası)</span>
                </div>
                <div className="pr-card-body">
                  <p className="text-center text-xs leading-relaxed text-[var(--pr-ink-3)]">
                    Ön muhasebe için üst bilgiler ve mal kabul bağlantısı kaydedilir; satır bazlı fatura kalemi grid&apos;i
                    ve genel muhasebe fişi üretimi sonraki adımda tamamlanacaktır. Tutar özeti sağ panel ve alt şeritte
                    (matrah, KDV, genel toplam) gösterilir.
                  </p>
                </div>
              </div>
            </div>

            <aside className="pr-side-panel" aria-label="Fatura giriş özeti">
              <div className="pr-mini-card">
                <div className="pr-mini-card-title">
                  <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
                  Fatura özeti
                </div>
                <div className="pr-summary-total-val pr-mono">
                  {makRef && selectedReceipt
                    ? makDisplayCurrency === 'TRY'
                      ? `₺${fmtMoneyTr(makTaxTotals.gross)}`
                      : `${fmtMoneyTr(makTaxTotals.gross)} ${makDisplayCurrency}`
                    : '—'}
                </div>
                <div className="pr-summary-label">
                  Genel toplam (KDV ve ÖTV dahil) — mal kabul satırlarından hesaplanır
                </div>
                <div className="mt-2 space-y-1 text-[11px] tabular-nums text-[var(--pr-ink-2)]">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Matrah (KDV hariç)</span>
                    <span className="pr-mono font-medium">
                      {makRef && selectedReceipt ? `${fmtMoneyTr(makTaxTotals.net)} ${makDisplayCurrency}` : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">KDV</span>
                    <span className="pr-mono">{makRef && selectedReceipt ? `${fmtMoneyTr(makTaxTotals.vat)}` : '—'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">ÖTV vb.</span>
                    <span className="pr-mono">{makRef && selectedReceipt ? `${fmtMoneyTr(makTaxTotals.otv)}` : '—'}</span>
                  </div>
                </div>
                <div className="mt-3 space-y-1.5 border-t border-[var(--pr-line)] pt-3 text-[12px]">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Tedarikçi</span>
                    <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                      {partnerId ? partnerLabel(partnerId, suppliers) : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Para birimi</span>
                    <span className="font-semibold">{makDisplayCurrency}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Mal kabul belgesi</span>
                    <span className="max-w-[55%] truncate text-right font-semibold text-[var(--pr-ink-2)]">
                      {selectedReceipt?.document_no?.trim() || (makRef ? `Kayıt ${makRef.slice(0, 8)}…` : '—')}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">Kalem sayısı</span>
                    <span className="font-semibold">{selectedReceipt?.lines?.length ?? 0}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pr-ink-3)]">İşlem durumu</span>
                    <span className="font-semibold text-[var(--pr-ink-3)]">Yeni</span>
                  </div>
                </div>
              </div>

              <div className="pr-mini-card">
                <div className="pr-mini-card-title">
                  <ClipboardList className="h-3.5 w-3.5" strokeWidth={2} />
                  Tamamlanma kontrolleri
                </div>
                {completionChecks.map((row) => (
                  <div key={row.label} className="pr-check-item">
                    <div className={cn('pr-check-icon', row.ok ? 'pr-ci-ok' : 'pr-ci-no')}>
                      {row.ok ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : null}
                    </div>
                    <span>{row.label}</span>
                  </div>
                ))}
              </div>
            </aside>
          </div>

          <div className="pr-sticky-footer">
            <div>
              <div className="text-[12.5px] text-[var(--pr-ink-3)]">Mal kabul — ödenecek referans (KDV dahil)</div>
              <div className="pr-footer-total-amt pr-mono">
                {!makRef
                  ? '—'
                  : receiptsLoading && !selectedReceipt
                    ? '…'
                    : `${fmtMoneyTr(makTaxTotals.gross)} ${makDisplayCurrency}`}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--pr-ink-3)]">
                Matrah {makRef && selectedReceipt && !receiptsLoading ? fmtMoneyTr(makTaxTotals.net) : '—'}{' '}
                {makDisplayCurrency} · KDV {makRef && selectedReceipt && !receiptsLoading ? fmtMoneyTr(makTaxTotals.vat) : '—'}{' '}
                {makDisplayCurrency}
              </p>
            </div>
            <div className="pr-footer-actions">
              <Link href={PROCUREMENT_FATURA_LISTE_HREF} className="pr-btn pr-btn-ghost pr-btn-sm">
                <ArrowLeft className="h-3.5 w-3.5" />
                Belge listesine dön
              </Link>
              <button
                type="button"
                className="pr-btn pr-btn-primary pr-btn-sm gap-1.5 opacity-60 !shadow-none"
                disabled
                title="Kayıt API’si kaldırıldı; yeni sürüm üzerinde çalışılıyor."
              >
                <Send className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                Faturayı kaydet (devre dışı)
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
