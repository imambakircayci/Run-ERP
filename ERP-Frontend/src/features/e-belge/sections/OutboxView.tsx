import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Download, Eye, Info, Loader2, RefreshCw, Search, Send } from 'lucide-react';
import type { EBelgeType, OutgoingDoc } from '../types';
import { Pipeline, StatusBadge } from '../components/primitives';
import { fetchOutgoing, splitOutgoingQuery, type EbSort } from '../services/ebelgeApi';

const STATUS_KEYS = {
  GÖNDERİLDİ: 'sent',
  ONAYLANDI: 'approved',
  'KABUL EDİLDİ': 'approved',
  'YANIT BEKLİYOR': 'waiting',
  REDDEDİLDİ: 'rejected',
} as const;

function statusKey(doc: OutgoingDoc): string {
  if (doc.rejected) return 'rejected';
  if (doc.response?.label === 'YANIT BEKLİYOR') return 'waiting';
  return STATUS_KEYS[doc.pipelineLabel as keyof typeof STATUS_KEYS] ?? 'approved';
}

const STATUS_CHIPS: { key: string; label: string; pill?: string }[] = [
  { key: 'all', label: 'Tümü' },
  { key: 'sent', label: 'Gönderildi', pill: 'info' },
  { key: 'approved', label: 'GİB onaylı', pill: 'success' },
  { key: 'waiting', label: 'Yanıt bekliyor', pill: 'warning' },
  { key: 'rejected', label: 'Reddedildi', pill: 'danger' },
];

const TYPE_CHIPS: (EBelgeType | 'Tüm tipler')[] = ['Tüm tipler', 'e-Fatura', 'e-Arşiv', 'e-İrsaliye'];

const PAGE_SIZES = [25, 50, 100];

const YEARS = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i);

function csvEscape(v: string) {
  return `"${(v ?? '').replace(/"/g, '""')}"`;
}

function exportCsv(rows: OutgoingDoc[]) {
  const head = ['Belge No', 'Tarih', 'Tip', 'Müşteri', 'VKN', 'Tutar', 'Durum', 'UUID', 'Zarf No'];
  const body = rows.map((d) =>
    [d.no, d.date, d.type, d.customer, d.vkn, String(d.amountRaw).replace('.', ','), d.pipelineLabel, d.uuidFull ?? d.uuid, d.envNo]
      .map(csvEscape)
      .join(';'),
  );
  const csv = '﻿' + [head.map(csvEscape).join(';'), ...body].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `e-belge-giden-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function OutboxView({
  lockedType,
  onOpenDoc,
  refreshKey = 0,
}: {
  lockedType?: EBelgeType;
  onOpenDoc: (doc: OutgoingDoc) => void;
  refreshKey?: number;
}) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [typeChip, setTypeChip] = useState<string>(lockedType ?? 'Tüm tipler');
  const [statusChip, setStatusChip] = useState('all');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [total, setTotal] = useState(0);
  const [year, setYear] = useState<number>(new Date().getFullYear());
  const [sort, setSort] = useState<EbSort>('date_desc');

  const [docs, setDocs] = useState<OutgoingDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const q = splitOutgoingQuery(debouncedSearch);
      const res = await fetchOutgoing({ page, pageSize, sort, startDate: `${year}-01-01`, endDate: `${year}-12-31`, ...q });
      if (!res.configured) {
        setNotice(res.message ?? 'e-Belge entegratörü yapılandırılmamış.');
        setDocs([]);
        setTotal(0);
      } else if (res.ok === false) {
        setNotice(res.message ?? 'NES bağlantısı başarısız.');
        setDocs([]);
        setTotal(0);
      } else {
        setDocs(res.items);
        setTotal(res.total ?? res.items.length);
      }
    } catch {
      setNotice('Giden belgeler alınamadı.');
      setDocs([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize, debouncedSearch, refreshKey, sort, year]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [sort, year]);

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
    return base.filter((d) => {
      if (typeChip !== 'Tüm tipler' && d.type !== typeChip) return false;
      if (statusChip !== 'all' && statusKey(d) !== statusChip) return false;
      return true;
    });
  }, [base, typeChip, statusChip]);

  const totalAmount = filtered.reduce((s, d) => s + d.amountRaw, 0);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="eb-screen">
      <div className="filter-bar">
        <div className="input-wrap">
          <Search />
          <input
            className="input"
            placeholder="Müşteri ünvanı ya da belge no ile GİB'de ara…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search !== debouncedSearch ? (
            <Loader2 className="animate-spin" style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', width: 13, height: 13, color: 'var(--ink-4)' }} />
          ) : null}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginLeft: 6 }}>
          <CalendarDays size={13} style={{ color: 'var(--ink-3)' }} />
          <select
            className="select"
            style={{ width: 96 }}
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            title="Belge yılı"
          >
            {YEARS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <select
          className="select"
          style={{ marginLeft: 6, width: 168 }}
          value={sort}
          onChange={(e) => setSort(e.target.value as EbSort)}
          title="Sıralama"
        >
          <option value="date_desc">Tarih — önce yeniler</option>
          <option value="date_asc">Tarih — önce eskiler</option>
          <option value="issue_desc">Düzenleme tarihi ↓</option>
          <option value="no_asc">Belge no A → Z</option>
        </select>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <button className="btn" onClick={() => exportCsv(filtered)} disabled={filtered.length === 0}>
            <Download />
            CSV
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
                <th>BELGE NO</th>
                <th>TARİH</th>
                <th>TİP</th>
                <th>MÜŞTERİ</th>
                <th>VKN</th>
                <th style={{ textAlign: 'right' }}>TUTAR</th>
                <th>GİB AKIŞ</th>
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
                    <strong className="mono" style={{ color: d.rejected ? 'var(--error)' : 'var(--primary)' }}>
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
                    <div style={{ color: 'var(--ink)', fontWeight: 500 }}>{d.customer}</div>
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
                  <td>
                    <StatusBadge status={d.response} />
                  </td>
                  <td>
                    <button
                      className="btn"
                      style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                      title="Belge detayı, GİB geçmişi, PDF/XML"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDoc(d);
                      }}
                    >
                      <Eye size={12} />
                      Detay
                    </button>
                  </td>
                </tr>
              ))}
              {loading ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Loader2 className="animate-spin" /> Giden belgeler yükleniyor…
                    </span>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                    {notice ? 'Görüntülenecek belge yok.' : 'Filtreye uygun belge bulunamadı.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="dt-foot">
          <span>
            Bu sayfada <strong style={{ color: 'var(--ink-2)', fontWeight: 600 }}>{filtered.length}</strong> belge
            {' '}· sayfa toplamı:{' '}
            <span className="mono" style={{ color: 'var(--ink)', fontWeight: 600 }}>
              {totalAmount.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} ₺
            </span>
            <span style={{ color: 'var(--ink-4)' }}> · toplam {total} kayıt</span>
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span>Sayfa başı:</span>
            <select
              className="select"
              style={{ height: 26, padding: '0 22px 0 8px', fontSize: 11 }}
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
            >
              {PAGE_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <div className="pager">
              <button className="mini-ico" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                ‹
              </button>
              <span style={{ fontSize: 11, color: 'var(--ink-3)', padding: '0 6px' }}>
                {page} / {pageCount}
              </span>
              <button className="mini-ico" disabled={page >= pageCount || loading} onClick={() => setPage((p) => Math.min(pageCount, p + 1))}>
                ›
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
