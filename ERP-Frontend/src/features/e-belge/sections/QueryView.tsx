import { useState } from 'react';
import { Building2, Info, Loader2, Search } from 'lucide-react';
import { Pill } from '../components/primitives';
import { queryTaxpayer, type TaxpayerResult } from '../services/ebelgeApi';

type RecentRow = { vkn: string; title: string; eInvoice: boolean; date: string; found: boolean };

export function QueryView() {
  const [vkn, setVkn] = useState('');
  const [result, setResult] = useState<TaxpayerResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentRow[]>([]);

  async function handleQuery() {
    const id = vkn.trim();
    if (!/^\d{10,11}$/.test(id)) {
      setError('VKN (10) veya TCKN (11) haneli olmalı.');
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const r = await queryTaxpayer(id);
      if (r.configured === false) {
        setError(r.message ?? 'e-Belge entegratörü yapılandırılmamış.');
      } else if (r.ok === false) {
        setError(r.message ?? 'Sorgu başarısız.');
      } else {
        setResult(r);
        setRecent((prev) =>
          [
            {
              vkn: r.identifier ?? id,
              title: r.found ? (r.title ?? '—') : 'Bulunamadı',
              eInvoice: !!r.isEInvoice,
              date: new Date().toLocaleString('tr-TR'),
              found: !!r.found,
            },
            ...prev.filter((p) => p.vkn !== (r.identifier ?? id)),
          ].slice(0, 8),
        );
      }
    } catch {
      setError('Sorgu sırasında hata oluştu.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="eb-screen">
      <div className="card">
        <div className="card-head">
          <span className="card-title">Mükellef sorgu — GİB tarafları</span>
          <span className="card-sub">VKN/TCKN ile e-Fatura mükellefiyeti sorgulama</span>
        </div>

        <div className="mq-search">
          <div className="mq-field">
            <label>VKN / TCKN</label>
            <input
              value={vkn}
              onChange={(e) => setVkn(e.target.value.replace(/\D/g, ''))}
              maxLength={11}
              placeholder="örn. 1234567801"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleQuery();
              }}
            />
          </div>
          <button className="btn btn-primary" style={{ height: 38, padding: '0 16px' }} onClick={() => void handleQuery()} disabled={loading}>
            {loading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
            Sorgula
          </button>
        </div>

        <div className="mq-result">
          {error ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '12px 16px',
                borderRadius: 10,
                background: 'var(--danger-soft)',
                color: '#991b1b',
                fontSize: 12.5,
              }}
            >
              <Info size={15} style={{ flexShrink: 0 }} />
              {error}
            </div>
          ) : null}

          {loading ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--ink-3)', fontSize: 13 }}>
              <Loader2 size={15} className="animate-spin" style={{ color: 'var(--primary)' }} /> Sorgulanıyor…
            </div>
          ) : null}

          {result && result.found === false ? (
            <div className="mq-card" style={{ background: 'var(--neutral-soft)', border: '1px solid var(--border-soft)' }}>
              <div className="mq-ico" style={{ background: 'linear-gradient(135deg,#94a3b8,#64748b)' }}>
                <Search />
              </div>
              <div>
                <div className="mq-name-row">
                  <span className="mq-name">{result.identifier}</span>
                  <Pill variant="default">e-Fatura mükellefi DEĞİL</Pill>
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                  Bu VKN/TCKN GİB e-Fatura tarafları listesinde bulunamadı. Bu tarafa <strong>e-Arşiv</strong> kesilebilir.
                </div>
              </div>
            </div>
          ) : null}

          {result && result.found ? (
            <div className="mq-card">
              <div className="mq-ico">
                <Building2 />
              </div>
              <div>
                <div className="mq-name-row">
                  <span className="mq-name">{result.title}</span>
                  {result.isEInvoice ? (
                    <Pill variant="success" dot>
                      e-FATURA MÜKELLEFİ
                    </Pill>
                  ) : (
                    <Pill variant="default">e-Arşiv</Pill>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                  {result.isEInvoice ? (
                    <>
                      Bu tarafa <strong style={{ color: 'var(--ink-2)' }}>e-Fatura</strong> kesilmeli; posta kutusu üzerinden alır.
                    </>
                  ) : (
                    <>Bu tarafa e-Arşiv fatura kesilebilir.</>
                  )}
                </div>

                <div className="mq-detail">
                  <div>
                    <div className="k">VKN / TCKN</div>
                    <div className="v mono">{result.identifier}</div>
                  </div>
                  <div>
                    <div className="k">Tip</div>
                    <div className="v">{result.type}</div>
                  </div>
                  <div>
                    <div className="k">İlk kayıt</div>
                    <div className="v mono">{result.firstCreationTime || '—'}</div>
                  </div>
                  <div>
                    <div className="k">Posta kutusu</div>
                    <div className="v mono">{result.pkCount ?? 0} adet</div>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <div className="k">Varsayılan posta kutusu (Pk)</div>
                    <div className="v mono" style={{ wordBreak: 'break-all' }}>{result.defaultPk || '—'}</div>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <div className="k">Gönderici birim (Gb)</div>
                    <div className="v mono" style={{ wordBreak: 'break-all' }}>{result.defaultGb || '—'}</div>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {recent.length > 0 ? (
            <div style={{ marginTop: 18 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--ink-3)',
                  textTransform: 'uppercase',
                  letterSpacing: '.08em',
                  marginBottom: 8,
                }}
              >
                SON SORGULAR
              </div>
              <table className="dense" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>VKN</th>
                    <th>ÜNVAN</th>
                    <th>SONUÇ</th>
                    <th>SORGU TARİHİ</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((q) => (
                    <tr key={q.vkn + q.date}>
                      <td className="mono">{q.vkn}</td>
                      <td>{q.title}</td>
                      <td>
                        {q.found ? (
                          <Pill variant={q.eInvoice ? 'success' : 'default'} dot={q.eInvoice}>
                            {q.eInvoice ? 'e-Fatura mükellefi' : 'e-Arşiv'}
                          </Pill>
                        ) : (
                          <Pill variant="danger" dot>
                            Bulunamadı
                          </Pill>
                        )}
                      </td>
                      <td className="mono" style={{ color: 'var(--ink-3)' }}>
                        {q.date}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
