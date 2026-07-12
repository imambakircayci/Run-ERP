import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Eye, Info, Loader2, RefreshCw, Search, X } from 'lucide-react';
import type { IncomingDoc } from '../types';
import { StatusBadge } from '../components/primitives';
import { IncomingDrawer } from '../components/IncomingDrawer';
import { answerIncoming, fetchIncoming } from '../services/ebelgeApi';

function statusKey(doc: IncomingDoc): string {
  if (doc.status.variant === 'warning' || doc.status.variant === 'danger') {
    if (doc.status.label.startsWith('RED')) return 'rejected';
    return 'waiting';
  }
  if (doc.status.variant === 'success') return 'accepted';
  return doc.status.label.startsWith('RED') ? 'rejected' : 'waiting';
}

const STATUS_CHIPS = [
  { key: 'all', label: 'Tümü', pill: undefined as string | undefined },
  { key: 'waiting', label: 'Yanıt bekliyor', pill: 'warning' },
  { key: 'accepted', label: 'Kabul', pill: 'success' },
  { key: 'rejected', label: 'Red', pill: 'danger' },
];

const remainingColor: Record<IncomingDoc['remainingVariant'], string | undefined> = {
  normal: 'var(--ink-2)',
  warning: 'var(--warning)',
  critical: 'var(--error)',
  muted: 'var(--ink-3)',
};

export function InboxView() {
  const [search, setSearch] = useState('');
  const [statusChip, setStatusChip] = useState('all');
  const [selected, setSelected] = useState<Record<string, boolean>>({});

  const [docs, setDocs] = useState<IncomingDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await fetchIncoming({ pageSize: 100 });
      if (!res.configured) {
        setNotice(res.message ?? 'e-Belge entegratörü yapılandırılmamış.');
        setDocs([]);
      } else if (res.ok === false) {
        setNotice(res.message ?? 'NES bağlantısı başarısız.');
        setDocs([]);
      } else {
        setDocs(res.items);
      }
    } catch {
      setNotice('Gelen belgeler alınamadı.');
      setDocs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const [answering, setAnswering] = useState<string | null>(null);
  const [drawerDoc, setDrawerDoc] = useState<IncomingDoc | null>(null);

  async function handleAnswer(d: IncomingDoc, decision: 'KABUL' | 'RED') {
    let note: string | undefined;
    if (decision === 'RED') {
      const r = window.prompt(`${d.no} — red gerekçesi (opsiyonel):`);
      if (r === null) return; // iptal
      note = r;
    } else if (!window.confirm(`${d.no} faturasını KABUL etmek istediğinize emin misiniz?\nBu işlem GİB'e sistem yanıtı gönderir ve geri alınamaz.`)) {
      return;
    }
    setAnswering(d.id);
    setNotice(null);
    try {
      await answerIncoming(d.id, decision, note);
      await load();
    } catch {
      setNotice('Yanıt gönderilemedi.');
    } finally {
      setAnswering(null);
    }
  }

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: docs.length };
    for (const d of docs) {
      const k = statusKey(d);
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [docs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs.filter((d) => {
      if (q && ![d.no, d.sender, d.vkn].some((v) => v.toLowerCase().includes(q))) return false;
      if (statusChip !== 'all' && statusKey(d) !== statusChip) return false;
      return true;
    });
  }, [docs, search, statusChip]);

  const selectedCount = Object.values(selected).filter(Boolean).length;

  return (
    <div className="eb-screen">
      <div className="filter-bar">
        <div className="input-wrap">
          <Search />
          <input
            className="input"
            placeholder="Gönderen, belge no, VKN ara…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="chip-group">
          {STATUS_CHIPS.map((c) => (
            <button
              key={c.key}
              className={['chip', statusChip === c.key ? 'on' : ''].filter(Boolean).join(' ')}
              onClick={() => setStatusChip(c.key)}
            >
              {c.pill ? (
                <span className={`pill ${c.pill}`} style={{ padding: '1px 7px' }}>
                  <span className="dot" />
                  {c.label}
                </span>
              ) : (
                c.label
              )}
              <span className="n">{counts[c.key] ?? 0}</span>
            </button>
          ))}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <button className="btn" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            GİB'den çek
          </button>
          <button className="btn btn-primary" disabled={selectedCount === 0}>
            <Check />
            Seçilenleri Kabul Et{selectedCount ? ` (${selectedCount})` : ''}
          </button>
        </div>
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

      <div className="dense-table-wrap">
        <div className="dt-toolbar">
          <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>Süre kalan:</span>
          <div className="chip-group">
            <button className="chip on">Tümü</button>
            <button className="chip">
              <span style={{ color: 'var(--error)' }}>●</span> 1 gün
            </button>
            <button className="chip">
              <span style={{ color: 'var(--warning)' }}>●</span> 3 gün
            </button>
            <button className="chip">7 gün+</button>
          </div>
          <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--ink-3)' }}>
            Otomatik kabul:{' '}
            <span className="pill success" style={{ padding: '1px 7px' }}>
              <span className="dot" />
              AÇIK
            </span>{' '}
            · 8 gün sonra
          </span>
        </div>

        <div className="table-scroll">
          <table className="dense">
            <thead>
              <tr>
                <th style={{ width: 26 }}>
                  <span className="checkbox" />
                </th>
                <th>BELGE NO</th>
                <th>ALINIŞ TARİHİ</th>
                <th>GÖNDEREN</th>
                <th>VKN</th>
                <th>TİP</th>
                <th style={{ textAlign: 'right' }}>TUTAR</th>
                <th>SENARYO</th>
                <th>YANIT KALAN</th>
                <th>DURUM</th>
                <th>AKSİYON</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => (
                <tr key={d.id} className={d.rowVariant === 'warning' ? 'row-warning' : undefined}>
                  <td>
                    <button
                      className={['checkbox', selected[d.id] ? 'on' : ''].filter(Boolean).join(' ')}
                      onClick={() => setSelected((p) => ({ ...p, [d.id]: !p[d.id] }))}
                    />
                  </td>
                  <td>
                    <strong className="mono" style={{ color: 'var(--primary)' }}>
                      {d.no}
                    </strong>
                  </td>
                  <td className="mono" style={{ color: 'var(--ink-2)' }}>
                    {d.date}
                  </td>
                  <td>
                    <div style={{ lineHeight: 1.15 }}>
                      <div style={{ color: 'var(--ink)', fontWeight: 500 }}>{d.sender}</div>
                      <div className="mono" style={{ fontSize: 10, color: 'var(--ink-4)' }}>
                        {d.senderCode}
                      </div>
                    </div>
                  </td>
                  <td className="mono" style={{ color: 'var(--ink-2)' }}>
                    {d.vkn}
                  </td>
                  <td>
                    <span className={`pill ${d.typePill}`}>{d.type}</span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <span className="mono" style={{ fontWeight: 600 }}>
                      {d.amount}
                    </span>
                  </td>
                  <td>
                    <span className="pill default">{d.scenario}</span>
                  </td>
                  <td>
                    <span
                      className="mono"
                      style={{
                        color: remainingColor[d.remainingVariant],
                        fontWeight: d.remainingVariant === 'critical' ? 700 : d.remainingVariant === 'warning' ? 600 : 400,
                      }}
                    >
                      {d.remaining}
                    </span>
                  </td>
                  <td>
                    <StatusBadge status={d.status} />
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 3 }}>
                      {d.actionable ? (
                        <>
                          <button
                            className="mini-ico accept"
                            title="Kabul"
                            disabled={answering === d.id}
                            onClick={() => void handleAnswer(d, 'KABUL')}
                          >
                            {answering === d.id ? <Loader2 className="animate-spin" /> : <Check />}
                          </button>
                          <button
                            className="mini-ico reject"
                            title="Red"
                            disabled={answering === d.id}
                            onClick={() => void handleAnswer(d, 'RED')}
                          >
                            <X />
                          </button>
                        </>
                      ) : null}
                      <button className="mini-ico" title="İncele" onClick={() => setDrawerDoc(d)}>
                        <Eye />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {loading ? (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Loader2 className="animate-spin" /> Gelen belgeler yükleniyor…
                    </span>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                    {notice ? 'Görüntülenecek belge yok.' : 'Filtreye uygun gelen belge bulunamadı.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>

      <IncomingDrawer doc={drawerDoc} onClose={() => setDrawerDoc(null)} onAnswered={() => void load()} />
    </div>
  );
}
