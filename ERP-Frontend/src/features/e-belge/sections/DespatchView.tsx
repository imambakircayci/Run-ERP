import { Truck } from 'lucide-react';

/**
 * e-İrsaliye — HENÜZ UYGULANMADI.
 *
 * Bu ekran bilinçli olarak boş: NES e-irsaliye uçlarına (`/edespatch/...`)
 * bağlanılmadı. Gerçek veri gelene kadar sayı/tutar iddiasında BULUNMAZ.
 */
export function DespatchView() {
  return (
    <div className="eb-screen">
      <div className="card">
        <div className="eb-empty">
          <Truck size={36} strokeWidth={1.6} style={{ color: '#94a3b8', marginBottom: 10 }} />
          <h3>e-İrsaliye henüz bağlanmadı</h3>
          <p>
            Bu modül GİB e-İrsaliye entegrasyonu için ayrıldı; sevkiyat belgeleri (taşıyıcı, plaka, sevk miktarları)
            burada listelenecek. e-Fatura ve e-Arşiv akışları çalışır durumdadır.
          </p>
        </div>
      </div>
    </div>
  );
}
