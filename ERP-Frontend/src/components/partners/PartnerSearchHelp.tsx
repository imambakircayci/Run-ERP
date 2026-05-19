'use client';

/**
 * Cari Arama Yardımı (Search Help) — F4-tarzı kapsamlı seçim modali.
 *
 * Kullanım:
 *   <PartnerSearchField
 *     value={partnerId}
 *     onChange={(p) => setPartnerId(p.id)}
 *     partners={partners}
 *     balanceMap={balanceMap}   // opsiyonel: id → bakiye
 *     typeFilter="customer"     // opsiyonel: 'customer'|'supplier'|'personnel'|null
 *   />
 *
 * Sayfa içine bir trigger düğmesi olarak çizilir (seçim varsa avatar + kod + unvan,
 * yoksa "Cari seçin…" + arama ikonu). Tıklayınca tam ekran modal açılır:
 *   - arama (kod / unvan / VKN / şehir / telefon)
 *   - tip chip'leri (Tümü / Müşteri / Tedarikçi / Personel)
 *   - aktif/pasif filtre
 *   - sortable tablo (Kod, Unvan, Tip, VKN, Şehir, Telefon, Bakiye)
 *   - satır tıkla → seç + modali kapat
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronUp,
  Filter,
  Mail,
  MapPin,
  Phone,
  Search,
  SquareArrowOutUpRight,
  User,
  Users,
  X,
} from 'lucide-react';
import type { PartnerResponse } from '@/types';
import { partnerDisplayName } from '@/features/partners/partnerLabels';

/* ============================ Helpers ============================ */

function fmtMoney(value: number, currency: string = 'TRY'): string {
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

function partnerType(p: PartnerResponse): 'customer' | 'supplier' | 'personnel' | 'other' {
  if (p.roles?.is_personnel) return 'personnel';
  if (p.roles?.is_customer) return 'customer';
  if (p.roles?.is_supplier) return 'supplier';
  return 'other';
}

function partnerInitials(p: PartnerResponse): string {
  const name =
    p.legal_name ||
    [p.first_name, p.last_name].filter(Boolean).join(' ') ||
    p.search_name ||
    p.code;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function partnerCity(p: PartnerResponse): string {
  const addr = (p.addresses ?? []).find((a) => a.city) ?? p.addresses?.[0];
  return addr?.city ?? '';
}

function partnerPhone(p: PartnerResponse): string {
  return p.phone1 || p.phone2 || '';
}

/* ============================ Public components ============================ */

export type PartnerSearchFieldProps = {
  value: string;
  onChange: (partner: PartnerResponse) => void;
  partners: PartnerResponse[];
  balanceMap?: Map<string, number>;
  /** Sadece belirli rol(ler)den cari göster (örn. tahsilat için 'customer'). */
  typeFilter?: 'customer' | 'supplier' | 'personnel' | null;
  placeholder?: string;
  disabled?: boolean;
  /** Modal başlığı (varsayılan "Cari Arama Yardımı") */
  modalTitle?: string;
  required?: boolean;
};

export function PartnerSearchField({
  value,
  onChange,
  partners,
  balanceMap,
  typeFilter = null,
  placeholder = 'Cari ara (kod, ad, VKN)…',
  disabled = false,
  modalTitle = 'Cari Arama Yardımı',
  required = false,
}: PartnerSearchFieldProps) {
  const [open, setOpen] = useState(false); // detaylı arama modali
  const [dropOpen, setDropOpen] = useState(false); // inline autocomplete dropdown
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const dropRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dropPos, setDropPos] = useState<{ left: number; top: number; width: number } | null>(null);

  const selected = useMemo(() => partners.find((p) => p.id === value) ?? null, [partners, value]);
  const balance = selected && balanceMap ? balanceMap.get(selected.id) ?? 0 : null;

  // Click-outside ile dropdown'ı kapat (portal'daki dropdown da dahil)
  useEffect(() => {
    function onClick(e: MouseEvent) {
      const t = e.target as Node;
      if (wrapRef.current?.contains(t)) return;
      if (dropRef.current?.contains(t)) return;
      setDropOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  // Dropdown açıkken pozisyonu input'un altına sabitle (sayfa scroll/resize'ı izle)
  useLayoutEffect(() => {
    if (!dropOpen) return;
    function update() {
      const el = wrapRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setDropPos({ left: r.left, top: r.bottom + 4, width: r.width });
    }
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [dropOpen]);

  /** Inline arama sonuçları — typeFilter uygulanır, ilk 25 satır gösterilir. */
  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [] as PartnerResponse[];
    const filtered = partners.filter((p) => {
      if (typeFilter === 'customer' && !p.roles?.is_customer) return false;
      if (typeFilter === 'supplier' && !p.roles?.is_supplier) return false;
      if (typeFilter === 'personnel' && !p.roles?.is_personnel) return false;
      return (
        p.code.toLowerCase().includes(q) ||
        partnerDisplayName(p).toLowerCase().includes(q) ||
        (p.legal_name ?? '').toLowerCase().includes(q) ||
        (p.tax_id ?? '').includes(q) ||
        partnerCity(p).toLowerCase().includes(q) ||
        partnerPhone(p).includes(q)
      );
    });
    return filtered.slice(0, 25);
  }, [partners, query, typeFilter]);

  function pick(p: PartnerResponse) {
    onChange(p);
    setQuery('');
    setDropOpen(false);
    setOpen(false);
  }

  function clearSelection() {
    // Dummy partner ile sıfırlanamaz — parent boş value'yu kabul etmeli; X için "ghost" partner gönderiyoruz.
    // Pratikte parent setF('partner_id', p.id) yapıyor; p.id boş string olamaz. Bunun yerine input'a focus + query = ''
    setQuery('');
    setDropOpen(false);
    // Selection'ı temizlemek için boş id ile partner-like nesne gönderebiliriz; parent'in bunu işleyeceği varsayılır.
    // Güvenli yol: caller'a boş id geçmek yerine inputu focuslayıp kullanıcıya yeni arama yapma fırsatı veriyoruz.
    inputRef.current?.focus();
  }

  return (
    <>
      <div ref={wrapRef} className="relative">
        <div
          className={`flex h-10 w-full items-center gap-1 rounded-[10px] border bg-white pl-2.5 pr-1 transition focus-within:border-[color:var(--primary)] focus-within:ring-[3px] focus-within:ring-[color:var(--primary)]/15 ${
            disabled
              ? 'cursor-not-allowed opacity-50'
              : 'border-[color:var(--border-soft)] hover:border-[color:var(--primary)]/40'
          }`}
        >
          {selected ? (
            <span
              aria-hidden
              className="grid h-6 w-6 shrink-0 place-items-center rounded-[7px] bg-[color:var(--primary-soft,#e0f2fe)] text-[10px] font-bold text-[color:var(--primary-strong)]"
            >
              {partnerInitials(selected)}
            </span>
          ) : (
            <Search className="h-3.5 w-3.5 shrink-0 text-[color:var(--ink-4)]" />
          )}

          <input
            ref={inputRef}
            type="text"
            disabled={disabled}
            value={
              query.length > 0
                ? query
                : selected
                  ? `${selected.code} · ${partnerDisplayName(selected)}`
                  : ''
            }
            onChange={(e) => {
              setQuery(e.target.value);
              setDropOpen(true);
            }}
            onFocus={() => {
              if (!selected) setDropOpen(true);
              else {
                // Seçim varken: tıklayınca seçili metni seçip yazmaya hazır hale getir
                inputRef.current?.select();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && suggestions.length > 0) {
                e.preventDefault();
                pick(suggestions[0]);
              } else if (e.key === 'Escape') {
                setDropOpen(false);
                setQuery('');
              } else if (e.key === 'ArrowDown' && suggestions.length > 0) {
                e.preventDefault();
                setDropOpen(true);
              }
            }}
            placeholder={placeholder + (required ? ' *' : '')}
            className="min-w-0 flex-1 bg-transparent text-[12.5px] text-[color:var(--ink)] outline-none placeholder:text-[color:var(--ink-4)]"
          />

          {balance !== null && selected && query.length === 0 ? (
            <span
              className={`font-mono shrink-0 text-[11px] font-semibold tabular-nums ${
                balance < 0 ? 'text-red-600' : 'text-[color:var(--ink-2)]'
              }`}
            >
              {fmtMoney(balance)}
            </span>
          ) : null}

          {selected && query.length === 0 ? (
            <button
              type="button"
              onClick={clearSelection}
              title="Temizle"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-[7px] text-[color:var(--ink-4)] transition hover:bg-[color:var(--neutral-soft,#f1f5f9)] hover:text-[color:var(--ink-2)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}

          <button
            type="button"
            disabled={disabled}
            onClick={() => setOpen(true)}
            title="Detaylı arama"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[7px] bg-[color:var(--primary-soft,#e0f2fe)] text-[color:var(--primary-strong)] transition hover:bg-[color:var(--primary)] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <SquareArrowOutUpRight className="h-3.5 w-3.5" />
          </button>
        </div>

      </div>

      {/* Inline autocomplete dropdown — Portal: parent overflow:hidden engellemez */}
      {dropOpen && query.trim().length > 0 && dropPos && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={dropRef}
              className="surface-panel fixed z-[100] max-h-[320px] overflow-y-auto rounded-[10px] border border-[color:var(--border-soft)] bg-white shadow-[0_12px_28px_rgba(15,45,98,0.18)]"
              style={{ left: dropPos.left, top: dropPos.top, width: dropPos.width }}
            >
              {suggestions.length === 0 ? (
                <div className="flex flex-col items-center gap-1.5 px-4 py-6 text-center text-[12.5px] text-[color:var(--ink-3)]">
                  <Search className="h-4 w-4 text-[color:var(--ink-4)]" />
                  <span>&quot;{query}&quot; için eşleşen cari yok.</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDropOpen(false);
                      setOpen(true);
                    }}
                    className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-[color:var(--primary)] hover:underline"
                  >
                    <SquareArrowOutUpRight className="h-3 w-3" /> Detaylı aramada dene
                  </button>
                </div>
              ) : (
                <>
                  {suggestions.map((p) => {
                    const bal = balanceMap?.get(p.id) ?? 0;
                    const isSel = value === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onMouseDown={(e) => {
                          // mousedown ile yakala — blur'dan önce çalışsın
                          e.preventDefault();
                          pick(p);
                        }}
                        className="flex w-full items-center gap-2.5 border-b border-border-soft px-3 py-2 text-left transition last:border-b-0 hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
                        style={isSel ? { background: 'var(--primary-soft,#e0f2fe)' } : undefined}
                      >
                        <span
                          aria-hidden
                          className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] bg-[color:var(--primary-soft,#e0f2fe)] text-[11px] font-bold text-[color:var(--primary-strong)]"
                        >
                          {partnerInitials(p)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-[12.5px]">
                            <span className="font-mono text-[11.5px] font-semibold text-[color:var(--ink-2)]">
                              {p.code}
                            </span>
                            <span className="text-[color:var(--ink-4)]">·</span>
                            <span className="truncate font-medium text-[color:var(--ink)]">
                              {partnerDisplayName(p)}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-[color:var(--ink-3)]">
                            {p.tax_id ? <span className="font-mono">VKN {p.tax_id}</span> : null}
                            {partnerCity(p) ? <span>· {partnerCity(p)}</span> : null}
                            {partnerPhone(p) ? <span>· {partnerPhone(p)}</span> : null}
                          </div>
                        </div>
                        {balanceMap ? (
                          <span
                            className={`font-mono shrink-0 text-[11.5px] font-semibold tabular-nums ${
                              bal < 0 ? 'text-red-600' : 'text-[color:var(--ink-2)]'
                            }`}
                          >
                            {fmtMoney(bal)}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                  <div className="flex items-center justify-between border-t border-border-soft bg-white/60 px-3 py-1.5 text-[11px] text-[color:var(--ink-3)]">
                    <span>İlk {suggestions.length} sonuç</span>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setDropOpen(false);
                        setOpen(true);
                      }}
                      className="inline-flex items-center gap-1 font-medium text-[color:var(--primary)] hover:underline"
                    >
                      <SquareArrowOutUpRight className="h-3 w-3" /> Detaylı arama
                    </button>
                  </div>
                </>
              )}
            </div>,
            document.body,
          )
        : null}

      {open ? (
        <PartnerSearchHelpModal
          title={modalTitle}
          partners={partners}
          balanceMap={balanceMap}
          typeFilter={typeFilter}
          selectedId={value}
          onClose={() => setOpen(false)}
          onSelect={pick}
        />
      ) : null}
    </>
  );
}

/* ============================ Modal ============================ */

type SortKey = 'code' | 'name' | 'type' | 'tax' | 'city' | 'balance';

export function PartnerSearchHelpModal({
  title,
  partners,
  balanceMap,
  typeFilter,
  selectedId,
  onClose,
  onSelect,
}: {
  title: string;
  partners: PartnerResponse[];
  balanceMap?: Map<string, number>;
  typeFilter: 'customer' | 'supplier' | 'personnel' | null;
  selectedId?: string;
  onClose: () => void;
  onSelect: (p: PartnerResponse) => void;
}) {
  // ESC ile kapat
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<'hepsi' | 'customer' | 'supplier' | 'personnel'>(
    typeFilter ?? 'hepsi',
  );
  const [showInactive, setShowInactive] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'code',
    dir: 'asc',
  });

  const counts = useMemo(() => {
    let cust = 0,
      sup = 0,
      per = 0;
    for (const p of partners) {
      if (p.roles?.is_customer) cust += 1;
      if (p.roles?.is_supplier) sup += 1;
      if (p.roles?.is_personnel) per += 1;
    }
    return { total: partners.length, customer: cust, supplier: sup, personnel: per };
  }, [partners]);

  const filtered = useMemo(() => {
    let list = partners;
    if (!showInactive) list = list.filter((p) => p.status !== 'PASSIVE');
    if (chip !== 'hepsi') {
      list = list.filter((p) => {
        if (chip === 'customer') return p.roles?.is_customer;
        if (chip === 'supplier') return p.roles?.is_supplier;
        if (chip === 'personnel') return p.roles?.is_personnel;
        return true;
      });
    }
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.code.toLowerCase().includes(q) ||
          partnerDisplayName(p).toLowerCase().includes(q) ||
          (p.legal_name ?? '').toLowerCase().includes(q) ||
          (p.tax_id ?? '').includes(q) ||
          partnerCity(p).toLowerCase().includes(q) ||
          partnerPhone(p).includes(q),
      );
    }
    return [...list].sort((a, b) => {
      let A: string | number = '';
      let B: string | number = '';
      switch (sort.key) {
        case 'code':
          A = a.code;
          B = b.code;
          break;
        case 'name':
          A = partnerDisplayName(a);
          B = partnerDisplayName(b);
          break;
        case 'type':
          A = partnerType(a);
          B = partnerType(b);
          break;
        case 'tax':
          A = a.tax_id ?? '';
          B = b.tax_id ?? '';
          break;
        case 'city':
          A = partnerCity(a);
          B = partnerCity(b);
          break;
        case 'balance':
          A = balanceMap?.get(a.id) ?? 0;
          B = balanceMap?.get(b.id) ?? 0;
          break;
      }
      const cmp =
        typeof A === 'number' && typeof B === 'number'
          ? A - B
          : String(A).localeCompare(String(B), 'tr');
      return sort.dir === 'asc' ? cmp : -cmp;
    });
  }, [partners, showInactive, chip, query, sort, balanceMap]);

  const toggleSort = (k: SortKey) =>
    setSort((s) => (s.key === k ? { key: k, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: 'asc' }));

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/40 px-4 py-6 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="surface-panel relative flex w-full max-w-[1080px] flex-col overflow-hidden rounded-[16px] bg-white shadow-[0_28px_64px_rgba(15,23,42,0.22)]"
        style={{ maxHeight: '85vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start gap-3 border-b border-border-soft px-5 py-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[color:var(--primary-soft,#e0f2fe)] text-[color:var(--primary-strong)]">
            <Search className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-[color:var(--ink)]">{title}</div>
            <div className="mt-0.5 text-[12px] text-[color:var(--ink-3)]">
              Kod, unvan, VKN, şehir veya telefonla arayın. Satıra tıklayarak seçin. ESC ile kapatın.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-[8px] text-[color:var(--ink-3)] transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2.5 border-b border-border-soft bg-white/60 px-4 py-3">
          <div className="relative min-w-[260px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-4)]" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Kod, unvan, VKN, şehir, telefon…"
              className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white pl-8 pr-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
            />
          </div>
          {/* Tip chip'leri (typeFilter prop'u dolu değilse görünür) */}
          {typeFilter === null ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip active={chip === 'hepsi'} count={counts.total} onClick={() => setChip('hepsi')}>
                Hepsi
              </Chip>
              <Chip active={chip === 'customer'} count={counts.customer} onClick={() => setChip('customer')}>
                Müşteri
              </Chip>
              <Chip active={chip === 'supplier'} count={counts.supplier} onClick={() => setChip('supplier')}>
                Tedarikçi
              </Chip>
              <Chip active={chip === 'personnel'} count={counts.personnel} onClick={() => setChip('personnel')}>
                Personel
              </Chip>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-semibold text-blue-800 ring-1 ring-blue-200/60">
              <Filter className="h-3 w-3" />
              {typeFilter === 'customer' ? 'Müşteri' : typeFilter === 'supplier' ? 'Tedarikçi' : 'Personel'}
            </span>
          )}
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] text-[color:var(--ink-2)]">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="h-3.5 w-3.5"
            />
            Pasifler dahil
          </label>
        </div>

        {/* Table */}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[920px] text-left text-[12.5px]">
            <thead className="sticky top-0 z-[1] border-b border-border-soft bg-white/95 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[color:var(--ink-3)] backdrop-blur">
              <tr>
                <Th k="code" sort={sort} onSort={toggleSort} width={110}>Kod</Th>
                <Th k="name" sort={sort} onSort={toggleSort}>Unvan / Ad</Th>
                <Th k="type" sort={sort} onSort={toggleSort} width={120}>Tip</Th>
                <Th k="tax" sort={sort} onSort={toggleSort} width={140}>VKN / TCKN</Th>
                <Th k="city" sort={sort} onSort={toggleSort} width={130}>Şehir</Th>
                <th className="px-3 py-2.5 font-semibold" style={{ width: 160 }}>İletişim</th>
                {balanceMap ? (
                  <Th k="balance" sort={sort} onSort={toggleSort} width={130} align="right">
                    Bakiye
                  </Th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={balanceMap ? 7 : 6}
                    className="px-4 py-12 text-center text-[12.5px] text-[color:var(--ink-3)]"
                  >
                    Eşleşen cari yok.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const t = partnerType(p);
                  const phone = partnerPhone(p);
                  const city = partnerCity(p);
                  const bal = balanceMap?.get(p.id) ?? 0;
                  const isSelected = p.id === selectedId;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => onSelect(p)}
                      className="row-hover cursor-pointer border-b border-border-soft transition-colors last:border-b-0"
                      style={isSelected ? { background: 'var(--primary-soft,#e0f2fe)' } : undefined}
                    >
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-[12.5px] font-semibold text-[color:var(--ink)]">
                          {p.code}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <span
                            aria-hidden
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-[color:var(--primary-soft,#e0f2fe)] text-[11px] font-bold text-[color:var(--primary-strong)]"
                          >
                            {partnerInitials(p)}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-[12.5px] font-medium text-[color:var(--ink)]">
                              {partnerDisplayName(p)}
                            </div>
                            {p.legal_name && p.legal_name !== partnerDisplayName(p) ? (
                              <div className="truncate text-[11px] text-[color:var(--ink-3)]">
                                {p.legal_name}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <TypeTag type={t} />
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-[12px] text-[color:var(--ink-2)]">
                          {p.tax_id || '—'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {city ? (
                          <span className="inline-flex items-center gap-1 text-[12px] text-[color:var(--ink-2)]">
                            <MapPin className="h-3 w-3 text-[color:var(--ink-4)]" />
                            {city}
                          </span>
                        ) : (
                          <span className="text-[color:var(--ink-4)]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col gap-0.5">
                          {phone ? (
                            <span className="inline-flex items-center gap-1 text-[11.5px] text-[color:var(--ink-2)]">
                              <Phone className="h-3 w-3 text-[color:var(--ink-4)]" />
                              {phone}
                            </span>
                          ) : null}
                          {p.email1 ? (
                            <span className="inline-flex items-center gap-1 text-[11.5px] text-[color:var(--ink-3)]">
                              <Mail className="h-3 w-3 text-[color:var(--ink-4)]" />
                              <span className="truncate">{p.email1}</span>
                            </span>
                          ) : null}
                          {!phone && !p.email1 ? (
                            <span className="text-[color:var(--ink-4)]">—</span>
                          ) : null}
                        </div>
                      </td>
                      {balanceMap ? (
                        <td className="px-3 py-2.5 text-right">
                          <span
                            className={`font-mono text-[12.5px] font-semibold tabular-nums ${
                              bal < 0 ? 'text-red-600' : 'text-[color:var(--ink)]'
                            }`}
                          >
                            {fmtMoney(bal)}
                          </span>
                        </td>
                      ) : null}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-border-soft bg-white/60 px-5 py-2.5 text-[12px] text-[color:var(--ink-3)]">
          <span>
            <strong className="font-semibold text-[color:var(--ink-2)]">{filtered.length}</strong> /{' '}
            {partners.length} cari eşleşti
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-[8px] px-3 text-[12px] font-medium text-[color:var(--ink-2)] transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================ Sub-components ============================ */

function Th({
  k,
  sort,
  onSort,
  children,
  width,
  align,
}: {
  k: SortKey;
  sort: { key: SortKey; dir: 'asc' | 'desc' };
  onSort: (k: SortKey) => void;
  children: React.ReactNode;
  width?: number;
  align?: 'left' | 'right' | 'center';
}) {
  const active = sort.key === k;
  const alignCls = align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';
  return (
    <th
      style={{ width }}
      onClick={() => onSort(k)}
      className={`cursor-pointer select-none px-3 py-2.5 font-semibold ${alignCls}`}
    >
      <span className={`inline-flex items-center gap-1 ${active ? 'text-[color:var(--primary)]' : ''}`}>
        {children}
        {active ? (
          sort.dir === 'asc' ? (
            <ChevronUp className="h-3 w-3" />
          ) : (
            <ChevronDown className="h-3 w-3" />
          )
        ) : (
          <ChevronDown className="h-3 w-3 opacity-30" />
        )}
      </span>
    </th>
  );
}

function Chip({
  active,
  count,
  onClick,
  children,
}: {
  active: boolean;
  count: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-medium transition ${
        active
          ? 'bg-[color:var(--primary)] text-white shadow-[0_4px_12px_rgba(0,102,204,0.22)]'
          : 'border border-[color:var(--border-soft)] bg-white text-[color:var(--ink-2)] hover:bg-[color:var(--neutral-soft,#f1f5f9)]'
      }`}
    >
      {children}
      <span
        className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold ${
          active ? 'bg-white/20 text-white' : 'bg-[color:var(--neutral-soft,#f1f5f9)] text-[color:var(--ink-3)]'
        }`}
      >
        {count}
      </span>
    </button>
  );
}

function TypeTag({ type }: { type: 'customer' | 'supplier' | 'personnel' | 'other' }) {
  const map = {
    customer: {
      bg: 'bg-blue-50',
      fg: 'text-blue-800',
      ring: 'ring-blue-200/60',
      Icon: User,
      label: 'Müşteri',
    },
    supplier: {
      bg: 'bg-emerald-50',
      fg: 'text-emerald-800',
      ring: 'ring-emerald-200/60',
      Icon: Users,
      label: 'Tedarikçi',
    },
    personnel: {
      bg: 'bg-amber-50',
      fg: 'text-amber-800',
      ring: 'ring-amber-200/60',
      Icon: User,
      label: 'Personel',
    },
    other: {
      bg: 'bg-slate-100',
      fg: 'text-slate-700',
      ring: 'ring-slate-200',
      Icon: User,
      label: '—',
    },
  }[type];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ring-1 ${map.bg} ${map.fg} ${map.ring}`}
    >
      <map.Icon className="h-3 w-3" />
      {map.label}
    </span>
  );
}
