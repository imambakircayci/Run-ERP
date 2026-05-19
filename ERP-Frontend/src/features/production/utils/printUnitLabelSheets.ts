import type { ProductionOrderDTO, ProductionOrderUnitDTO } from '@/features/production/services/productionApi';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Seçilen birim barkodları için tarayıcı yazdır penceresi — QR + mamul + sipariş özeti.
 */
export async function printProductionUnitLabels(order: ProductionOrderDTO, units: ProductionOrderUnitDTO[]): Promise<void> {
  if (order.status === 'PLANNED') return;
  if (units.length === 0) return;
  const QRCode = await import('qrcode');

  const sorted = [...units].sort((a, b) => a.unit_index - b.unit_index);
  const blocks: string[] = [];
  for (const u of sorted) {
    const qrDataUrl = await QRCode.toDataURL(u.barcode_value, { width: 200, margin: 1, errorCorrectionLevel: 'M' });
    const matLine = [order.material_name || '—', order.material_number ? `(${order.material_number})` : '']
      .filter(Boolean)
      .join(' ');
    const soParts: string[] = [];
    if (order.sales_order_document_no_snapshot) soParts.push(`Belge: ${order.sales_order_document_no_snapshot}`);
    if (order.sales_order_partner_name || order.sales_order_partner_code) {
      soParts.push(
        `Cari: ${[order.sales_order_partner_code, order.sales_order_partner_name].filter(Boolean).join(' — ')}`,
      );
    }
    if (order.sales_order_line_no_snapshot != null && order.sales_order_line_no_snapshot !== undefined) {
      soParts.push(`Satır: ${order.sales_order_line_no_snapshot}`);
    }
    if (order.source_sales_order_id) soParts.push(`Sipariş ID: ${order.source_sales_order_id}`);
    const soBlock = soParts.length ? `<div class="so">${soParts.map((x) => `<div>${esc(x)}</div>`).join('')}</div>` : '';

    blocks.push(`
      <section class="label">
        <div class="mat">${esc(matLine)}</div>
        <div class="qr"><img alt="" src="${qrDataUrl}" width="200" height="200" /></div>
        <div class="bc">${esc(u.barcode_value)}</div>
        ${soBlock}
        <div class="meta">Emir: ${esc(order.order_no)} · Birim #${u.unit_index} · ${esc(String(u.quantity).replace('.', ','))} ad.</div>
      </section>
    `);
  }

  const html = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>Birim barkodları — ${esc(order.order_no)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    body { font-family: system-ui, Segoe UI, sans-serif; color: #0f172a; }
    .label {
      break-inside: avoid;
      page-break-inside: avoid;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 16px;
      margin-bottom: 20px;
      max-width: 420px;
    }
    .mat { font-size: 14px; font-weight: 700; text-align: center; margin-bottom: 10px; line-height: 1.35; }
    .qr { text-align: center; margin: 8px 0; }
    .bc { font-family: ui-monospace, monospace; font-size: 11px; text-align: center; word-break: break-all; color: #64748b; margin-bottom: 10px; }
    .so { font-size: 11px; color: #334155; text-align: center; line-height: 1.45; margin-top: 8px; border-top: 1px dashed #e2e8f0; padding-top: 8px; }
    .meta { font-size: 10px; color: #94a3b8; text-align: center; margin-top: 10px; }
    @media print {
      .label { border-color: #cbd5e1; }
    }
  </style>
</head>
<body>
${blocks.join('\n')}
<script>window.onload = () => { window.print(); };</script>
</body>
</html>`;

  const w = window.open('', '_blank');
  if (!w) return;
  w.document.open();
  w.document.write(html);
  w.document.close();
}
