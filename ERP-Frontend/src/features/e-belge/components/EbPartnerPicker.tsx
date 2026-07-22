'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, Loader2, Search, UserRound, X } from 'lucide-react';
import { getPartners } from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';
import { EbPortal } from './EbOverlays';

/**
 * e-Belge müşteri seçici — kayıtlı carilerden arayıp seçtirir.
 *
 * Neden ayrı bileşen: satınalmadaki ProcurementSearchableSelect `.pr-visual-root`
 * altındaki --pr-* CSS değişkenlerine bağlıdır; e-Belge `.eb-visual-root`
 * token'larını kullandığı için orada stiller bozulur.
 *
 * Cari listesi tek seferde çekilip istemcide süzülür (cari sayısı ERP'de
 * yönetilebilir ölçekte; sunucu araması gerekirse burası tek noktadır).
 */
export function EbPartnerPicker({
  onPick,
  role = 'customer',
}: {
  onPick: (p: PartnerResponse) => void;
  /** 'customer' → müşteri rolü olanlar, 'supplier' → satıcı rolü olanlar. */
  role?: 'customer' | 'supplier';
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || rows.length || loading) return;
    setLoading(true);
    getPartners()
      .then((r) => setRows(r))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [open, rows.length, loading]);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 40);
    else setQ('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const name = (p: PartnerResponse) =>
    p.legal_name || [p.first_name, p.last_name].filter(Boolean).join(' ') || p.search_name || p.code;

  /**
   * Rolüne uyan cariler. Ölçüt "rol tanımlı mı" DEĞİL, "fatura kesilebilir mi":
   * VKN'siz cariye fatura kesilemez. Rolü doğru ama hepsi VKN'siz ise (gerçek
   * durum: tek müşteri rolü var, VKN'si boş) liste kullanıcıyı çıkmaza sokardı —
   * bu yüzden VKN'si olan tüm carilere düşülür ve sebep yazıyla bildirilir.
   */
  const roleMatched = useMemo(
    () => rows.filter((p) => (role === 'customer' ? p.roles?.is_customer : p.roles?.is_supplier)),
    [rows, role],
  );
  const usable = roleMatched.filter((p) => p.tax_id);
  const fellBack = rows.length > 0 && usable.length === 0;
  const base = fellBack ? rows.filter((p) => p.tax_id) : roleMatched;

  const filtered = useMemo(() => {
    const t = q.trim().toLocaleLowerCase('tr');
    if (!t) return base.slice(0, 60);
    return base
      .filter((p) => `${p.code} ${name(p)} ${p.tax_id ?? ''}`.toLocaleLowerCase('tr').includes(t))
      .slice(0, 60);
  }, [base, q]);

  return (
    <>
      <button type="button" className="btn" style={{ flexShrink: 0 }} onClick={() => setOpen(true)}>
        <Search />
        Cariden seç
      </button>

      {open ? (
        <EbPortal>
          <div className="eb-modal-back" onClick={() => setOpen(false)}>
            <div
              role="dialog"
              aria-label="Cari seç"
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 560,
                maxHeight: '80vh',
                display: 'flex',
                flexDirection: 'column',
                background: '#fff',
                borderRadius: 16,
                border: '1px solid var(--border)',
                boxShadow: 'var(--shadow-card)',
                overflow: 'hidden',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--border-soft)' }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink)' }}>
                  {role === 'customer' ? 'Müşteri seç' : 'Satıcı seç'}
                </div>
                <button className="drawer-close" style={{ marginLeft: 'auto' }} onClick={() => setOpen(false)} aria-label="Kapat">
                  <X size={14} />
                </button>
              </div>

              <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--border-soft)' }}>
                <div className="input-wrap">
                  <Search />
                  <input
                    ref={inputRef}
                    className="input"
                    placeholder="Cari kodu, ünvan ya da VKN ile ara…"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ overflowY: 'auto', padding: 8 }}>
                {loading ? (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32, color: 'var(--ink-3)', fontSize: 13 }}>
                    <Loader2 size={15} className="animate-spin" /> Cariler yükleniyor…
                  </div>
                ) : filtered.length === 0 ? (
                  <div style={{ padding: 32, textAlign: 'center', color: 'var(--ink-4)', fontSize: 13 }}>
                    {rows.length === 0 ? 'Cari kaydı bulunamadı.' : 'Aramaya uygun cari yok.'}
                  </div>
                ) : (
                  filtered.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onPick(p);
                        setOpen(false);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        width: '100%',
                        padding: '9px 10px',
                        border: '1px solid transparent',
                        borderRadius: 10,
                        background: 'transparent',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'var(--primary-soft)';
                        e.currentTarget.style.borderColor = 'var(--border-soft)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'transparent';
                        e.currentTarget.style.borderColor = 'transparent';
                      }}
                    >
                      <span style={{ width: 30, height: 30, borderRadius: 8, display: 'grid', placeItems: 'center', background: 'var(--neutral-soft)', color: 'var(--ink-3)', flexShrink: 0 }}>
                        {p.partner_type === 'PERSON' ? <UserRound size={14} /> : <Building2 size={14} />}
                      </span>
                      <span style={{ minWidth: 0, flex: 1 }}>
                        <span style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {name(p)}
                        </span>
                        <span className="mono" style={{ display: 'block', fontSize: 10.5, color: 'var(--ink-4)' }}>
                          {p.code} · VKN/TCKN {p.tax_id || '—'}
                          {p.tax_office ? ` · ${p.tax_office}` : ''}
                        </span>
                      </span>
                      {p.tax_id ? <Check size={14} style={{ color: 'var(--success)', flexShrink: 0 }} /> : null}
                    </button>
                  ))
                )}
              </div>

              <div style={{ padding: '8px 16px', borderTop: '1px solid var(--border-soft)', fontSize: 11, color: fellBack ? 'var(--warning)' : 'var(--ink-4)' }}>
                {fellBack
                  ? `VKN'si olan ${role === 'customer' ? 'müşteri' : 'satıcı'} bulunamadı — fatura kesilebilecek tüm cariler listeleniyor. Doğrusu: cari kartına VKN girip ${role === 'customer' ? 'müşteri' : 'satıcı'} rolünü işaretlemek.`
                  : `${filtered.length} cari gösteriliyor · VKN'si olmayan cariye fatura kesilemez`}
              </div>
            </div>
          </div>
        </EbPortal>
      ) : null}
    </>
  );
}
