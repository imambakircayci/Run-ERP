import { useCallback, useEffect, useState } from 'react';
import { Info, Loader2, RefreshCw } from 'lucide-react';
import type { ErrorRow } from '../types';
import { fetchErrors } from '../services/ebelgeApi';

export function ErrorsView() {
  const [rows, setRows] = useState<ErrorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await fetchErrors();
      if (!res.configured) {
        setNotice(res.message ?? 'e-Belge entegratörü yapılandırılmamış.');
        setRows([]);
      } else if (res.ok === false) {
        setNotice(res.message ?? 'NES bağlantısı başarısız.');
        setRows([]);
      } else {
        setRows(res.items);
      }
    } catch {
      setNotice('Hata kuyruğu alınamadı.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="eb-screen">
      <div className="card">
        <div className="card-head">
          <span className="card-title">Hata kuyruğu — manuel müdahale gerekiyor</span>
          <span className="card-sub">{loading ? 'yükleniyor…' : `${rows.length} belge`}</span>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            <button className="btn" onClick={() => void load()} disabled={loading}>
              {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              Yenile
            </button>
          </div>
        </div>

        {notice ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', fontSize: 12.5, color: 'var(--ink-2)' }}>
            <Info size={15} style={{ color: 'var(--primary)', flexShrink: 0 }} />
            {notice}
          </div>
        ) : null}

        <div className="table-scroll">
          <table className="dense">
            <thead>
              <tr>
                <th>BELGE</th>
                <th>TİP</th>
                <th>MÜŞTERİ</th>
                <th>HATA AÇIKLAMASI</th>
                <th>TARİH</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className="row-rejected">
                  <td>
                    <strong className="mono" style={{ color: 'var(--error)' }}>
                      {e.no}
                    </strong>
                  </td>
                  <td>
                    <span className={`pill ${e.typePill}`}>{e.type}</span>
                  </td>
                  <td>{e.customer}</td>
                  <td style={{ fontSize: 11.5 }}>{e.description}</td>
                  <td className="mono" style={{ color: 'var(--ink-3)', fontSize: 10.5 }}>
                    {e.firstAttempt}
                  </td>
                  <td>
                    <button className="btn">{e.actionLabel}</button>
                  </td>
                </tr>
              ))}
              {loading ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Loader2 className="animate-spin" /> Yükleniyor…
                    </span>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                    {notice ? 'Görüntülenecek kayıt yok.' : 'Hata kuyruğunda belge yok. 🎉'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
