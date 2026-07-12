import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { FileText, Loader2, Plus, Save, Search, Send, Trash2 } from 'lucide-react';
import { Pill } from '../components/primitives';
import {
  createInvoice,
  fetchReturnEInvoicePrefill,
  previewInvoice,
  queryTaxpayer,
  type CreateInvoicePayload,
} from '../services/ebelgeApi';

type Line = {
  name: string;
  quantity: string;
  unit_code: string;
  unit_price: string;
  discount_rate: string;
  vat_rate: string;
  note: string;
};
type ReturnRef = { invoice_id: string; issue_date: string };

const UNITS = [
  { code: 'C62', label: 'Adet' },
  { code: 'KGM', label: 'Kg' },
  { code: 'LTR', label: 'Litre' },
  { code: 'MTR', label: 'Metre' },
  { code: 'GT', label: 'Gün' },
  { code: 'HUR', label: 'Saat' },
];

const CURRENCIES = [
  { code: 'TRY', sym: '₺' },
  { code: 'USD', sym: '$' },
  { code: 'EUR', sym: '€' },
  { code: 'GBP', sym: '£' },
];

const today = () => new Date().toISOString().slice(0, 10);
const emptyLine = (): Line => ({ name: '', quantity: '1', unit_code: 'C62', unit_price: '0', discount_rate: '0', vat_rate: '20', note: '' });
const num = (s: string) => {
  const n = parseFloat((s || '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const fmt = (n: number) => n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function CreateInvoiceView() {
  // Müşteri
  const [vkn, setVkn] = useState('');
  const [name, setName] = useState('');
  const [taxOffice, setTaxOffice] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [street, setStreet] = useState('');
  const [building, setBuilding] = useState('');
  const [postalZone, setPostalZone] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [profile, setProfile] = useState<'TEMELFATURA' | 'EARSIVFATURA'>('TEMELFATURA');

  // Fatura bilgileri
  const [invoiceType, setInvoiceType] = useState<'SATIS' | 'IADE'>('SATIS');
  const [issueDate, setIssueDate] = useState(today());
  const [dueDate, setDueDate] = useState('');
  const [currency, setCurrency] = useState('TRY');
  const [exchangeRate, setExchangeRate] = useState('');
  const [note, setNote] = useState('');

  const [returnRefs, setReturnRefs] = useState<ReturnRef[]>([{ invoice_id: '', issue_date: today() }]);
  const [lines, setLines] = useState<Line[]>([emptyLine()]);

  const [querying, setQuerying] = useState(false);
  const [queryMsg, setQueryMsg] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const searchParams = useSearchParams();
  const sourceReturnId = (searchParams.get('source-return') || '').trim();
  const prefillDoneRef = useRef('');

  useEffect(() => {
    if (!sourceReturnId || prefillDoneRef.current === sourceReturnId) return;
    prefillDoneRef.current = sourceReturnId;
    let cancelled = false;
    void (async () => {
      try {
        const p = await fetchReturnEInvoicePrefill(sourceReturnId);
        if (cancelled) return;
        setInvoiceType('IADE');
        setCurrency(p.currency || 'TRY');
        setVkn(p.customer_vkn || '');
        setName(p.customer_name || '');
        setTaxOffice(p.customer_tax_office || '');
        setCity(p.customer_city || '');
        setDistrict(p.customer_district || '');
        setStreet(p.customer_street || '');
        setBuilding(p.customer_building_number || '');
        setPostalZone(p.customer_postal_zone || '');
        setPhone(p.customer_phone || '');
        setEmail(p.customer_email || '');
        const refs = (p.return_refs ?? []).map((r) => ({
          invoice_id: r.invoice_id,
          issue_date: r.issue_date || today(),
        }));
        setReturnRefs(refs.length ? refs : [{ invoice_id: '', issue_date: today() }]);
        const knownUnits = new Set(UNITS.map((u) => u.code));
        const mapped: Line[] = (p.lines ?? []).map((l) => ({
          name: l.name ?? '',
          quantity: l.quantity ?? '1',
          unit_code: knownUnits.has(l.unit_code) ? l.unit_code : 'C62',
          unit_price: l.unit_price ?? '0',
          discount_rate: l.discount_rate ?? '0',
          vat_rate: l.vat_rate ?? '20',
          note: l.note ?? '',
        }));
        setLines(mapped.length ? mapped : [emptyLine()]);
        setNotice({
          kind: 'ok',
          text: `İade belgesinden ön-dolduruldu${
            p.source_return_document_no ? ` (${p.source_return_document_no})` : ''
          }. Bilgileri kontrol edip gönderin.`,
        });
      } catch {
        if (!cancelled) setNotice({ kind: 'err', text: 'İade ön-dolgusu alınamadı.' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sourceReturnId]);

  const sym = CURRENCIES.find((c) => c.code === currency)?.sym ?? '₺';
  const foreign = currency !== 'TRY';

  const totals = useMemo(() => {
    let net = 0;
    let vat = 0;
    let discountTotal = 0;
    for (const l of lines) {
      const gross = num(l.quantity) * num(l.unit_price);
      const disc = (gross * num(l.discount_rate)) / 100;
      const ext = gross - disc;
      discountTotal += disc;
      net += ext;
      vat += (ext * num(l.vat_rate)) / 100;
    }
    return { net, vat, discountTotal, gross: net + vat };
  }, [lines]);

  const setLine = (i: number, k: keyof Line, v: string) =>
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, [k]: v } : l)));
  const setRef = (i: number, k: keyof ReturnRef, v: string) =>
    setReturnRefs((rs) => rs.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)));

  function buildPayload(asDraft: boolean): CreateInvoicePayload {
    const refs = returnRefs.filter((r) => r.invoice_id.trim());
    return {
      profile,
      invoice_type_code: invoiceType,
      customer_vkn: vkn.trim(),
      customer_name: name.trim(),
      customer_tax_office: taxOffice || null,
      customer_city: city || null,
      customer_district: district || null,
      customer_street: street || null,
      customer_building_number: building || null,
      customer_postal_zone: postalZone || null,
      customer_phone: phone || null,
      customer_email: email || null,
      currency,
      exchange_rate: foreign ? num(exchangeRate) || null : null,
      issue_date: issueDate || null,
      due_date: dueDate || null,
      notes: note.trim() ? [note.trim()] : [],
      return_refs: invoiceType === 'IADE' ? refs : [],
      lines: lines.map((l) => ({
        name: l.name.trim(),
        quantity: num(l.quantity),
        unit_code: l.unit_code,
        unit_price: num(l.unit_price),
        vat_rate: num(l.vat_rate),
        discount_rate: num(l.discount_rate),
        note: l.note.trim() || null,
      })),
      as_draft: asDraft,
    };
  }

  function validate(): string | null {
    if (!/^\d{10,11}$/.test(vkn.trim())) return 'Geçerli VKN (10) / TCKN (11) girin.';
    if (!name.trim()) return 'Müşteri ünvanı zorunlu.';
    if (lines.length === 0 || lines.some((l) => !l.name.trim())) return 'Tüm kalemlerin adı dolu olmalı.';
    if (foreign && !(num(exchangeRate) > 0)) return 'Yabancı para birimi için döviz kuru girin.';
    if (invoiceType === 'IADE' && !returnRefs.some((r) => r.invoice_id.trim()))
      return 'İade faturasında en az bir iade edilen fatura numarası girin.';
    return null;
  }

  async function handleQuery() {
    const id = vkn.trim();
    if (!/^\d{10,11}$/.test(id)) {
      setQueryMsg({ kind: 'warn', text: 'Geçerli VKN/TCKN girin.' });
      return;
    }
    setQuerying(true);
    setQueryMsg(null);
    try {
      const r = await queryTaxpayer(id);
      if (r.configured === false) {
        setQueryMsg({ kind: 'warn', text: r.message ?? 'Entegratör yapılandırılmamış.' });
      } else if (r.found && r.isEInvoice) {
        if (r.title) setName(r.title);
        setProfile('TEMELFATURA');
        setQueryMsg({ kind: 'ok', text: 'e-Fatura mükellefi — e-Fatura kesilecek.' });
      } else {
        setProfile('EARSIVFATURA');
        if (r.found && r.title) setName(r.title);
        setQueryMsg({ kind: 'warn', text: 'e-Fatura mükellefi değil — e-Arşiv kesilecek.' });
      }
    } catch {
      setQueryMsg({ kind: 'warn', text: 'Sorgu başarısız.' });
    } finally {
      setQuerying(false);
    }
  }

  async function handlePreview() {
    const err = validate();
    if (err) {
      setNotice({ kind: 'err', text: err });
      return;
    }
    setPreviewing(true);
    setNotice(null);
    setPreviewHtml(null);
    try {
      const r = await previewInvoice(buildPayload(true));
      if (r.ok && r.html) {
        setPreviewHtml(r.html);
      } else {
        const errs = Array.isArray(r.errors) ? r.errors.map((e: { detail?: string; description?: string }) => e.detail || e.description).join(' · ') : JSON.stringify(r.errors);
        setNotice({ kind: 'err', text: `Önizleme reddedildi: ${errs?.slice(0, 300)}` });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Önizleme başarısız.' });
    } finally {
      setPreviewing(false);
    }
  }

  async function handleCreate(asDraft: boolean) {
    const err = validate();
    if (err) {
      setNotice({ kind: 'err', text: err });
      return;
    }
    if (!asDraft && !window.confirm("Fatura GİB'e GÖNDERİLECEK ve geri alınamaz. Devam edilsin mi?")) return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await createInvoice(buildPayload(asDraft));
      setNotice({
        kind: 'ok',
        text: asDraft
          ? `Taslak oluşturuldu: ${r.invoice_id}`
          : `Fatura GİB'e gönderildi: ${r.invoice_id}`,
      });
      if (!asDraft) {
        setLines([emptyLine()]);
        setVkn('');
        setName('');
        setPreviewHtml(null);
      }
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setNotice({ kind: 'err', text: msg ? `Hata: ${msg}` : 'İşlem başarısız.' });
    } finally {
      setBusy(false);
    }
  }

  const lineCount = lines.filter((l) => l.name.trim()).length;

  return (
    <div className="eb-screen">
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

      <div className="eb-create-layout">
        {/* SOL — form */}
        <div className="eb-create-main">
          {/* Fatura bilgileri */}
          <div className="card">
            <div className="card-head">
              <span className="card-title">Fatura bilgileri</span>
              <span style={{ marginLeft: 'auto' }}>
                <Pill variant={profile === 'EARSIVFATURA' ? 'info' : 'primary'} dot>
                  {profile === 'EARSIVFATURA' ? 'e-Arşiv' : 'e-Fatura'}
                </Pill>
              </span>
            </div>
            <div className="form-grid">
              <div className="form-field">
                <label>Fatura tipi</label>
                <select value={invoiceType} onChange={(e) => setInvoiceType(e.target.value as 'SATIS' | 'IADE')}>
                  <option value="SATIS">Satış</option>
                  <option value="IADE">İade</option>
                </select>
              </div>
              <div className="form-field">
                <label>Düzenleme tarihi</label>
                <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
              </div>
              <div className="form-field">
                <label>Vade tarihi</label>
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
              <div className="form-field">
                <label>Para birimi</label>
                <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                </select>
              </div>
              {foreign ? (
                <div className="form-field">
                  <label>Döviz kuru (TRY)</label>
                  <input value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} placeholder="örn. 32,50" />
                  <span className="hint">1 {currency} = ? TRY</span>
                </div>
              ) : null}
              <div className="form-field full">
                <label>Fatura notu</label>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Opsiyonel açıklama / not" />
              </div>
            </div>
          </div>

          {/* İade edilen faturalar */}
          {invoiceType === 'IADE' ? (
            <div className="card">
              <div className="card-head">
                <span className="card-title">İade edilen faturalar</span>
                <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setReturnRefs((r) => [...r, { invoice_id: '', issue_date: today() }])}>
                  <Plus />
                  Satır ekle
                </button>
              </div>
              <div className="form-grid">
                {returnRefs.map((r, i) => (
                  <div key={i} style={{ display: 'contents' }}>
                    <div className="form-field">
                      <label>Orijinal fatura no</label>
                      <input value={r.invoice_id} onChange={(e) => setRef(i, 'invoice_id', e.target.value)} placeholder="örn. AAA2025000000001" />
                    </div>
                    <div className="form-field">
                      <label>Fatura tarihi</label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input type="date" value={r.issue_date} onChange={(e) => setRef(i, 'issue_date', e.target.value)} style={{ flex: 1 }} />
                        <button className="mini-ico danger" onClick={() => setReturnRefs((rs) => rs.filter((_, idx) => idx !== i))} disabled={returnRefs.length === 1} title="Sil">
                          <Trash2 />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Müşteri */}
          <div className="card">
            <div className="card-head">
              <span className="card-title">Müşteri / Alıcı</span>
            </div>
            <div className="form-grid">
              <div className="form-field">
                <label>VKN / TCKN</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input value={vkn} maxLength={11} onChange={(e) => setVkn(e.target.value.replace(/\D/g, ''))} placeholder="örn. 1234567801" />
                  <button className="btn" style={{ flexShrink: 0 }} onClick={() => void handleQuery()} disabled={querying}>
                    {querying ? <Loader2 className="animate-spin" /> : <Search />}
                    Sorgula
                  </button>
                </div>
                {queryMsg ? (
                  <span className="hint" style={{ color: queryMsg.kind === 'ok' ? 'var(--success)' : 'var(--warning)' }}>
                    {queryMsg.text}
                  </span>
                ) : (
                  <span className="hint">Sorgula: mükellef ise e-Fatura, değilse e-Arşiv otomatik seçilir.</span>
                )}
              </div>
              <div className="form-field">
                <label>Ünvan / Ad Soyad</label>
                <input value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="form-field">
                <label>Vergi dairesi</label>
                <input value={taxOffice} onChange={(e) => setTaxOffice(e.target.value)} />
              </div>
              <div className="form-field">
                <label>E-posta</label>
                <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ornek@firma.com" />
              </div>
              <div className="form-field">
                <label>Telefon</label>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+90 ..." />
              </div>
              <div className="form-field">
                <label>Şehir</label>
                <input value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div className="form-field">
                <label>İlçe</label>
                <input value={district} onChange={(e) => setDistrict(e.target.value)} />
              </div>
              <div className="form-field">
                <label>Posta kodu</label>
                <input value={postalZone} onChange={(e) => setPostalZone(e.target.value)} />
              </div>
              <div className="form-field">
                <label>Bina / kapı no</label>
                <input value={building} onChange={(e) => setBuilding(e.target.value)} />
              </div>
              <div className="form-field full">
                <label>Adres (cadde / sokak)</label>
                <input value={street} onChange={(e) => setStreet(e.target.value)} />
              </div>
            </div>
          </div>

          {/* Kalemler */}
          <div className="dense-table-wrap">
            <div className="dt-toolbar">
              <span className="card-title" style={{ fontSize: 13 }}>Fatura Kalemleri</span>
              <span className="dt-count">{lines.length} kalem</span>
              <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setLines((l) => [...l, emptyLine()])}>
                <Plus />
                Kalem ekle
              </button>
            </div>
            <div className="table-scroll">
              <table className="dense dense--lines">
                <thead>
                  <tr>
                    <th style={{ width: 40, textAlign: 'center' }}>#</th>
                    <th style={{ minWidth: 200 }}>AÇIKLAMA</th>
                    <th style={{ width: 80, textAlign: 'right' }}>MİKTAR</th>
                    <th style={{ width: 84, textAlign: 'center' }}>BİRİM</th>
                    <th style={{ width: 110, textAlign: 'right' }}>BİRİM FİYAT</th>
                    <th style={{ width: 78, textAlign: 'right' }}>İSK. %</th>
                    <th style={{ width: 70, textAlign: 'right' }}>KDV %</th>
                    <th style={{ width: 120, textAlign: 'right' }}>SATIR TOPLAM</th>
                    <th style={{ width: 36 }} />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => {
                    const gross = num(l.quantity) * num(l.unit_price);
                    const ext = gross - (gross * num(l.discount_rate)) / 100;
                    return (
                      <tr key={i}>
                        <td className="dt-no">{i + 1}</td>
                        <td>
                          <input className="input" style={{ paddingLeft: 10 }} value={l.name} onChange={(e) => setLine(i, 'name', e.target.value)} placeholder="Ürün/hizmet" />
                          <input className="input" style={{ paddingLeft: 10, marginTop: 4, fontSize: 11, height: 28 }} value={l.note} onChange={(e) => setLine(i, 'note', e.target.value)} placeholder="Kalem notu (opsiyonel)" />
                        </td>
                        <td><input className="input" style={{ paddingLeft: 10, textAlign: 'right' }} value={l.quantity} onChange={(e) => setLine(i, 'quantity', e.target.value)} /></td>
                        <td>
                          <select className="select" value={l.unit_code} onChange={(e) => setLine(i, 'unit_code', e.target.value)}>
                            {UNITS.map((u) => <option key={u.code} value={u.code}>{u.label}</option>)}
                          </select>
                        </td>
                        <td><input className="input" style={{ paddingLeft: 10, textAlign: 'right' }} value={l.unit_price} onChange={(e) => setLine(i, 'unit_price', e.target.value)} /></td>
                        <td><input className="input" style={{ paddingLeft: 10, textAlign: 'right' }} value={l.discount_rate} onChange={(e) => setLine(i, 'discount_rate', e.target.value)} /></td>
                        <td><input className="input" style={{ paddingLeft: 10, textAlign: 'right' }} value={l.vat_rate} onChange={(e) => setLine(i, 'vat_rate', e.target.value)} /></td>
                        <td style={{ textAlign: 'right', verticalAlign: 'top', paddingTop: 14 }}><span className="mono" style={{ fontWeight: 600 }}>{fmt(ext)} {sym}</span></td>
                        <td style={{ verticalAlign: 'top', paddingTop: 8 }}>
                          <button className="mini-ico danger" onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))} disabled={lines.length === 1} title="Sil">
                            <Trash2 />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="dense-total-row">
                    <td colSpan={7} className="dtr-left">
                      <span className="dtr-breakdown">
                        Mal/Hizmet {fmt(totals.net)}
                        {totals.discountTotal > 0 ? ` · İskonto ${fmt(totals.discountTotal)}` : ''}
                        {' · KDV '}{fmt(totals.vat)}
                      </span>
                      <span className="dtr-glabel">Genel toplam (KDV dahil)</span>
                    </td>
                    <td className="dtr-total">{sym}{fmt(totals.gross)}</td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* SAĞ — özet / tutar / aksiyonlar (sticky) */}
        <aside className="eb-create-side">
          <div className="eb-total-box">
            <div className="eb-total-eyebrow">Fatura özeti</div>
            <div className="eb-total-lbl">Ödenecek (KDV dahil)</div>
            <div className="eb-total-val">{sym}{fmt(totals.gross)}</div>
            <div className="eb-total-breakdown">
              <span>Matrah {fmt(totals.net)}</span>
              {totals.discountTotal > 0 ? <span>· İskonto {fmt(totals.discountTotal)}</span> : null}
              <span>· KDV {fmt(totals.vat)}</span>
            </div>
          </div>

          <div className="card eb-side-card">
            <div className="card-head">
              <span className="card-title">Özet</span>
            </div>
            <div className="eb-side-kv">
              <span className="k">Belge türü</span>
              <span className="v">{profile === 'EARSIVFATURA' ? 'e-Arşiv' : 'e-Fatura'}</span>
              <span className="k">Fatura tipi</span>
              <span className="v">{invoiceType === 'IADE' ? 'İade' : 'Satış'}</span>
              <span className="k">Müşteri</span>
              <span className="v">{name.trim() || '—'}</span>
              <span className="k">Para birimi</span>
              <span className="v">{currency}{foreign && num(exchangeRate) > 0 ? ` · ${fmt(num(exchangeRate))}` : ''}</span>
              <span className="k">Kalem sayısı</span>
              <span className="v">{lineCount}</span>
            </div>
          </div>

          <div className="eb-side-actions">
            <button className="btn" onClick={() => void handlePreview()} disabled={previewing || busy}>
              {previewing ? <Loader2 className="animate-spin" /> : <FileText />}
              Önizle
            </button>
            <button className="btn" onClick={() => void handleCreate(true)} disabled={busy || previewing}>
              {busy ? <Loader2 className="animate-spin" /> : <Save />}
              Taslak kaydet
            </button>
            <button className="btn btn-primary" onClick={() => void handleCreate(false)} disabled={busy || previewing}>
              {busy ? <Loader2 className="animate-spin" /> : <Send />}
              GİB'e gönder
            </button>
          </div>
        </aside>
      </div>

      {/* Önizleme */}
      {previewHtml ? (
        <div className="card">
          <div className="card-head">
            <span className="card-title">Önizleme (NES render)</span>
            <span className="card-sub">taslak — henüz gönderilmedi</span>
          </div>
          <iframe
            title="Fatura önizleme"
            sandbox=""
            srcDoc={previewHtml}
            style={{ width: '100%', height: 520, border: 'none', background: '#fff' }}
          />
        </div>
      ) : null}
    </div>
  );
}
