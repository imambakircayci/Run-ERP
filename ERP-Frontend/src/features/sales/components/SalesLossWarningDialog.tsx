'use client';

import ConfirmDialog from '@/components/ui/ConfirmDialog';
import type { SalesProfitabilityComputedRow } from '@/features/sales/utils/salesProfitability';

function fmt(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function parsePrice(raw: string | number | null | undefined): number {
  const n = Number(String(raw ?? '0').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

type Props = {
  open: boolean;
  /** profitTry < 0 olan kar/zarar satırları. */
  lossRows: SalesProfitabilityComputedRow[];
  saving?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Satış siparişi / teklifi kaydedilmeden önce, malzeme alış fiyatının altında
 * satılan kalemleri (alış fiyatı · satış fiyatı · toplam zarar) listeleyen uyarı popup'ı.
 */
export function SalesLossWarningDialog({ open, lossRows, saving, onConfirm, onCancel }: Props) {
  const totalLoss = lossRows.reduce((s, r) => s + (r.profitTry != null ? -r.profitTry : 0), 0);

  return (
    <ConfirmDialog
      open={open}
      tone="danger"
      title="Zararına satış uyarısı"
      description={`${lossRows.length} kalem, malzeme alış fiyatının altında satılıyor. Yine de kaydetmek istiyor musunuz?`}
      confirmLabel="Yine de kaydet"
      cancelLabel="Vazgeç"
      loading={saving}
      onConfirm={onConfirm}
      onClose={onCancel}
    >
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-slate-50 text-slate-500">
              <th className="px-2.5 py-1.5 font-semibold">Malzeme</th>
              <th className="px-2.5 py-1.5 text-right font-semibold">Alış fiyatı</th>
              <th className="px-2.5 py-1.5 text-right font-semibold">Satış fiyatı</th>
              <th className="px-2.5 py-1.5 text-right font-semibold">Zarar (₺)</th>
            </tr>
          </thead>
          <tbody>
            {lossRows.map((r) => {
              const purchaseUnit = parsePrice(r.material.purchase_price);
              const salesUnit = r.quantity > 0 ? r.salesLineDocument / r.quantity : 0;
              const loss = r.profitTry != null ? -r.profitTry : 0;
              return (
                <tr key={r.material.id} className="border-t border-slate-200">
                  <td className="px-2.5 py-1.5">
                    <span className="font-medium text-slate-700">{r.material.material_number}</span>
                    <span className="text-slate-500"> · {r.material.name}</span>
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-600">
                    {fmt(purchaseUnit)}
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-600">
                    {fmt(salesUnit)}
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-mono font-semibold tabular-nums text-rose-600">
                    -{fmt(loss)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-300 bg-slate-50">
              <td className="px-2.5 py-1.5 font-semibold text-slate-600" colSpan={3}>
                Toplam zarar
              </td>
              <td className="px-2.5 py-1.5 text-right font-mono font-bold tabular-nums text-rose-600">
                -{fmt(totalLoss)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </ConfirmDialog>
  );
}
