'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Package, Search, X } from 'lucide-react';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type { MaterialResponse, UnitOfMeasureResponse } from '@/types';
import { EbPortal } from './EbOverlays';

/** Fatura satırına uygulanacak malzeme bilgisi (UBL alanlarına çevrilmiş). */
export type PickedMaterial = {
  name: string;
  unit_code: string;
  unit_price: string;
  vat_rate: string;
};

/**
 * Tenant birim kaydı → UBL-TR birim kodu.
 *
 * Bu eşleme ŞART: tenant'ta Adet'in `international_code`'u **NIU**, faturada ise
 * **C62** kullanılıyor; Koli/Paket'in uluslararası kodu ise BOŞ. Doğrudan
 * `international_code` yazılsaydı GİB tarafında tanınmayan birim gönderilebilirdi.
 */
const UBL_UNITS = new Set(['C62', 'KGM', 'GRM', 'LTR', 'MTR', 'MTK', 'MTQ', 'PK', 'GT', 'HUR']);

/**
 * Backend'in ham sayı string'ini forma yazılabilir hâle getirir.
 * `sales_price: "0.0000"` → "0", `vat_rate: "20.00"` → "20", `1234.5` → "1234,5".
 * Gereksiz sıfırlar atılır ve TR ondalık ayracı (virgül) kullanılır; ham hâliyle
 * yazılsaydı KDV alanına "20.00" sığmıyor, fiyat "0.0000" görünüyordu.
 */
export function cleanNum(v: string | number | null | undefined): string {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  if (!Number.isFinite(n)) return '0';
  return String(Number(n.toFixed(4))).replace('.', ',');
}

export function toUblUnit(u?: UnitOfMeasureResponse): string {
  const intl = (u?.international_code || '').toUpperCase();
  const code = (u?.code || '').toUpperCase();
  if (intl === 'NIU') return 'C62'; // adet
  if (UBL_UNITS.has(intl)) return intl;
  if (code === 'KOLI' || code === 'PK') return 'PK';
  return 'C62';
}

export function EbMaterialPicker({ onPick }: { onPick: (m: PickedMaterial) => void }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || rows.length || loading) return;
    setLoading(true);
    Promise.all([
      listMaterials({ limit: 2000 }).catch(() => [] as MaterialResponse[]),
      listUnitsOfMeasure().catch(() => [] as UnitOfMeasureResponse[]),
    ])
      .then(([m, u]) => {
        setRows(m);
        setUnits(u);
      })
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

  const filtered = useMemo(() => {
    const t = q.trim().toLocaleLowerCase('tr');
    if (!t) return rows.slice(0, 60);
    return rows
      .filter((m) => `${m.material_number} ${m.name}`.toLocaleLowerCase('tr').includes(t))
      .slice(0, 60);
  }, [rows, q]);

  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);

  function pick(m: MaterialResponse) {
    const u = unitById.get(m.sales_unit_of_measure_id || m.base_unit_of_measure_id);
    // Satışta KDV oranı ayrıca tanımlıysa o, yoksa malzemenin genel oranı.
    const vat = m.sales_vat_rate ?? m.vat_rate ?? '20';
    onPick({
      name: m.name,
      unit_code: toUblUnit(u),
      unit_price: cleanNum(m.sales_price),
      vat_rate: cleanNum(vat),
    });
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        className="btn"
        style={{ flexShrink: 0, height: 34 }}
        title="Malzeme kartlarından seç — ad, birim, fiyat ve KDV otomatik dolar"
        onClick={() => setOpen(true)}
      >
        <Package />
        Seç
      </button>

      {open ? (
        <EbPortal>
          <div className="eb-modal-back" onClick={() => setOpen(false)}>
            <div
              role="dialog"
              aria-label="Malzeme seç"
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
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink)' }}>Malzeme seç</div>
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
                    placeholder="Malzeme kodu ya da adı ile ara…"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ overflowY: 'auto', padding: 8 }}>
                {loading ? (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32, color: 'var(--ink-3)', fontSize: 13 }}>
                    <Loader2 size={15} className="animate-spin" /> Malzemeler yükleniyor…
                  </div>
                ) : filtered.length === 0 ? (
                  <div style={{ padding: 32, textAlign: 'center', color: 'var(--ink-4)', fontSize: 13 }}>
                    {rows.length === 0 ? 'Malzeme kaydı yok.' : 'Aramaya uygun malzeme yok.'}
                  </div>
                ) : (
                  filtered.map((m) => {
                    const u = unitById.get(m.sales_unit_of_measure_id || m.base_unit_of_measure_id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => pick(m)}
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
                          <Package size={14} />
                        </span>
                        <span style={{ minWidth: 0, flex: 1 }}>
                          <span style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {m.name}
                          </span>
                          <span className="mono" style={{ display: 'block', fontSize: 10.5, color: 'var(--ink-4)' }}>
                            {m.material_number} · {u?.name || '—'} · KDV %{cleanNum(m.sales_vat_rate ?? m.vat_rate)}
                          </span>
                        </span>
                        <span className="mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-2)', flexShrink: 0 }}>
                          {Number(m.sales_price || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div style={{ padding: '8px 16px', borderTop: '1px solid var(--border-soft)', fontSize: 11, color: 'var(--ink-4)' }}>
                Seçince ad, birim, satış fiyatı ve KDV dolar — hepsini elle değiştirebilirsiniz.
              </div>
            </div>
          </div>
        </EbPortal>
      ) : null}
    </>
  );
}
