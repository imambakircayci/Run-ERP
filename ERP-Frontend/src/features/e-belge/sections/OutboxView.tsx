import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Download, Info, Loader2, RefreshCw, Search, Send, SlidersHorizontal } from 'lucide-react';
import type { EBelgeType, OutgoingDoc } from '../types';
import { Pipeline, StatusBadge } from '../components/primitives';
import { fetchOutgoing } from '../services/ebelgeApi';

type SortKey = 'no' | 'date' | 'customer' | 'amountRaw';
type SortDir = 'asc' | 'desc';

const STATUS_KEYS = {
  TASLAK: 'draft',
  GÖNDERİLDİ: 'sent',
  ONAYLANDI: 'approved',
  'KABUL EDİLDİ': 'approved',
  'YANIT BEKLİYOR': 'waiting',
  REDDEDİLDİ: 'rejected',
} as const;

function statusKey(doc: OutgoingDoc): string {
  if (doc.draft) return 'draft';
  if (doc.rejected) return 'rejected';
  if (doc.response?.label === 'YANIT BEKLİYOR') return 'waiting';
  return STATUS_KEYS[doc.pipelineLabel as keyof typeof STATUS_KEYS] ?? 'approved';
}

const STATUS_CHIPS: { key: string; label: string; pill?: string }[] = [
  { key: 'all', label: 'Tümü' },
  { key: 'draft', label: 'Taslak', pill: 'default' },
  { key: 'sent', label: 'Gönderildi', pill: 'info' },
  { key: 'approved', label: 'GİB onaylı', pill: 'success' },
  { key: 'waiting', label: 'Yanıt bekliyor', pill: 'warning' },
  { key: 'rejected', label: 'Reddedildi', pill: 'danger' },
];

const TYPE_CHIPS: (EBelgeType | 'Tüm tipler')[] = ['Tüm tipler', 'e-Fatura', 'e-Arşiv', 'e-İrsaliye'];

export function OutboxView({
  lockedType,
  onOpenDoc,
}: {
  lockedType?: EBelgeType;
  onOpenDoc: (doc: OutgoingDoc) => void;
}) {
  const [search, setSearch] = useState('');
  const [dateChip, setDateChip] = useState('all');
  const [typeChip, setTypeChip] = useState<string>(lockedType ?? 'Tüm tipler');
  const [statusChip, setStatusChip] = useState('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'date', dir: 'desc' });

  const [docs, setDocs] = useState<OutgoingDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await fetchOutgoing({ pageSize: 100 });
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
      setNotice('Giden belgeler alınamadı.');
      setDocs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const base = useMemo(
    () => (lockedType ? docs.filter((d) => d.type === lockedType) : docs),
    [lockedType, docs],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: base.length };
    for (const d of base) {
      const k = statusKey(d);
      counts[k] = (counts[k] ?? 0) + 1;
    }
    return counts;
  }, [base]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = base.filter((d) => {
      if (q && ![d.no, d.customer, d.vkn, d.uuid].some((v) => v.toLowerCase().includes(q))) return false;
      if (typeChip !== 'Tüm tipler' && d.type !== typeChip) return false;
      if (statusChip !== 'all' && statusKey(d) !== statusChip) return false;
      return true;
    });
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      if (sort.key === 'amountRaw') return (a.amountRaw - b.amountRaw) * dir;
      return String(a[sort.key]).localeCompare(String(b[sort.key]), 'tr') * dir;
    });
  }, [base, search, typeChip, statusChip, sort]);

  const totalAmount = filtered.reduce((s, d) => s + d.amountRaw, 0);

  function toggleSort(key: SortKey) {
    setSort((p) => (p.key === key ? { key, dir: p.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  }

  const sortInd = (key: SortKey) => (sort.key === key ? <span className="sort-ind">{sort.dir === 'asc' ? '▲' : '▼'}</span> : null);

  return (
    <div className="eb-screen">
      <div className="filter-bar">
        <div className="input-wrap">
          <Search />
          <input
            className="input"
            placeholder="Belge no, müşteri, VKN, UUID…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="chip-group">
          {[
            { k: 'all', l: 'Tümü', n: base.length },
            { k: 'today', l: 'Bugün', n: 14 },
            { k: 'week', l: 'Bu hafta', n: 78 },
            { k: 'month', l: 'Bu ay', n: base.length },
            { k: 'custom', l: 'Özel' },
          ].map((c) => (
            <button
              key={c.k}
              className={['chip', dateChip === c.k ? 'on' : ''].filter(Boolean).join(' ')}
              onClick={() => setDateChip(c.k)}
            >
              {c.l}
              {c.n != null ? <span className="n">{c.n}</span> : null}
            </button>
          ))}
        </div>
        {!lockedType ? (
          <div className="chip-group" style={{ marginLeft: 6 }}>
            {TYPE_CHIPS.map((t) => (
              <button
                key={t}
                className={['chip', typeChip === t ? 'on' : ''].filter(Boolean).join(' ')}
                onClick={() => setTypeChip(t)}
              >
                {t}
              </button>
            ))}
          </div>
        ) : null}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <button className="btn">
            <SlidersHorizontal />
            Süz
          </button>
          <button className="btn">
            <Download />
            CSV
          </button>
          <button className="btn btn-primary">
            <Send />
            Toplu gönder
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
          <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>Durum:</span>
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
                <span className="n">{statusCounts[c.key] ?? 0}</span>
              </button>
            ))}
          </div>
          <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Yenile
          </button>
        </div>

        <div className="table-scroll">
          <table className="dense">
            <thead>
              <tr>
                <th style={{ width: 26 }}>
                  <span className="checkbox" />
                </th>
                <th className="sortable" onClick={() => toggleSort('no')}>
                  BELGE NO {sortInd('no')}
                </th>
                <th className="sortable" onClick={() => toggleSort('date')}>
                  TARİH {sortInd('date')}
                </th>
                <th>TİP</th>
                <th className="sortable" onClick={() => toggleSort('customer')}>
                  MÜŞTERİ {sortInd('customer')}
                </th>
                <th>VKN</th>
                <th className="sortable" style={{ textAlign: 'right' }} onClick={() => toggleSort('amountRaw')}>
                  TUTAR {sortInd('amountRaw')}
                </th>
                <th>GİB AKIŞ</th>
                <th>UUID</th>
                <th>ENVANTER NO</th>
                <th>YANIT</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => (
                <tr
                  key={d.id}
                  className={['row-click', d.rejected ? 'row-rejected' : ''].filter(Boolean).join(' ')}
                  onClick={() => onOpenDoc(d)}
                >
                  <td>
                    <span className="checkbox" onClick={(e) => e.stopPropagation()} />
                  </td>
                  <td>
                    <strong className="mono" style={{ color: d.rejected ? 'var(--error)' : d.draft ? 'var(--ink-3)' : 'var(--primary)' }}>
                      {d.no}
                    </strong>
                  </td>
                  <td className="mono" style={{ color: 'var(--ink-2)' }}>
                    {d.date}
                  </td>
                  <td>
                    <span className={`pill ${d.typePill}`}>{d.type}</span>
                  </td>
                  <td>
                    <div style={{ lineHeight: 1.15 }}>
                      <div style={{ color: 'var(--ink)', fontWeight: 500 }}>{d.customer}</div>
                      <div className="mono" style={{ fontSize: 10, color: 'var(--ink-4)' }}>
                        {d.customerCode}
                      </div>
                    </div>
                  </td>
                  <td className="mono" style={{ color: d.vknError ? 'var(--error)' : 'var(--ink-2)' }}>
                    {d.vkn}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <span className="mono" style={{ fontWeight: 600, color: d.amountRaw === 0 ? 'var(--ink-3)' : undefined }}>
                      {d.amount}
                    </span>
                  </td>
                  <td>
                    <Pipeline steps={d.steps} label={d.pipelineLabel} error={d.pipelineError} />
                  </td>
                  <td className="mono" style={{ color: d.uuid === '—' ? 'var(--ink-4)' : 'var(--ink-3)', fontSize: 10.5 }}>
                    {d.uuid}
                  </td>
                  <td className="mono" style={{ color: d.envNo === '—' ? 'var(--ink-4)' : 'var(--ink-3)', fontSize: 10.5 }}>
                    {d.envNo}
                  </td>
                  <td>
                    <StatusBadge status={d.response} />
                  </td>
                  <td>
                    <button
                      className={['mini-ico', d.rejected ? 'danger' : ''].filter(Boolean).join(' ')}
                      title={d.rejected ? 'Tekrar dene' : d.draft ? 'Gönder' : 'Aç'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDoc(d);
                      }}
                    >
                      {d.rejected ? <RefreshCw /> : d.draft ? <Send /> : <ArrowRight />}
                    </button>
                  </td>
                </tr>
              ))}
              {loading ? (
                <tr>
                  <td colSpan={12} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Loader2 className="animate-spin" /> Giden belgeler yükleniyor…
                    </span>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={12} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                    {notice ? 'Görüntülenecek belge yok.' : 'Filtreye uygun belge bulunamadı.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="dt-foot">
          <span>
            <strong style={{ color: 'var(--ink-2)', fontWeight: 600 }}>{filtered.length}</strong> / {base.length} belge
            gösteriliyor · seçili: 0 · toplam tutar:{' '}
            <span className="mono" style={{ color: 'var(--ink)', fontWeight: 600 }}>
              {totalAmount.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} ₺
            </span>
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span>Sayfa başı:</span>
            <select className="select" style={{ height: 26, padding: '0 22px 0 8px', fontSize: 11 }}>
              <option>25</option>
              <option>50</option>
              <option>100</option>
            </select>
            <div className="pager">
              <button className="mini-ico" disabled>
                ‹
              </button>
              <button className="mini-ico current">1</button>
              <button className="mini-ico">2</button>
              <button className="mini-ico">3</button>
              <button className="mini-ico">›</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
