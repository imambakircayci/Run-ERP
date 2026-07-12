import { Truck } from 'lucide-react';

export function DespatchView() {
  return (
    <div className="eb-screen">
      <div className="card">
        <div className="eb-empty">
          <Truck size={36} strokeWidth={1.6} style={{ color: '#94a3b8', marginBottom: 10 }} />
          <h3>e-İrsaliye listesi</h3>
          <p>68 e-irsaliye belgesi. Tutar yerine sevk bilgileri (taşıyıcı, plaka, ürün adetleri) gösterilir.</p>
        </div>
      </div>
    </div>
  );
}
