import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, Info, Inbox, Loader2, RefreshCw, Send } from 'lucide-react';
import { fetchOverview, type OverviewData } from '../services/ebelgeApi';

export function OverviewView() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await fetchOverview();
      if (!res.configured) {
        setNotice(res.message ?? 'e-Belge entegratörü yapılandırılmamış.');
        setData(null);
      } else if (res.ok === false) {
        setNotice(res.message ?? 'NES bağlantısı başarısız.');
        setData(null);
      } else {
        setData(res);
      }
    } catch {
      setNotice('Genel bakış alınamadı.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const eFatura = data?.eFatura ?? 0;
  const eArsiv = data?.eArsiv ?? 0;
  const typeTotal = eFatura + eArsiv || 1;

  const metrics = [
    { tone: 'primary', label: 'Giden (toplam)', value: data?.outgoingTotal ?? 0, sub: 'e-Fatura + e-Arşiv', trend: `${data?.sampleSize ?? 0} kayıt incelendi`, trendKind: 'flat' as const },
    { tone: 'success', label: 'Gelen (toplam)', value: data?.incomingTotal ?? 0, sub: 'tedarikçi faturaları', trend: 'GİB üzerinden', trendKind: 'flat' as const },
    { tone: 'warning', label: 'İşleniyor', value: data?.processing ?? 0, sub: 'GİB yanıtı bekliyor', trend: 'gönderiliyor', trendKind: 'flat' as const },
    { tone: 'danger', label: 'Hata / Red', value: data?.errors ?? 0, sub: 'manuel müdahale gerekiyor', trend: data?.errors ? 'kontrol edin' : 'sorun yok', trendKind: data?.errors ? ('down' as const) : ('up' as const) },
  ];

  return (
    <div className="eb-screen">
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          Yenile
        </button>
      </div>

      {notice ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '12px 16px',
            borderRadius: 10,
            background: 'rgba(0,168,232,0.06)',
            border: '1px solid rgba(0,102,204,0.20)',
            fontSize: 12.5,
            color: 'var(--ink-2)',
          }}
        >
          <Info size={15} style={{ color: 'var(--primary)', flexShrink: 0 }} />
          {notice}
        </div>
      ) : null}

      {/* KPI grid */}
      <div className="metric-grid">
        {metrics.map((m) => (
          <div key={m.label} className={['metric', m.tone].join(' ')}>
            <div className="metric-lbl">{m.label}</div>
            <div className={['metric-val', m.tone === 'danger' && m.value ? 'danger' : ''].filter(Boolean).join(' ')}>
              {loading ? '…' : m.value}
            </div>
            <div className="metric-sub">{m.sub}</div>
            <div className={`metric-trend trend-${m.trendKind}`}>{m.trend}</div>
          </div>
        ))}
      </div>

      <div className="grid-2-eq">
        {/* Son işlemler (gerçek) */}
        <div className="card">
          <div className="card-head">
            <span className="card-title">Son giden belgeler</span>
            <span className="card-sub">gerçek zamanlı</span>
          </div>
          <div className="feed">
            {loading ? (
              <div className="feed-row">
                <div className="feed-content" style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--ink-3)' }}>
                  <Loader2 size={14} className="animate-spin" /> Yükleniyor…
                </div>
              </div>
            ) : (data?.recent ?? []).length === 0 ? (
              <div className="feed-row">
                <div className="feed-content" style={{ color: 'var(--ink-4)' }}>Kayıt yok.</div>
              </div>
            ) : (
              (data?.recent ?? []).map((r, i) => {
                const tone = r.rejected ? 'danger' : r.label === 'GÖNDERİLİYOR' ? 'info' : 'success';
                const icon = r.rejected ? <AlertCircle /> : r.label === 'GÖNDERİLİYOR' ? <Send /> : <Check />;
                return (
                  <div className="feed-row" key={i}>
                    <div className={`feed-ico ${tone}`}>{icon}</div>
                    <div className="feed-content">
                      <strong>{r.no}</strong> · {r.label}
                      <br />
                      <span className="mono">
                        {r.customer} · {r.amount}
                      </span>
                    </div>
                    <div className="feed-time">{r.type}</div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Tip dağılımı (gerçek) + entegratör */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card">
            <div className="card-head">
              <span className="card-title">e-Belge tipine göre dağılım</span>
              <span className="card-sub">son {data?.sampleSize ?? 0} giden</span>
            </div>
            <div style={{ padding: '20px 22px' }}>
              <div style={{ display: 'flex', height: 14, borderRadius: 8, overflow: 'hidden', background: '#f1f5f9' }}>
                <div style={{ width: `${(eFatura / typeTotal) * 100}%`, background: 'linear-gradient(90deg,#0066cc,#0a3f8e)' }} />
                <div style={{ width: `${(eArsiv / typeTotal) * 100}%`, background: 'linear-gradient(90deg,#00a8e8,#0066cc)' }} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 14, marginTop: 18 }}>
                {[
                  { c: '#0066cc', label: 'e-Fatura', val: eFatura },
                  { c: '#00a8e8', label: 'e-Arşiv', val: eArsiv },
                ].map((d) => (
                  <div key={d.label}>
                    <div style={{ fontSize: 10, color: 'var(--ink-3)', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span style={{ width: 9, height: 9, borderRadius: 2, background: d.c }} />
                      {d.label}
                    </div>
                    <div className="mono" style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink)', marginTop: 4 }}>
                      {d.val}
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--ink-4)' }}>%{Math.round((d.val / typeTotal) * 100)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <span className="card-title">Entegratör durumu</span>
              <span className="card-sub">NES e-Çözüm</span>
            </div>
            <div style={{ padding: '16px 22px', display: 'flex', alignItems: 'center', gap: 10 }}>
              {/* Durum gerçek: veri çekilebildiyse bağlı, aksi halde notice sebebi gösterilir. */}
              {loading ? (
                <span className="pill default">
                  <Loader2 size={11} className="animate-spin" /> KONTROL EDİLİYOR
                </span>
              ) : data ? (
                <span className="pill success">
                  <span className="dot" />
                  BAĞLI
                </span>
              ) : (
                <span className="pill danger">
                  <span className="dot" />
                  BAĞLANTI YOK
                </span>
              )}
              <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                {data ? (
                  <>
                    Gelen kutusu: <strong style={{ color: 'var(--ink-2)' }}>{data.incomingTotal ?? 0}</strong> · Giden:{' '}
                    <strong style={{ color: 'var(--ink-2)' }}>{data.outgoingTotal ?? 0}</strong>
                  </>
                ) : loading ? (
                  'Entegratör yanıtı bekleniyor…'
                ) : (
                  (notice ?? 'Entegratör verisi alınamadı.')
                )}
              </span>
              <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--ink-3)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Inbox size={13} /> NES
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
