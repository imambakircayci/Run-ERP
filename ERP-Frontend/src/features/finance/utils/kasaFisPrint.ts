/** Tarayıcıda kasa fişi slip çıktısı (verilen HTML düzenine uygun). */

import type { BankAccountRow, CashJournalRow } from '@/features/finance/services/accountingSetupApi';
import type { VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';

export type KasaFisPrintPayload = {
  companyName: string;
  companyDetailLines: string[];
  isTahsilat: boolean;
  fisNoDisplay: string;
  documentDateTr: string;
  documentTime: string;
  tutarEtiket: string;
  tutarYazi: string;
  tutarRakam: string;
  ilgiliKisi: string;
  belgeTarihi: string;
  odemeSekli: string;
  fisNoTablo: string;
  kasaHesap: string;
  donem: string;
  kasiyer: string;
  aciklama: string;
  footerLeft: string;
  footerRight: string;
  /** Varsayılan kasa slip; banka fişi için başlık ve hesap etiketi değişir. */
  slipKind?: 'kasa' | 'banka';
};

export type KasaFisBranchMeta = {
  code: string;
  name: string;
  description?: string | null;
} | null;

const KASA_FIS_PRINT_STYLES = `*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',-apple-system,sans-serif;background:#e8e4df;color:#111;padding:16px 12px 28px;box-sizing:border-box;min-height:100vh}.screen-bar{max-width:210mm;width:100%;margin:0 auto 12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;box-sizing:border-box}.sb-left{display:flex;align-items:center;gap:8px}.sb-dot{width:9px;height:9px;border-radius:50%;background:#3C3489}.sb-title{font-size:13px;font-weight:500}.sb-sub{font-size:11px;color:#6b6b6b}.sb-right{display:flex;gap:8px}.btn-p{background:#1a1a1a;color:#fff;border:none;border-radius:6px;padding:8px 18px;font-size:12px;font-weight:500;cursor:pointer;font-family:inherit;display:flex;align-items:center;gap:6px}.btn-p:hover{background:#333}.btn-b{background:#534AB7;color:#fff;border:none;border-radius:6px;padding:8px 18px;font-size:12px;font-weight:500;cursor:pointer;font-family:inherit}.btn-b:hover{opacity:.88}.fis-wrap{max-width:210mm;width:100%;margin:0 auto;box-sizing:border-box}.fis{background:#fff;border:.5px solid rgba(0,0,0,.15);margin-bottom:16px;page-break-inside:avoid;position:relative;box-sizing:border-box;display:flex;flex-direction:column;min-height:297mm;width:210mm;max-width:100%;margin-left:auto;margin-right:auto}.fis::before{content:'';position:absolute;left:0;top:0;bottom:0;width:5px}.fis.tahsilat::before{background:#0a5c3c}.fis.odeme::before{background:#7a1f0c}.fis-ic{padding:20px 24px 18px 28px;box-sizing:border-box;flex:1 1 auto;display:flex;flex-direction:column;min-height:0}.fis-alt{flex-shrink:0;margin-top:auto;width:100%;display:flex;flex-direction:column}.fis-ust{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:12px;border-bottom:1.5px solid #111;margin-bottom:14px}.firma-adi{font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.02em}.firma-detay{font-size:9px;color:#555;margin-top:3px;line-height:1.65}.fis-tip-blok{text-align:right}.fis-tip{font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;line-height:1}.fis.tahsilat .fis-tip{color:#0a5c3c}.fis.odeme .fis-tip{color:#7a1f0c}.fis-no{font-size:10px;color:#555;margin-top:4px}.fis-tar{font-size:10px;color:#888;margin-top:1px}.tutar-bant{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;margin-bottom:14px;border:1px solid}.fis.tahsilat .tutar-bant{border-color:#0a5c3c;background:#f0faf5}.fis.odeme .tutar-bant{border-color:#7a1f0c;background:#fdf3ef}.tutar-etiket{font-size:9.5px;font-weight:600;text-transform:uppercase;letter-spacing:.07em;color:#555}.tutar-rakam{font-size:26px;font-weight:800;letter-spacing:-.03em;font-variant-numeric:tabular-nums}.fis.tahsilat .tutar-rakam{color:#0a5c3c}.fis.odeme .tutar-rakam{color:#7a1f0c}.tutar-yazi{font-size:10px;color:#777;margin-top:3px}.detay-tablo{width:100%;border-collapse:collapse;margin-bottom:14px;font-size:11px}.detay-tablo tr{border-bottom:.5px solid #e8e8e8}.detay-tablo tr:last-child{border-bottom:none}.detay-tablo td{padding:5px 0;vertical-align:top}.detay-tablo td.etiket{width:130px;font-size:9.5px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:#888;padding-right:12px;white-space:nowrap}.detay-tablo td.deger{font-size:11.5px;font-weight:500;color:#111}.aciklama-alan{border:.5px solid #d0d0d0;padding:8px 10px;min-height:36px;margin-bottom:0;background:#fafafa}.aciklama-etiket{font-size:9px;font-weight:600;text-transform:uppercase;letter-spacing:.07em;color:#888;margin-bottom:4px}.aciklama-metin{font-size:11.5px;color:#111}.imza-cift{display:grid;grid-template-columns:1fr 1fr;gap:20px;padding:14px 28px 0;border-top:.5px solid #ddd;margin-top:0}.imza-kutu{text-align:center}.imza-unvan{font-size:9px;font-weight:600;text-transform:uppercase;letter-spacing:.07em;color:#888;margin-bottom:22px}.imza-cizgi{border-top:.5px solid #999;padding-top:5px;font-size:9px;color:#aaa}.fis-footer{padding:7px 28px;background:#f8f8f8;border-top:.5px solid #e8e8e8;display:flex;justify-content:space-between;align-items:center;flex-shrink:0}.ff-metin{font-size:9px;color:#bbb}@media print{html,body{width:100%;min-height:100%;margin:0;padding:0;background:#fff!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}.screen-bar{display:none!important}.fis-wrap{width:100%;max-width:100%;margin:0;padding:0}.fis{border:1px solid #ccc;margin:0 0 0;max-width:100%;width:100%;page-break-inside:avoid;page-break-after:always;min-height:287mm;display:flex;flex-direction:column;box-sizing:border-box}.fis:last-of-type{margin-bottom:0;page-break-after:auto}.fis-ic{flex:1 1 auto;display:flex;flex-direction:column;min-height:0;padding:9mm 11mm 4mm;box-sizing:border-box}.fis-alt{margin-top:auto}.fis-ust{padding-bottom:8px;margin-bottom:11px}.firma-adi{font-size:12px}.firma-detay{font-size:8.5px;line-height:1.5}.fis-tip{font-size:12px}.fis-no,.fis-tar{font-size:9.5px}.tutar-bant{padding:8mm 10mm;margin-bottom:11px}.tutar-etiket{font-size:9px}.tutar-rakam{font-size:22px}.tutar-yazi{font-size:9.5px}.detay-tablo{font-size:10.5px;margin-bottom:11px}.detay-tablo td{padding:3px 0}.detay-tablo td.etiket{font-size:8.5px;width:32mm;padding-right:8px}.detay-tablo td.deger{font-size:10.5px}.aciklama-alan{padding:6mm 8mm;min-height:18mm;margin-bottom:0;flex:0 0 auto}.aciklama-etiket{font-size:8.5px}.aciklama-metin{font-size:10.5px}.imza-cift{gap:14mm;padding:10px 11mm 0;border-top:.5px solid #ddd;margin-top:0}.imza-unvan{font-size:8.5px;margin-bottom:14mm}.imza-cizgi{font-size:8.5px}.fis-footer{padding:4mm 11mm;flex-shrink:0}.ff-metin{font-size:8px}@page{size:A4 portrait;margin:5mm}}`;

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const BIRLER = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const ONLAR = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];

function threeDigitTr(n: number): string {
  const y = Math.floor(n / 100);
  const o = Math.floor((n % 100) / 10);
  const b = n % 10;
  let s = '';
  if (y === 1) s = 'yüz';
  else if (y > 1) s = `${BIRLER[y]} yüz`;
  if (o) s += (s ? ' ' : '') + ONLAR[o];
  if (b) s += (s ? ' ' : '') + BIRLER[b];
  return s.trim();
}

function intToTrWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n === 0) return 'sıfır';
  const scales = ['', 'bin', 'milyon', 'milyar', 'trilyon'];
  const parts: string[] = [];
  let rem = Math.floor(n);
  let i = 0;
  while (rem > 0 && i < scales.length) {
    const chunk = rem % 1000;
    if (chunk) {
      let w = threeDigitTr(chunk);
      if (i === 1) {
        w = chunk === 1 ? 'bin' : `${w} bin`;
      } else if (i > 1) {
        w = `${w} ${scales[i]}`;
      }
      parts.unshift(w);
    }
    rem = Math.floor(rem / 1000);
    i += 1;
  }
  return parts.join(' ');
}

function capitalizeTr(s: string): string {
  if (!s) return s;
  return s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);
}

const CURRENCY_NAMES: Record<string, string> = {
  TRY: 'Türk Lirası',
  USD: 'ABD Doları',
  EUR: 'Euro',
  GBP: 'İngiliz Sterlini',
};

/** Belge PB tutarı için kısa yazıyla ifade (TRY ise Türkçe kelime; diğerlerinde sade tutar). */
export function kasaFisAmountWords(amount: number, currency: string): string {
  const cur = currency.trim().toUpperCase();
  if (!Number.isFinite(amount)) return '—';
  if (cur !== 'TRY') {
    const label = CURRENCY_NAMES[cur] ?? cur;
    return `${amount.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${label}`;
  }
  const whole = Math.floor(amount);
  const cents = Math.round((amount - whole) * 100);
  let w = capitalizeTr(intToTrWords(whole)) + ' Türk Lirası';
  if (cents > 0) {
    w += ' ' + intToTrWords(cents) + ' kuruş';
  }
  return w;
}

function ymdToTrDots(ymd: string): string {
  const p = ymd.trim().split('-');
  if (p.length !== 3) return ymd.trim() || '—';
  const [y, m, d] = p;
  if (!y || !m || !d) return ymd.trim() || '—';
  return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
}

function donemFromYmd(ymd: string): string {
  const p = ymd.trim().split('-').map(Number);
  if (p.length < 2 || !p[0] || !p[1]) return '—';
  const dt = new Date(p[0], p[1] - 1, p[2] || 1);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
}

function voucherDocumentYmd(v: VoucherEntryResponse): string {
  const d = v.document_date as unknown as string;
  if (!d) return '';
  if (typeof d === 'string' && d.length >= 10) return d.slice(0, 10);
  return String(d).slice(0, 10);
}

function formatVoucherDocTimeForPrint(v: VoucherEntryResponse): string {
  const t = v.document_time;
  if (t == null || String(t).trim() === '') return '—';
  const s = String(t);
  const m = s.match(/(\d{1,2}):(\d{2})/);
  if (m) return `${m[1]!.padStart(2, '0')}:${m[2]}`;
  return '—';
}

function formatTrAmountForSlip(amountRaw: string, currency: string): string {
  const n = Number(String(amountRaw).replace(/\s/g, '').replace(',', '.'));
  const val = Number.isFinite(n) ? n : 0;
  const cur = currency.length === 3 ? currency.toUpperCase() : 'TRY';
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: cur,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val);
  } catch {
    return `${val.toFixed(2)} ${currency}`;
  }
}

/**
 * Fişin **kasa kenarında** para girişi olup olmadığı.
 *
 * dc_indicator kasa kenarını gösterir: "B" giriş, "A" çıkış. Virman fişlerinde
 * dc_indicator NULL'dur; yön `virman_from_bank` ile taşınır (true → Banka → Kasa,
 * yani kasaya giriş). Yalnızca dc_indicator'a bakan kod virmanı ne giriş ne çıkış
 * sayar; bu yüzden defter özeti ve borç/alacak sütunu bu ortak yardımcıyı kullanır.
 */
export function kasaVoucherIsInflow(v: VoucherEntryResponse): boolean {
  const dc = (v.dc_indicator ?? '').trim();
  if (dc === 'A') return false;
  if (dc === 'B') return true;
  if (v.voucher_type === 'VIRMAN_CASH_BANK') return v.virman_from_bank === true;
  return true;
}

/**
 * Fişin **banka kenarında** para girişi olup olmadığı.
 *
 * dc_indicator banka kenarı için de "B" giriş / "A" çıkış anlamındadır; fark yalnızca
 * virmandadır: virman_from_bank=false (Kasa → Banka) bankaya giriş, true (Banka → Kasa)
 * bankadan çıkıştır — yani kasa kenarının tam tersi.
 */
export function bankaVoucherIsInflow(v: VoucherEntryResponse): boolean {
  const dc = (v.dc_indicator ?? '').trim();
  if (dc === 'A') return false;
  if (dc === 'B') return true;
  if (v.voucher_type === 'VIRMAN_CASH_BANK') return v.virman_from_bank === false;
  return true;
}

const voucherIsTahsilat = kasaVoucherIsInflow;

/**
 * Kayıtlı fiş (API) + seçili kasa defteri / şube ile kasa fişi slip payload'ı.
 */
export function buildKasaFisPrintPayloadFromVoucher(
  v: VoucherEntryResponse,
  opts: {
    journal: CashJournalRow | null;
    branch: KasaFisBranchMeta;
    authDisplay: string;
  },
): KasaFisPrintPayload {
  const isTahsilat = voucherIsTahsilat(v);
  const br = opts.branch;
  const companyName = br?.name?.trim() || 'Firma / şube (tanımlı değil)';
  const companyDetailLines = [br ? `${br.code} — ${br.name}` : '', br?.description?.trim() ?? ''].filter(Boolean);
  const docNorm = voucherDocumentYmd(v);
  const docDateTr = docNorm ? ymdToTrDots(docNorm) : '—';
  const docNum = v.document_number_10?.trim();
  const fisNo = docNum ? `${v.fiscal_year}/${v.series_code}/${docNum}` : `Taslak — ${v.series_code} / ${v.fiscal_year}`;
  const docTime = formatVoucherDocTimeForPrint(v);
  const cur = (v.currency_code ?? 'TRY').trim().toUpperCase() || 'TRY';
  const headerAmountDoc = Number(String(v.amount_local).replace(/\s/g, '').replace(',', '.'));
  const parsedAmt = Number.isFinite(headerAmountDoc) ? headerAmountDoc : 0;
  const ilgiliKisi =
    (v.header_text && v.header_text.trim()) || v.lines?.map((l) => (l.description ?? '').trim()).find(Boolean) || '—';
  const lineDesc = v.lines?.map((l) => (l.description ?? '').trim()).find(Boolean) || '—';
  const kasaRow = opts.journal;
  const kasaHesap = kasaRow ? `${kasaRow.name} — ${(kasaRow.currency_code ?? '').toUpperCase() || '—'}` : '—';
  const kasiyer = v.created_by_display?.trim() || opts.authDisplay?.trim() || '—';
  const olusturFooter = `${docDateTr} ${docTime} · Kopya 1 / 1`;
  return {
    companyName,
    companyDetailLines: companyDetailLines.length ? companyDetailLines : ['—'],
    isTahsilat,
    fisNoDisplay: fisNo,
    documentDateTr: docDateTr,
    documentTime: docTime,
    tutarEtiket: isTahsilat ? 'Tahsil Edilen Tutar' : 'Ödenen Tutar',
    tutarYazi: kasaFisAmountWords(parsedAmt, cur),
    tutarRakam: formatTrAmountForSlip(v.amount_local, cur),
    ilgiliKisi,
    belgeTarihi: docDateTr,
    odemeSekli: 'Nakit',
    fisNoTablo: fisNo,
    kasaHesap,
    donem: docNorm ? donemFromYmd(docNorm) : '—',
    kasiyer,
    aciklama: v.header_text?.trim() || lineDesc || '—',
    footerLeft: `${companyName} · ${kasaHesap}`,
    footerRight: `Oluşturulma: ${olusturFooter}`,
  };
}

export function buildBankaFisPrintPayloadFromVoucher(
  v: VoucherEntryResponse,
  opts: {
    bankAccount: BankAccountRow | null;
    branch: KasaFisBranchMeta;
    authDisplay: string;
  },
): KasaFisPrintPayload {
  const base = buildKasaFisPrintPayloadFromVoucher(v, { journal: null, branch: opts.branch, authDisplay: opts.authDisplay });
  const cur = (v.currency_code ?? 'TRY').trim().toUpperCase() || 'TRY';
  const ba = opts.bankAccount;
  const bankLine = ba
    ? `${ba.name} — ${ba.code}${cur ? ` · ${cur}` : ''}`
    : cur
      ? `— · ${cur}`
      : '—';
  return {
    ...base,
    // base.isTahsilat kasa kenarına göre hesaplanır; banka slipinde virman yönü terstir.
    isTahsilat: bankaVoucherIsInflow(v),
    kasaHesap: bankLine,
    odemeSekli: 'Banka / Havale – EFT',
    footerLeft: `${base.companyName} · ${bankLine}`,
    slipKind: 'banka',
  };
}

function buildFisBody(p: KasaFisPrintPayload, cls: 'tahsilat' | 'odeme'): string {
  const isBank = p.slipKind === 'banka';
  const fisBaslik =
    cls === 'tahsilat'
      ? isBank
        ? 'Banka Tahsilat Fişi'
        : 'Kasa Tahsilat Fişi'
      : isBank
        ? 'Banka Ödeme Fişi'
        : 'Kasa Ödeme Fişi';
  const hesapEtiket = isBank ? 'Banka Hesabı' : 'Kasa Hesabı';
  const imzaL = cls === 'tahsilat' ? 'Teslim Eden' : 'Teslim Alan';
  const imzaR = cls === 'tahsilat' ? 'Teslim Alan (Oluşturan)' : 'Ödeyen (Oluşturan)';
  return `
  <div class="fis ${cls}">
    <div class="fis-ic">
      <div class="fis-ust">
        <div>
          <div class="firma-adi">${esc(p.companyName)}</div>
          <div class="firma-detay">${p.companyDetailLines.map(esc).join('<br>')}</div>
        </div>
        <div class="fis-tip-blok">
          <div class="fis-tip">${esc(fisBaslik)}</div>
          <div class="fis-no">No: ${esc(p.fisNoDisplay)}</div>
          <div class="fis-tar">${esc(p.documentDateTr)} &nbsp;·&nbsp; ${esc(p.documentTime)}</div>
        </div>
      </div>
      <div class="tutar-bant">
        <div>
          <div class="tutar-etiket">${esc(p.tutarEtiket)}</div>
          <div class="tutar-yazi">${esc(p.tutarYazi)}</div>
        </div>
        <div class="tutar-rakam">${esc(p.tutarRakam)}</div>
      </div>
      <table class="detay-tablo">
        <tr>
          <td class="etiket">İlgili Kişi / Firma</td>
          <td class="deger">${esc(p.ilgiliKisi)}</td>
          <td class="etiket" style="padding-left:24px">Belge Tarihi</td>
          <td class="deger">${esc(p.belgeTarihi)}</td>
        </tr>
        <tr>
          <td class="etiket">Ödeme Şekli</td>
          <td class="deger">${esc(p.odemeSekli)}</td>
          <td class="etiket" style="padding-left:24px">Fiş No</td>
          <td class="deger">${esc(p.fisNoTablo)}</td>
        </tr>
        <tr>
          <td class="etiket">${esc(hesapEtiket)}</td>
          <td class="deger">${esc(p.kasaHesap)}</td>
          <td class="etiket" style="padding-left:24px">Dönem</td>
          <td class="deger">${esc(p.donem)}</td>
        </tr>
        <tr>
          <td class="etiket">Oluşturan</td>
          <td class="deger" colspan="3">${esc(p.kasiyer)}</td>
        </tr>
      </table>
      <div class="aciklama-alan">
        <div class="aciklama-etiket">Açıklama</div>
        <div class="aciklama-metin">${esc(p.aciklama)}</div>
      </div>
    </div>
    <div class="fis-alt">
      <div class="imza-cift">
        <div class="imza-kutu">
          <div class="imza-unvan">${esc(imzaL)}</div>
          <div class="imza-cizgi">Ad Soyad &nbsp;/&nbsp; İmza &nbsp;/&nbsp; Tarih</div>
        </div>
        <div class="imza-kutu">
          <div class="imza-unvan">${esc(imzaR)}</div>
          <div class="imza-cizgi">Ad Soyad &nbsp;/&nbsp; İmza &nbsp;/&nbsp; Tarih</div>
        </div>
      </div>
      <div class="fis-footer">
        <span class="ff-metin">${esc(p.footerLeft)}</span>
        <span class="ff-metin">${esc(p.footerRight)}</span>
      </div>
    </div>
  </div>`;
}

export function buildKasaFisPrintHtml(p: KasaFisPrintPayload | KasaFisPrintPayload[]): string {
  const list = Array.isArray(p) ? p : [p];
  const fisInner = list
    .map((one) => buildFisBody(one, one.isTahsilat ? 'tahsilat' : 'odeme'))
    .join('');
  const sub =
    list.length > 1
      ? `${list.length} fiş — listeden seçim`
      : 'Tahsilat ve ödeme fişleri';
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/><title>Kasa Fişi Çıktısı</title><style>${KASA_FIS_PRINT_STYLES}</style></head><body>
<div class="screen-bar">
  <div class="sb-left"><div class="sb-dot"></div><div><div class="sb-title">Kasa Fişi Çıktısı</div><div class="sb-sub">${esc(sub)}</div></div></div>
  <div class="sb-right">
    <button type="button" class="btn-p" onclick="window.print()">
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="3" y="6" width="10" height="7" rx="1" stroke="white" stroke-width="1.4"/>
        <path d="M5 6V3.5A1.5 1.5 0 016.5 2h3A1.5 1.5 0 0111 3.5V6" stroke="white" stroke-width="1.4"/>
        <path d="M5 11h6" stroke="white" stroke-width="1.4" stroke-linecap="round"/>
      </svg>
      Yazdır
    </button>
    <button type="button" class="btn-b" onclick="window.print()">PDF olarak kaydet</button>
  </div>
</div>
<div class="fis-wrap">${fisInner}</div>
</body></html>`;
}

export function printKasaFisSlip(p: KasaFisPrintPayload | KasaFisPrintPayload[]): void {
  const html = buildKasaFisPrintHtml(p);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank', 'noopener,noreferrer,width=800,height=1100');
  if (!w) {
    URL.revokeObjectURL(url);
    return;
  }
  const revoke = () => URL.revokeObjectURL(url);
  if (w.document.readyState === 'complete') {
    queueMicrotask(revoke);
  } else {
    w.addEventListener('load', revoke, { once: true });
  }
  w.focus();
}
