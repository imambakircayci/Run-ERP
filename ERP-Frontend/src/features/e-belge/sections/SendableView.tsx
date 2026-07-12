import { useCallback, useEffect, useState } from 'react';
import { FileText, Loader2, RefreshCw, Send, X } from 'lucide-react';
import { Pill } from '../components/primitives';
import {
  fetchSendableSales,
  previewSalesInvoice,
  sendSalesInvoice,
  type SendableInvoice,
} from '../services/ebelgeApi';

function fmtDate(s: string | null): string {
  if (!s) return '—';
  const p = s.slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}.${p[1]}.${p[0]}` : s;
}

export function SendableView() {
  const [rows, setRows] = useState<SendableInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ no: string; html: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      setRows(await fetchSendableSales());
    } catch {
      setNotice({ kind: 'err', text: 'Satış faturaları alınamadı.' });
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handlePreview(inv: SendableInvoice) {
    setBusy(inv.id);
    setNotice(null);
    try {
      const r = await previewSalesInvoice(inv.id);
      if (r.ok && r.html) {
        setPreview({ no: inv.document_no, html: r.html });
      } else {
        const errs = Array.isArray(r.errors)
          ? r.errors.map((e: { detail?: string; description?: string }) => e.detail || e.description).join(' · ')
          : JSON.stringify(r.errors);
        setNotice({ kind: 'err', text: `Önizleme reddedildi: ${String(errs).slice(0, 300)}` });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Önizleme başarısız.' });
    } finally {
      setBusy(null);
    }
  }

  async function handleSend(inv: SendableInvoice, asDraft: boolean) {
    if (!asDraft && !window.confirm(`${inv.document_no} GİB'e gönderilecek ve geri alınamaz. Devam edilsin mi?`)) return;
    setBusy(inv.id);
    setNotice(null);
    try {
      const r = await sendSalesInvoice(inv.id, asDraft);
      setNotice({
        kind: 'ok',
        text: asDraft ? `Taslak oluşturuldu (${r.invoice_no}, ${r.profile === 'EARSIVFATURA' ? 'e-Arşiv' : 'e-Fatura'}).` : `GİB'e gönderildi (${r.invoice_no}).`,
      });
      await load();
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setNotice({ kind: 'err', text: msg ? `Hata: ${msg}` : 'Gönderim başarısız.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="eb-screen">
      <div className="filter-bar">
        <span style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>
          ERP'de kesilmiş, henüz e-Belge'ye gönderilmemiş satış faturaları
        </span>
        <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          Yenile
        </button>
      </div>

      {notice ? (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 500,
            background: notice.kind === 'ok' ? 'var(--success-soft)' : 'var(--danger-soft)',
            color: notice.kind === 'ok' ? '#15803d' : '#991b1b',
          }}
        >
          {notice.text}
        </div>
      ) : null}

      <div className="dense-table-wrap">
        <div className="table-scroll">
          <table className="dense">
            <thead>
              <tr>
                <th>BELGE NO</th>
                <th>TARİH</th>
                <th>MÜŞTERİ</th>
                <th>VKN/TCKN</th>
                <th style={{ textAlign: 'right' }}>TUTAR</th>
                <th>DURUM</th>
                <th style={{ textAlign: 'right' }}>İŞLEM</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((inv) => (
                <tr key={inv.id}>
                  <td><strong className="mono" style={{ color: 'var(--primary)' }}>{inv.document_no}</strong></td>
                  <td className="mono" style={{ color: 'var(--ink-2)' }}>{fmtDate(inv.invoice_date)}</td>
                  <td>{inv.partner_name}</td>
                  <td className="mono" style={{ color: 'var(--ink-2)' }}>{inv.partner_vkn}</td>
                  <td style={{ textAlign: 'right' }}><span className="mono" style={{ fontWeight: 600 }}>{inv.amount}</span></td>
                  <td>
                    {inv.already_sent ? (
                      <Pill variant="success" dot>e-Belge: {inv.e_invoice_status ?? 'gönderildi'}</Pill>
                    ) : (
                      <Pill variant="default">Bekliyor</Pill>
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {inv.already_sent ? (
                      <span style={{ color: 'var(--ink-4)', fontSize: 11 }}>—</span>
                    ) : (
                      <div style={{ display: 'inline-flex', gap: 4 }}>
                        <button className="btn" onClick={() => void handlePreview(inv)} disabled={busy === inv.id}>
                          {busy === inv.id ? <Loader2 className="animate-spin" /> : <FileText />}
                          Önizle
                        </button>
                        <button className="btn" onClick={() => void handleSend(inv, true)} disabled={busy === inv.id}>
                          Taslak
                        </button>
                        <button className="btn btn-primary" onClick={() => void handleSend(inv, false)} disabled={busy === inv.id}>
                          <Send />
                          Gönder
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {loading ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Loader2 className="animate-spin" /> Yükleniyor…</span>
                </td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                  Gönderilmeyi bekleyen satış faturası yok.
                </td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>

      {preview ? (
        <>
          <div className="drawer-back" onClick={() => setPreview(null)} />
          <aside className="drawer" role="dialog" aria-label={preview.no}>
            <div className="drawer-head">
              <div className="top">
                <div style={{ flex: 1 }}>
                  <div className="eyebrow">ÖNİZLEME · TASLAK DEĞİL</div>
                  <h2>{preview.no}</h2>
                  <div className="meta">NES render — henüz gönderilmedi</div>
                </div>
                <button className="drawer-close" onClick={() => setPreview(null)} aria-label="Kapat"><X size={14} /></button>
              </div>
            </div>
            <div className="drawer-body" style={{ padding: 0 }}>
              <iframe title="Fatura önizleme" sandbox="" srcDoc={preview.html} style={{ width: '100%', height: '100%', minHeight: 600, border: 'none', background: '#fff' }} />
            </div>
          </aside>
        </>
      ) : null}
    </div>
  );
}
