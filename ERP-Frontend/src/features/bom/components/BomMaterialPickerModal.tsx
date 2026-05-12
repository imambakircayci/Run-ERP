'use client';

import { useMemo, useState, useEffect } from 'react';

import type { MaterialResponse, UnitOfMeasureResponse } from '@/types';
import { materialTypeLabel, procurementTypeLabel } from '@/features/materials/materialLabels';

type Props = {
  open: boolean;
  title: string;
  materials: MaterialResponse[];
  units: UnitOfMeasureResponse[];
  /** Bileşen satırı seçiminde dinamik paketleri (bundle_type DYNAMIC) listeleme */
  excludeDynamicPackages?: boolean;
  onClose: () => void;
  onPick: (m: MaterialResponse) => void;
};

function unitCode(m: MaterialResponse, units: UnitOfMeasureResponse[]): string {
  const uid = m.stock_unit_of_measure_id || m.base_unit_of_measure_id;
  return units.find((u) => u.id === uid)?.code ?? '—';
}

export function BomMaterialPickerModal({
  open,
  title,
  materials,
  units,
  excludeDynamicPackages = false,
  onClose,
  onPick,
}: Props) {
  const [q, setQ] = useState('');

  useEffect(() => {
    if (open) setQ('');
  }, [open]);

  const pool = useMemo(() => {
    if (!excludeDynamicPackages) return materials;
    return materials.filter((m) => String(m.bundle_type ?? '').toUpperCase() !== 'DYNAMIC');
  }, [materials, excludeDynamicPackages]);

  const filtered = useMemo(() => {
    const lq = q.trim().toLowerCase();
    if (!lq) return pool.slice(0, 200);
    return pool
      .filter(
        (m) =>
          m.material_number.toLowerCase().includes(lq) ||
          m.name.toLowerCase().includes(lq),
      )
      .slice(0, 200);
  }, [pool, q]);

  if (!open) return null;

  return (
    <div
      className="be-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="be-modal" onClick={(e) => e.stopPropagation()}>
        <div className="be-modal-hd">
          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--be-text-h)', whiteSpace: 'nowrap' }}>
            {title}
          </span>
          <input
            className="be-modal-search"
            placeholder="Kod veya ad ile ara…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
          />
          <button type="button" className="be-del-btn" style={{ flexShrink: 0 }} onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>
        <div className="be-modal-body">
          {filtered.map((m) => (
            <button
              key={m.id}
              type="button"
              className="be-modal-row"
              style={{ width: '100%', border: 'none', background: 'transparent', cursor: 'pointer' }}
              onClick={() => {
                onPick(m);
                onClose();
              }}
            >
              <span style={{ fontSize: 11, color: 'var(--be-text-m)', minWidth: 90 }}>{m.material_number}</span>
              <span style={{ flex: 1, fontWeight: 600, color: 'var(--be-text-h)', fontSize: 13, textAlign: 'left' }}>
                {m.name}
              </span>
              <span style={{ fontSize: 11, color: 'var(--be-text-m)' }}>
                {materialTypeLabel(m.material_type)} · {procurementTypeLabel(m.procurement_type)}
              </span>
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--be-brand)' }}>{unitCode(m, units)}</span>
            </button>
          ))}
          {filtered.length === 0 && (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--be-text-m)', fontSize: 13 }}>
              Sonuç yok.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
