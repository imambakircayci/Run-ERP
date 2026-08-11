import type { FocusEvent, KeyboardEvent } from 'react';
import type { BomTreeNode, MaterialResponse } from '@/types';
import type {
  PurchaseRequisitionHeaderResponse,
  PurchaseRequisitionPriority,
} from '@/features/procurement/services/procurementApi';
import { cn } from '@/utils/cn';
import { randomUUID } from '@/utils/randomUUID';
import { isServiceMaterial } from '@/features/materials/materialLabels';

/** Satınalma belgelerinde seçilebilen para birimleri. */
export const PROCUREMENT_CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP'] as const;

/** Para birimi kodu → okunabilir ad (arama yardımı görünümü). */
export const PROCUREMENT_CURRENCY_LABELS: Record<string, string> = {
  TRY: 'Türk Lirası',
  USD: 'ABD Doları',
  EUR: 'Euro',
  GBP: 'İngiliz Sterlini',
};

export { isServiceMaterial } from '@/features/materials/materialLabels';

export const fieldBase =
  'h-8 w-full rounded-lg border border-slate-200/80 bg-white/90 px-2.5 text-xs text-slate-800 shadow-sm shadow-slate-900/5 outline-none transition-all placeholder:text-slate-500 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60';
export const selectClass = cn('block', fieldBase);
export const inputClass = fieldBase;

export type RequestLine = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  price_source: 'master' | 'revised';
  /** Talep kalemi teslimat deposu (şubeye bağlı) */
  warehouse_id: string;
};

export type BundleComponentPricing = {
  material_id: string;
  material_number: string;
  material_name: string;
  quantity: number;
  unit_code: string;
  master_sales_price: number;
  revised_sales_price: string;
};

/**
 * Girdi metnini (TR: 1.234,56 / 1.000,50 veya 10,5) JS sayısına dönüştürebilecek kanonik metne çevirir.
 * Tek noktada: ondalık ayracı; birden çok noktada: binlik; sağdaki 3 hane 1,000/10.000 biçimindeyse ondalık değil binlik sayılır.
 */
function normalizeDecimalString(raw: string): string | null {
  const s0 = raw.trim();
  if (!s0) return null;
  const neg = s0[0] === '−' || s0[0] === '-';
  const s = s0
    .replace(/^[−-]/, '')
    .replace(/\s/g, '')
    .replace(/，/g, ',');
  if (s === '' || s === '.' || s === ',') return null;
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasComma && hasDot) {
    // TR: 1.234,56
    return (neg ? '-' : '') + s.replace(/\./g, '').replace(',', '.');
  }
  if (hasComma) {
    if ((s.match(/,/g) || []).length > 1) {
      const i = s.lastIndexOf(',');
      return (neg ? '-' : '') + s.slice(0, i).replace(/,/g, '') + '.' + s.slice(i + 1).replace(/[^\d]/g, '');
    }
    return (neg ? '-' : '') + s.replace(',', '.');
  }
  if (hasDot) {
    const parts = s.split('.');
    if (parts.length > 2) {
      // 1.234.567
      return (neg ? '-' : '') + parts.join('');
    }
    if (parts.length === 2) {
      const a = parts[0] ?? '';
      const b = parts[1] ?? '';
      if (b.length === 0) return (neg ? '-' : '') + a + '.';
      if (b.length === 3 && a.length > 0 && a !== '0' && /^\d+$/.test(a) && /^\d{3}$/.test(b)) {
        // 1.000, 10.000 (bin ayracı) — 0,5 ve 0.000 ayrı dal
        return (neg ? '-' : '') + a + b;
      }
      return (neg ? '-' : '') + a + '.' + b;
    }
  }
  return (neg ? '-' : '') + s;
}

export function parseNum(value: string): number | null {
  const raw = value.trim();
  if (!raw) return null;
  const n = Number(normalizeDecimalString(raw) ?? 'nan');
  return Number.isFinite(n) ? n : null;
}

/**
 * Görüntülenen değer sayısal olarak 0 iken tüm metni seçer; yeni basılan rakam 0'ın yanına eklenmez
 * (örn. "0" üzerine "5" -> "5"). Önce aynı tick’te `select` (rAF yalnız yedek; gecikmede 0233 oluşabiliyor).
 */
export function selectAllIfNumericZero(e: FocusEvent<HTMLInputElement>, raw: string): void {
  if (e.currentTarget.disabled || e.currentTarget.readOnly) return;
  if (parseNum(raw) !== 0) return;
  const el = e.currentTarget;
  el.select();
  requestAnimationFrame(() => {
    if (document.activeElement === el) {
      el.select();
    }
  });
}

const LONE_ZERO_RE = /^0$/;

/**
 * Odak/selection cihazda yine de tutmazsa: yalnız alan "0" iken 1–9 basıldığında 0'ı bırakıp tek rakam yazar; "0233" engellenir.
 * Ondalık/virgül (0,5) için 0, virgül vb. ayrıca aşağıda bırakılır.
 */
export function onLoneZeroDigitKeyDown(
  e: KeyboardEvent<HTMLInputElement>,
  raw: string,
  sanitize: (s: string) => string,
  onNext: (next: string) => void,
): void {
  if (e.currentTarget.disabled || e.currentTarget.readOnly) return;
  if (e.nativeEvent.isComposing) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key.length !== 1 || e.key < '1' || e.key > '9') return;
  const t = (raw || '').replace(/\s/g, '').trim();
  if (!LONE_ZERO_RE.test(t)) return;
  e.preventDefault();
  onNext(sanitize(e.key));
}

export function sanitizeDecimalInput(value: string): string {
  const trimmed = value.replace(/\s/g, '');
  let out = '';
  let hasSep = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch >= '0' && ch <= '9') {
      out += ch;
      continue;
    }
    if ((ch === '.' || ch === ',') && !hasSep) {
      out += ',';
      hasSep = true;
    }
  }
  return out;
}

/**
 * Mal kabul gibi büyük fiyat alanlarında TR biçiminde (1.234,56) yazmaya ve yapıştırmaya izin verir; blur’da `parseNum`+`formatDecimal` ile toparlanır.
 */
export function sanitizeTrDecimalInput(s: string): string {
  let t = s.replace(/[^\d.,\-\s\u00a0，]/g, '').replace(/，/g, ',');
  t = t.replace(/[\s\u00a0]+/g, '');
  if (t === '' || t === '-' || t === '−') return t;
  const neg = t[0] === '-' || t[0] === '−';
  if (neg) t = t.slice(1);
  if ((t.match(/,/g) || []).length > 1) {
    const i = t.lastIndexOf(',');
    t = t.slice(0, i).replace(/,/g, '') + ',' + t.slice(i + 1);
  }
  return (neg ? '-' : '') + t;
}

export function formatDecimal(value: string, maxFractionDigits = 4): string {
  const n = parseNum(value);
  if (n == null) return '';
  return n.toLocaleString('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFractionDigits,
  });
}

/** Birim fiyat blur: TR, en az 2 en çok 4 ondalık (satır tutarı ile uyumlu para görünümü). */
export function formatCurrencyLikeInputTr(value: string): string {
  const raw = value.trim();
  if (raw === '') return '';
  const n = parseNum(value);
  if (n == null) return '';
  return n.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

/** Salt okunur tutarlar: daima 2 ondalık (TR). */
export function formatMoneyDisplayTr(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function lineTotal(quantity: string, unitPrice: string): number {
  const q = parseNum(quantity) ?? 0;
  const p = parseNum(unitPrice) ?? 0;
  return q * p;
}

export function headerTotalFromApi(h: PurchaseRequisitionHeaderResponse): number {
  return (h.lines ?? []).reduce((sum, l) => {
    const q = Number(l.quantity);
    const p = l.unit_price != null && l.unit_price !== '' ? Number(l.unit_price) : 0;
    const qq = Number.isFinite(q) ? q : 0;
    const pp = Number.isFinite(p) ? p : 0;
    return sum + qq * pp;
  }, 0);
}

export function collectDirectComponents(
  root: BomTreeNode,
): Array<{
  material_id: string;
  material_number: string;
  material_name: string;
  quantity: number;
  unit_of_measure_id: string;
}> {
  return (root.children ?? []).map((child) => ({
    material_id: child.material_id,
    material_number: child.material_number ?? '—',
    material_name: child.material_name ?? '—',
    quantity: parseNum(child.quantity) ?? 0,
    unit_of_measure_id: child.unit_of_measure_id,
  }));
}

export function emptyLine(): RequestLine {
  return {
    key: randomUUID(),
    material_id: '',
    unit_of_measure_id: '',
    quantity: '1',
    unit_price: '',
    price_source: 'master',
    warehouse_id: '',
  };
}

export function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function linesFromServerHeader(h: PurchaseRequisitionHeaderResponse): RequestLine[] {
  const rows = h.lines ?? [];
  if (rows.length === 0) return [emptyLine()];
  return rows.map((l) => ({
    key: randomUUID(),
    material_id: l.material_id,
    unit_of_measure_id: l.unit_of_measure_id,
    quantity: formatDecimal(String(l.quantity), 3),
    unit_price: l.unit_price != null && l.unit_price !== '' ? formatCurrencyLikeInputTr(String(l.unit_price)) : '',
    price_source: 'master',
    warehouse_id: l.warehouse_id?.trim() ?? '',
  }));
}

export function buildPayload(
  lines: RequestLine[],
  requestDate: string,
  notes: string,
  context?: {
    branchId: string;
    partnerId: string;
    priority?: PurchaseRequisitionPriority;
    currencyCode?: string;
  },
  materialMap?: Map<string, MaterialResponse>,
): {
  request_date: string;
  priority: PurchaseRequisitionPriority;
  currency_code: string;
  notes: string | null;
  branch_id: string;
  partner_id: string | null;
  contact_person: string | null;
  lines: {
    material_id: string;
    unit_of_measure_id: string;
    quantity: number;
    unit_price: number;
    warehouse_id: string | null;
  }[];
} | null {
  const br = context?.branchId?.trim() || '';
  if (!br) return null;
  const payloadLines = lines
    .filter((l) => {
      if (!l.material_id || !l.unit_of_measure_id) return false;
      const service = isServiceMaterial(materialMap?.get(l.material_id));
      return service || Boolean(l.warehouse_id?.trim());
    })
    .map((l) => {
      const q = parseNum(l.quantity);
      const up = parseNum(l.unit_price);
      const service = isServiceMaterial(materialMap?.get(l.material_id));
      return {
        material_id: l.material_id,
        unit_of_measure_id: l.unit_of_measure_id,
        warehouse_id: service ? null : l.warehouse_id.trim(),
        quantity: q ?? 0,
        unit_price: up,
      };
    })
    .filter(
      (l) =>
        l.quantity > 0 &&
        l.unit_price != null &&
        Number.isFinite(l.unit_price) &&
        l.unit_price >= 0,
    )
    .map((l) => ({
      material_id: l.material_id,
      unit_of_measure_id: l.unit_of_measure_id,
      warehouse_id: l.warehouse_id,
      quantity: l.quantity,
      unit_price: l.unit_price!,
    }));
  if (!payloadLines.length) return null;
  const pr = context?.partnerId?.trim() || null;
  return {
    request_date: requestDate,
    priority: context?.priority ?? 'normal',
    currency_code: (context?.currencyCode || 'TRY').trim().toUpperCase(),
    notes: notes.trim() || null,
    branch_id: br,
    partner_id: pr,
    contact_person: null,
    lines: payloadLines,
  };
}

/**
 * Satınalma süreçlerinde yeni satır seçiminde listelenmeyen malzemeler:
 * - dinamik paket (`bundle_type === DYNAMIC`),
 * - pasif (`is_active === false`),
 * - satınalmaya kapalı (`purchase_blocked`).
 * (Backend de pasif/bloklu malzemeyi reddeder; bu ön-filtre kullanıcının onları hiç seçememesini sağlar.)
 */
export function isProcurementMaterialSelectable(m: MaterialResponse): boolean {
  if (String(m.bundle_type ?? '').toUpperCase() === 'DYNAMIC') return false;
  if (m.is_active === false) return false;
  if (m.purchase_blocked) return false;
  return true;
}

function canonUuid(raw: string | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[{}]/g, '');
}

/** İki kimlik UUID (veya yakın biçim) eş mi; büyük/küçük harf ve fazladan süslü parantez farkını yok sayar. */
function procurementLocationIdsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const ca = canonUuid(a);
  const cb = canonUuid(b);
  if (!ca || !cb) return false;
  return ca === cb;
}

/**
 * Talep deposu seçilmeden önce: yalnızca seçili şubede tanımlı stok bağlamı (`branch_ids` / `all_branches`).
 */
export function materialMatchesProcurementBranchOnly(m: MaterialResponse, branchId: string): boolean {
  const br = canonUuid(branchId);
  if (!br) {
    return true;
  }
  if (m.all_branches === true) {
    return true;
  }
  const branchScope = (m.branch_ids ?? []).map((id) => canonUuid(id)).filter(Boolean);
  return branchScope.includes(br);
}

/**
 * SAT malzeme listesi — şube (stok: MaterialBranch / all_branches) + kartta tanımlı varsayılan depo.
 *
 * Şube:
 * - `all_branches === true` → şube seçimine göre süzüm yok.
 * - Aksi halde `branch_ids` içinde seçili şube kimliği olmalı (API’nin liste yanıttaki değeriyle birebir, harf gövdesi eşlemesi için normalize edilir).
 *
 * Talep deposu:
 * - Kartta `default_warehouse_id` doluysa yalnızca seçilen talep deposu ile eşleşen kalemler (malzeme formundaki varsayılan depo).
 * - Boşsa: şube uygun ise tüm depolar için listelenir.
 */
export function materialMatchesProcurementLocation(
  m: MaterialResponse,
  branchId: string,
  warehouseId: string,
): boolean {
  const br = canonUuid(branchId);
  const wh = canonUuid(warehouseId);
  if (!br || !wh) {
    return true;
  }

  if (m.all_branches === true) {
    const def = m.default_warehouse_id?.trim();
    if (def && !procurementLocationIdsMatch(def, warehouseId)) {
      return false;
    }
    return true;
  }

  const branchScope = (m.branch_ids ?? []).map((id) => canonUuid(id)).filter(Boolean);
  if (!branchScope.includes(br)) {
    return false;
  }

  const defWh = m.default_warehouse_id?.trim();
  if (defWh && !procurementLocationIdsMatch(defWh, warehouseId)) {
    return false;
  }
  return true;
}

/**
 * SAT/SAS/MAK malzeme listesi — belge para birimi süzümü (katı eşleşme).
 *
 * Malzeme kartının para birimi (`material.currency`, varsayılan TRY) belge para
 * birimiyle aynı değilse malzeme listeye alınmaz. `currencyCode` boşsa süzüm yok.
 */
export function materialMatchesProcurementCurrency(
  m: MaterialResponse,
  currencyCode: string,
): boolean {
  const cur = (currencyCode ?? '').trim().toUpperCase();
  if (!cur) return true;
  return String(m.currency ?? 'TRY').trim().toUpperCase() === cur;
}

/**
 * Bir satırın seçili malzemesi, seçili şube/depo ile tutarlı mı?
 * Tutarsızsa anlık olarak gösterilecek Türkçe hata metni; tutarlıysa `null`.
 *
 * Kullanım: malzeme önce, şube sonra seçildiğinde (ya da şube değiştiğinde) satırda
 * kalan malzeme artık seçili şubede tanımlı olmayabilir — bu durumda satır anında
 * işaretlenir ve belge oluşturma engellenir.
 *
 * - `materialId` boşsa: malzeme henüz seçilmemiş — bu doğrulamanın konusu değil (`null`).
 * - `branchId` boşsa: şube olmadan malzeme-şube uyumu denetlenemez (`null`).
 * - `material` katalogda yoksa: silinmiş/erişilemez malzeme — hata.
 */
export function procurementLineLocationError(
  materialId: string,
  material: MaterialResponse | undefined | null,
  branchId: string,
  warehouseId: string | null | undefined,
  currencyCode?: string | null,
): string | null {
  if (!materialId.trim()) return null;
  if (!branchId.trim()) return null;
  if (!material) {
    return 'Seçili malzeme katalogda bulunamadı. Lütfen malzemeyi yeniden seçin.';
  }
  if (!isProcurementMaterialSelectable(material)) {
    return 'Bu malzeme türü satınalma süreçlerinde kullanılamaz.';
  }
  if (!materialMatchesProcurementBranchOnly(material, branchId)) {
    return 'Bu malzeme seçili şubede tanımlı değil. Şubeyi ya da malzemeyi değiştirin.';
  }
  if (!isServiceMaterial(material)) {
    const wh = (warehouseId ?? '').trim();
    if (wh && !materialMatchesProcurementLocation(material, branchId, wh)) {
      return 'Bu malzeme seçili depoya uygun değil — malzeme kartındaki varsayılan depo farklı.';
    }
  }
  const cur = (currencyCode ?? '').trim();
  if (cur && !materialMatchesProcurementCurrency(material, cur)) {
    return `Bu malzemenin para birimi belge para birimiyle (${cur.toUpperCase()}) aynı değil.`;
  }
  return null;
}
