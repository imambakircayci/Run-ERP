/** Tarayıcı yazdır / PDF (Save as PDF) — ek paket gerektirmez. */

export type QuotePrintLineRow = {
  lineNo: number;
  materialCode: string;
  materialName: string;
  qty: string;
  uom: string;
  unitPriceEx: string;
  discPct: string;
  discAmt: string;
  vatPct: string;
  otvPct: string;
  lineTotalInc: string;
};

export type QuotePrintPayload = {
  companyTitle: string;
  companyLines: string[];
  quoteNo: string;
  quoteDate: string;
  validUntil: string;
  customerLines: string[];
  paymentTerms: string;
  lines: QuotePrintLineRow[];
  subtotalEx: string;
  lineDisc: string;
  headerDisc: string;
  netEx: string;
  otvTotal: string;
  vatTotal: string;
  grandTotal: string;
  currency: string;
  notes: string;
  signatory?: string;
};

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildQuotePrintHtml(p: QuotePrintPayload): string {
  const rows = p.lines
    .map(
      (r) => `<tr>
      <td class="c">${r.lineNo}</td>
      <td>${esc(r.materialCode)}</td>
      <td>${esc(r.materialName)}</td>
      <td class="r">${esc(r.qty)}</td>
      <td class="c">${esc(r.uom)}</td>
      <td class="r">${esc(r.unitPriceEx)}</td>
      <td class="r">${esc(r.discPct)}</td>
      <td class="r">${esc(r.discAmt)}</td>
      <td class="r">${esc(r.vatPct)}</td>
      <td class="r">${esc(r.otvPct)}</td>
      <td class="r b">${esc(r.lineTotalInc)}</td>
    </tr>`,
    )
    .join('');
  const comp = p.companyLines.map((l) => `<div>${esc(l)}</div>`).join('');
  const cust = p.customerLines.map((l) => `<div>${esc(l)}</div>`).join('');
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"/><title>Satış Teklifi ${esc(p.quoteNo)}</title>
<style>
@page { margin: 16mm; }
body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:11px;color:#111;margin:0;padding:16px;}
h1{font-size:18px;margin:0 0 4px;}
h2{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#64748b;margin:16px 0 6px;border-bottom:1px solid #e2e8f0;padding-bottom:4px;}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px;}
.box{border:1px solid #e2e8f0;border-radius:8px;padding:10px;background:#f8fafc;}
table{width:100%;border-collapse:collapse;margin-top:8px;font-size:10px;}
th,td{border:1px solid #e2e8f0;padding:4px 6px;vertical-align:top;}
th{background:#f1f5f9;text-align:left;font-size:9px;text-transform:uppercase;color:#475569;}
td.r{text-align:right;}td.c{text-align:center;}td.b{font-weight:700;}
.tot{max-width:320px;margin-left:auto;margin-top:12px;font-size:10px;}
.sig{margin-top:36px;display:flex;justify-content:flex-end;}
.sigbox{border-top:1px solid #111;min-width:220px;padding-top:6px;text-align:center;font-size:10px;}
</style></head><body>
<h1>Satış Teklifi</h1>
<div style="color:#64748b;font-size:11px;">No: <strong>${esc(p.quoteNo)}</strong> · Tarih: ${esc(p.quoteDate)} · Geçerlilik: ${esc(p.validUntil)}</div>
<div class="grid2">
  <div class="box"><h2>Şirket</h2>${comp}</div>
  <div class="box"><h2>Müşteri</h2>${cust}</div>
</div>
<h2>Kalemler</h2>
<table><thead><tr>
<th class="c">#</th><th>Kod</th><th>Açıklama</th><th class="r">Miktar</th><th class="c">Birim</th>
<th class="r">Birim fiyat</th><th class="r">İsk.%</th><th class="r">İsk.tut</th><th class="r">KDV%</th><th class="r">ÖTV%</th><th class="r">Satır toplam</th>
</tr></thead><tbody>${rows}</tbody></table>
<div class="tot">
<div style="display:flex;justify-content:space-between"><span>Ara toplam (hariç)</span><span>${esc(p.subtotalEx)} ${esc(p.currency)}</span></div>
<div style="display:flex;justify-content:space-between"><span>Satır iskontoları</span><span>−${esc(p.lineDisc)} ${esc(p.currency)}</span></div>
<div style="display:flex;justify-content:space-between"><span>Başlık iskontosu</span><span>−${esc(p.headerDisc)} ${esc(p.currency)}</span></div>
<div style="display:flex;justify-content:space-between"><span>Net (hariç)</span><span>${esc(p.netEx)} ${esc(p.currency)}</span></div>
<div style="display:flex;justify-content:space-between"><span>ÖTV</span><span>${esc(p.otvTotal)} ${esc(p.currency)}</span></div>
<div style="display:flex;justify-content:space-between"><span>KDV</span><span>${esc(p.vatTotal)} ${esc(p.currency)}</span></div>
<div style="display:flex;justify-content:space-between;font-weight:800;font-size:12px;margin-top:6px"><span>Genel toplam</span><span>${esc(p.grandTotal)} ${esc(p.currency)}</span></div>
</div>
<h2>Ödeme koşulları</h2><p>${esc(p.paymentTerms || '—')}</p>
<h2>Notlar</h2><p style="white-space:pre-wrap;">${esc(p.notes || '—')}</p>
<div class="sig"><div class="sigbox">${esc(p.signatory || 'Yetkili adı / ünvan')}</div></div>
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
