/** Tarayıcı yazdır / PDF (Save as PDF) — ek paket gerektirmez.
 *  Tasarım: mockup "4A — Sade Antetli" (ortalı antet, bol boşluk, tek çizgi). */

export type QuotePrintLineRow = {
  lineNo: number;
  /** Kalem adı (4A tek sütun ürün/hizmet). */
  materialName: string;
  /** İsteğe bağlı kod — ada ince gri olarak eklenir. */
  materialCode?: string;
  qty: string;
  uom: string;
  /** Birim fiyat — sembolsüz (ör. "1.250,00"). */
  unitPriceEx: string;
  /** İskonto gösterimi — "%10", tutar ya da "–". */
  discountDisplay: string;
  /** Satır toplamı (KDV hariç, iskonto sonrası) — sembolsüz. */
  lineNetEx: string;
};

export type QuotePrintExchangeRow = { pair: string; value: string };
export type QuotePrintBankAccount = { label: string; iban: string };

export type QuotePrintPayload = {
  /** Antet: marka adı (ortalı logo yanında). */
  companyName: string;
  /** Antet altı ortalı iletişim satırları. */
  companyLines: string[];
  /** Doküman başlığı — varsayılan "TEKLİF". */
  title?: string;
  quoteNo: string;
  quoteDate: string;
  validUntil: string;
  currency: string;
  /** Müşteri (SAYIN) — ad + tek satır künye. */
  customerName: string;
  customerSubLine: string;
  lines: QuotePrintLineRow[];
  /** Kur bilgileri (ör. "KUR BİLGİLERİ · TCMB 12.07.2026") + satırlar. */
  exchangeLabel?: string;
  exchangeRows?: QuotePrintExchangeRow[];
  /** Toplamlar — sembollü (ör. "₺58.400,00"). */
  subtotalEx: string;
  discountTotal: string;
  discountIsZero?: boolean;
  otvTotal?: string;
  vatLabel: string;
  vatTotal: string;
  grandTotal: string;
  /** Açıklama / Ödeme / Teslimat blokları. */
  descriptionText?: string;
  paymentText?: string;
  deliveryText?: string;
  /** Banka bilgileri. */
  bankHeaderRight?: string;
  bankAccounts?: QuotePrintBankAccount[];
  /** İmza etiketleri. */
  preparedByLabel?: string;
  authorizedLabel?: string;
};

/**
 * Antet / banka / koşul metinleri henüz tenant (satış ayarları) verisine bağlı
 * değil; 4A mockup'ındaki örnek değerler varsayılan olarak kullanılır. Tenant
 * profili bağlandığında yalnızca burası (ve handlePrintQuote çağrısı) değişir.
 */
export const QUOTE_PRINT_COMPANY_DEFAULT = {
  name: 'RUN ERP',
  lines: [
    'RUN Teknoloji Yazılım A.Ş. · Maslak Mah. Büyükdere Cad. No:245 Kat:12, Sarıyer / İstanbul',
    '+90 212 000 00 00 · satis@runerp.com.tr · www.runerp.com.tr · V.D. Maslak 000 000 0000 · Mersis 0000-0000-0000-0000',
  ],
};

export const QUOTE_PRINT_TERMS_DEFAULT = {
  description: 'İşbu teklif yukarıdaki ürün ve hizmetleri kapsar. Kur farkları teslim gününe göre güncellenir.',
  payment: '%50 sipariş onayında, %50 teslimatta. Vade 30 gün. Fiyatlara KDV dahil değildir.',
  delivery: 'Onaydan itibaren 15 iş günü. Teslim: Alıcı deposu. Nakliye satıcıya aittir.',
};

export const QUOTE_PRINT_BANK_DEFAULT = {
  headerRight: 'Garanti BBVA · Maslak Şubesi · RUN Teknoloji Yazılım A.Ş. · SWIFT TGBATRISXXX',
  accounts: [
    { label: 'TL IBAN', iban: 'TR00 0000 0000 0000 0000 0000 00' },
    { label: 'USD IBAN', iban: 'TR00 0000 0000 0000 0000 0000 01' },
    { label: 'EUR IBAN', iban: 'TR00 0000 0000 0000 0000 0000 02' },
  ],
};

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildQuotePrintHtml(p: QuotePrintPayload): string {
  const title = p.title?.trim() || 'TEKLİF';
  const companyLines = p.companyLines
    .filter((l) => l && l.trim())
    .map((l) => `<div class="antet-line">${esc(l)}</div>`)
    .join('');

  const metaParts = [p.quoteNo, p.quoteDate, `Geçerlilik ${p.validUntil}`, p.currency]
    .filter((x) => x && String(x).trim() && String(x).trim() !== '—' ? true : x === p.currency)
    .map((x) => esc(String(x)));
  const metaLine = metaParts.join('&nbsp;&nbsp;·&nbsp;&nbsp;');

  const rows = p.lines
    .map((r) => {
      const codeTag = r.materialCode?.trim()
        ? ` <span class="code">${esc(r.materialCode)}</span>`
        : '';
      return `<tr>
      <td class="no">${String(r.lineNo).padStart(2, '0')}</td>
      <td class="name">${esc(r.materialName)}${codeTag}</td>
      <td class="num">${esc(r.qty)}</td>
      <td class="uom">${esc(r.uom)}</td>
      <td class="num">${esc(r.unitPriceEx)}</td>
      <td class="disc">${esc(r.discountDisplay)}</td>
      <td class="num total">${esc(r.lineNetEx)}</td>
    </tr>`;
    })
    .join('');

  const exchangeBlock =
    p.exchangeRows && p.exchangeRows.length
      ? `<div class="kur">
        <div class="kicker">${esc(p.exchangeLabel || 'KUR BİLGİLERİ')}</div>
        <div class="kur-rows">${p.exchangeRows
          .map(
            (e) => `<div class="kur-cell"><div class="kur-pair">${esc(e.pair)}</div><div class="kur-val">${esc(
              e.value,
            )}</div></div>`,
          )
          .join('')}</div>
      </div>`
      : '<div></div>';

  const otvRow =
    p.otvTotal && p.otvTotal.trim()
      ? `<div class="tot-row"><span>ÖTV</span><span>${esc(p.otvTotal)}</span></div>`
      : '';
  const discRow = p.discountIsZero
    ? ''
    : `<div class="tot-row"><span>İskonto</span><span class="neg">−${esc(p.discountTotal)}</span></div>`;

  const termCols = [
    { label: 'AÇIKLAMA', text: p.descriptionText },
    { label: 'ÖDEME', text: p.paymentText },
    { label: 'TESLİMAT', text: p.deliveryText },
  ]
    .filter((c) => c.text && c.text.trim())
    .map((c) => `<div class="term"><div class="kicker">${esc(c.label)}</div><p>${esc(c.text!)}</p></div>`)
    .join('');
  const termsBlock = termCols ? `<div class="terms">${termCols}</div>` : '';

  const bankBlock =
    p.bankAccounts && p.bankAccounts.length
      ? `<div class="bank">
        <div class="bank-head">
          <span class="kicker">BANKA BİLGİLERİ</span>
          ${p.bankHeaderRight ? `<span class="bank-right">${esc(p.bankHeaderRight)}</span>` : ''}
        </div>
        <div class="bank-rows">${p.bankAccounts
          .map(
            (a) => `<div class="bank-cell"><div class="bank-label">${esc(a.label)}</div><div class="iban">${esc(
              a.iban,
            )}</div></div>`,
          )
          .join('')}</div>
      </div>`
      : '';

  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"/><title>${esc(title)} ${esc(p.quoteNo)}</title>
<style>
:root{
  --ink:#0f172a; --body:#475569; --muted:#94a3b8; --faint:#cbd5e1;
  --line:#e2e8f0; --line-soft:#f1f5f9; --blue:#1560d0; --red:#dc2626;
  --mono:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;
}
@page { margin: 18mm; }
*{box-sizing:border-box;}
body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:var(--ink);margin:0;padding:24px;
  font-size:12px;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.sheet{max-width:760px;margin:0 auto;}
.kicker{font-size:9px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);}

/* Antet */
.antet{text-align:center;}
.brand{display:inline-flex;align-items:center;gap:12px;margin-bottom:14px;}
.brand-mark{width:34px;height:34px;border-radius:9px;background:var(--blue);color:#fff;
  font-weight:800;font-size:19px;display:flex;align-items:center;justify-content:center;}
.brand-name{font-size:21px;font-weight:700;letter-spacing:.16em;color:var(--ink);}
.antet-line{font-size:10.5px;color:var(--body);margin:1px 0;}
.rule{border:0;border-top:1px solid var(--line);margin:18px 0 0;}

/* Başlık */
.title{text-align:center;font-size:34px;font-weight:400;letter-spacing:.2em;color:var(--ink);
  margin:30px 0 12px;}
.meta{text-align:center;font-family:var(--mono);font-size:11px;letter-spacing:.04em;color:var(--body);}

/* Müşteri */
.sayin{margin-top:34px;}
.sayin .name{font-size:14.5px;font-weight:700;color:var(--ink);margin:5px 0 3px;}
.sayin .sub{font-size:11px;color:var(--body);}

/* Kalemler */
table{width:100%;border-collapse:collapse;margin-top:26px;}
thead th{font-size:9px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);
  border-bottom:1px solid var(--line);padding:0 8px 8px;text-align:left;}
tbody td{padding:11px 8px;border-bottom:1px solid var(--line-soft);vertical-align:top;font-size:12px;}
th.num,td.num,th.uom,td.uom,th.disc,td.disc{text-align:right;}
th.uom,td.uom,th.disc,td.disc{text-align:center;}
td.no{font-family:var(--mono);font-size:10px;color:var(--faint);width:26px;}
td.name{color:var(--ink);}
td.name .code{font-size:10px;color:var(--muted);margin-left:6px;}
td.num{font-family:var(--mono);color:#334155;white-space:nowrap;}
td.uom{color:var(--body);font-size:11px;}
td.disc{color:var(--body);font-family:var(--mono);font-size:11px;}
td.total{font-weight:700;color:var(--ink);}
th.name{width:auto;}

/* Kur + Toplamlar */
.mid{display:flex;justify-content:space-between;gap:32px;margin-top:26px;}
.kur{flex:1;}
.kur-rows{display:flex;gap:30px;margin-top:10px;}
.kur-pair{font-size:9px;letter-spacing:.06em;color:var(--muted);text-transform:uppercase;}
.kur-val{font-family:var(--mono);font-size:12px;color:#334155;margin-top:2px;}
.totals{width:300px;flex-shrink:0;}
.tot-row{display:flex;justify-content:space-between;padding:7px 0;font-size:12px;color:var(--body);}
.tot-row span:last-child{font-family:var(--mono);color:var(--ink);}
.tot-row .neg{color:var(--red);}
.tot-grand{display:flex;justify-content:space-between;align-items:baseline;
  border-top:1px solid var(--line);margin-top:4px;padding-top:12px;}
.tot-grand .lbl{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--ink);}
.tot-grand .val{font-family:var(--mono);font-size:19px;font-weight:700;color:var(--blue);}

/* Koşullar */
.terms{display:grid;grid-template-columns:repeat(3,1fr);gap:26px;margin-top:38px;}
.term p{margin:8px 0 0;font-size:11px;color:var(--body);line-height:1.55;}

/* Banka */
.bank{margin-top:30px;border-top:1px solid var(--line);padding-top:16px;}
.bank-head{display:flex;justify-content:space-between;align-items:baseline;gap:16px;}
.bank-right{font-size:10px;color:var(--muted);text-align:right;}
.bank-rows{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:14px;}
.bank-label{font-size:9px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);}
.iban{font-family:var(--mono);font-size:11px;color:#334155;margin-top:4px;letter-spacing:.02em;}

/* İmza */
.sign{display:flex;justify-content:flex-end;gap:56px;margin-top:64px;}
.sign-box{min-width:180px;border-top:1px solid var(--muted);padding-top:8px;text-align:center;
  font-size:10.5px;color:var(--body);}
</style></head><body>
<div class="sheet">
  <header class="antet">
    <div class="brand">
      <span class="brand-mark">${esc((p.companyName || 'R').trim().charAt(0) || 'R')}</span>
      <span class="brand-name">${esc(p.companyName)}</span>
    </div>
    ${companyLines}
    <hr class="rule"/>
  </header>

  <h1 class="title">${esc(title)}</h1>
  <div class="meta">${metaLine}</div>

  <section class="sayin">
    <div class="kicker">SAYIN</div>
    <div class="name">${esc(p.customerName)}</div>
    <div class="sub">${esc(p.customerSubLine)}</div>
  </section>

  <table>
    <thead><tr>
      <th class="no">#</th>
      <th class="name">Ürün / Hizmet</th>
      <th class="num">Mik.</th>
      <th class="uom">Birim</th>
      <th class="num">B.Fiyat</th>
      <th class="disc">İsk.</th>
      <th class="num">Tutar</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="mid">
    ${exchangeBlock}
    <div class="totals">
      <div class="tot-row"><span>Ara Toplam</span><span>${esc(p.subtotalEx)}</span></div>
      ${discRow}
      ${otvRow}
      <div class="tot-row"><span>${esc(p.vatLabel)}</span><span>${esc(p.vatTotal)}</span></div>
      <div class="tot-grand"><span class="lbl">Genel Toplam</span><span class="val">${esc(p.grandTotal)}</span></div>
    </div>
  </div>

  ${termsBlock}
  ${bankBlock}

  <div class="sign">
    <div class="sign-box">${esc(p.preparedByLabel || 'Hazırlayan')}</div>
    <div class="sign-box">${esc(p.authorizedLabel || 'Yetkili İmza & Kaşe')}</div>
  </div>
</div>
</body></html>`;
}

export function printQuoteDocument(p: QuotePrintPayload): void {
  const html = buildQuotePrintHtml(p);
  const w = window.open('', '_blank', 'noopener,noreferrer,width=960,height=1200');
  if (!w) return;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => {
    w.print();
  }, 250);
}
