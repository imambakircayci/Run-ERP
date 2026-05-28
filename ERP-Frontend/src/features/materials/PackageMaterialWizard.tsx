'use client';

import { useState, useEffect, useMemo, useCallback, useRef, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

import { ArrowLeft, ChevronDown, ChevronUp, Dices, Eye, Loader2, Pencil, Plus, Save, Trash2 } from 'lucide-react';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';

import { activateBom, createBom, listBomsByMaterial, patchBom } from '@/features/bom/services/bomApi';
import type { MaterialNumberCategory } from '@/features/materials/materialNumberCategory';
import { createMaterial, getMaterial, getNextMaterialNumber, listMaterials, patchMaterial } from '@/features/materials/services/materialApi';
import { listTurkeyVatRates } from '@/features/materials/services/vatRatesApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type {
  APIResponse,
  BomHeaderResponse,
  ExchangeRateDatePayload,
  MaterialResponse,
  TurkeyVatRateOption,
  UnitOfMeasureResponse,
} from '@/types';
import type { AxiosError } from 'axios';
import { getGeneralExchangeRatesByDate } from '@/features/sales/services/salesApi';
import { BranchScopeFields } from '@/components/branch/BranchScopeFields';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { MaterialsWorkspaceBody, MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import { cn } from '@/utils/cn';

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

const noStepper =
  '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';

const MAX_EXCHANGE_RATE_FALLBACK_DAYS = 7;

function parseDecimalInput(raw: string): number {
  let t = raw.trim().replace(/\s/g, '');
  if (t.includes(',') && t.includes('.')) {
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (t.includes(',')) {
    t = t.replace(',', '.');
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
}

function buildRatesMapFromPayload(data: ExchangeRateDatePayload | null): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of data?.rates ?? []) {
    const unit = Number(row.unit) > 0 ? Number(row.unit) : 1;
    const rawValue = parseDecimalInput(String(row.value));
    if (!Number.isFinite(rawValue) || rawValue <= 0) continue;
    const ratePerOne = rawValue / unit;
    if (Number.isFinite(ratePerOne) && ratePerOne > 0) {
      map.set(row.currency_code.toUpperCase(), ratePerOne);
    }
  }
  return map;
}

/** `rates`: TRY karşılığı (1 birim yabancı para = kaç TRY). */
function convertToPackCurrency(
  amount: number,
  fromCur: string,
  toCur: string,
  rates: Map<string, number>,
): number | null {
  const f = fromCur.trim().toUpperCase().replace('TL', 'TRY');
  const t = toCur.trim().toUpperCase().replace('TL', 'TRY');
  if (!Number.isFinite(amount)) return null;
  if (f === t) return amount;
  const toTry = (amt: number, cur: string): number | null => {
    if (cur === 'TRY') return amt;
    const r = rates.get(cur);
    if (r == null || r <= 0) return null;
    return amt * r;
  };
  const tryAm = toTry(amount, f);
  if (tryAm == null) return null;
  if (t === 'TRY') return tryAm;
  const rT = rates.get(t);
  if (rT == null || rT <= 0) return null;
  return tryAm / rT;
}

function unitNetToTry(unitInPackCur: number, packCur: string, rates: Map<string, number>): number | null {
  const p = packCur.trim().toUpperCase().replace('TL', 'TRY');
  if (p === 'TRY') return unitInPackCur;
  const r = rates.get(p);
  if (r == null || r <= 0) return null;
  return unitInPackCur * r;
}

type AssemblyUnit = 'HOUR' | 'MINUTE' | 'DAY';

type Line = {
  key: string;
  component_material_id: string;
  quantity: string;
  unit_price: string;
  unit_of_measure_id: string;
  scrap_rate: string;
  is_critical: boolean;
  note: string;
  expanded: boolean;
};

function numFromApi(v: string | null | undefined): string {
  if (v == null || v === '') return '0';
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : '0';
}

function fmtTr(n: number, maxFrac = 2): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: maxFrac, maximumFractionDigits: maxFrac });
}

const FALLBACK_TURKEY_VAT_OPTIONS: TurkeyVatRateOption[] = [
  { rate_percent: '0', label: '%0 — İstisna / sıfır oran' },
  { rate_percent: '1', label: '%1 — Temel gıda, kitap, bazı mal ve hizmetler' },
  { rate_percent: '10', label: '%10 — İndirimli oran' },
  { rate_percent: '20', label: '%20 — Genel oran' },
];

function canonicalVatRateKey(raw: string): string {
  const n = Number(raw.trim());
  return Number.isFinite(n) ? String(n) : raw.trim();
}

type WizardMode = 'new' | 'view' | 'edit';

export default function PackageMaterialWizard({
  existingMaterialId = null,
  mode: initialMode = 'new',
}: {
  existingMaterialId?: string | null;
  mode?: WizardMode;
} = {}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const canAccess = true;

  const [mode, setMode] = useState<WizardMode>(initialMode);
  const readOnly = mode === 'view';
  const isExisting = Boolean(existingMaterialId);
  const [existingLoading, setExistingLoading] = useState<boolean>(isExisting);
  const [existingBomId, setExistingBomId] = useState<string | null>(null);

  const [bundleKind, setBundleKind] = useState<'STATIC' | 'DYNAMIC'>('STATIC');
  const [materialNumber, setMaterialNumber] = useState('');
  const [manualNumber, setManualNumber] = useState(false);
  const [nextBusy, setNextBusy] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [currency, setCurrency] = useState('TRY');
  /** Satır toplamına eklenen fark (manuel satış düzenlemesi veya yeni satır sonrası üzerine ekleme). */
  const [priceAdjustment, setPriceAdjustment] = useState(0);
  const [vatRateOptions, setVatRateOptions] = useState<TurkeyVatRateOption[]>([]);
  const [vatRate, setVatRate] = useState('20');
  const [otvRate, setOtvRate] = useState('0');
  const [salesDiscountRate, setSalesDiscountRate] = useState('0');
  const [ratesData, setRatesData] = useState<ExchangeRateDatePayload | null>(null);

  const [minStock, setMinStock] = useState('5');
  const [maxStock, setMaxStock] = useState('100');
  const [criticalStock, setCriticalStock] = useState('10');
  const [assemblyDuration, setAssemblyDuration] = useState('1');
  const [assemblyUnit, setAssemblyUnit] = useState<AssemblyUnit>('HOUR');
  const [leadTimeDays, setLeadTimeDays] = useState('3');

  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [catalog, setCatalog] = useState<MaterialResponse[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [createConfirmOpen, setCreateConfirmOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [allBranchesPkg, setAllBranchesPkg] = useState(false);
  const [branchIdsPkg, setBranchIdsPkg] = useState<string[]>([]);
  const [branchCatalog, setBranchCatalog] = useState<AccountingBranch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);

  const categoryForNumber = useMemo((): MaterialNumberCategory | null => {
    if (bundleKind === 'STATIC') return 'static_package';
    if (bundleKind === 'DYNAMIC') return 'dynamic_package';
    return null;
  }, [bundleKind]);

  const componentOptions = useMemo(
    () => catalog.filter((m) => !m.bundle_type && m.is_active),
    [catalog],
  );

  const baseUnitCode = useMemo(() => units.find((u) => u.id === baseUnitId)?.code ?? '—', [units, baseUnitId]);

  const lineSum = useMemo(() => {
    return lines.reduce((acc, l) => {
      const q = Number(l.quantity) || 0;
      const p = Number(l.unit_price) || 0;
      return acc + q * p;
    }, 0);
  }, [lines]);

  const ratesMap = useMemo(() => buildRatesMapFromPayload(ratesData), [ratesData]);

  const headerNetNum = useMemo(() => lineSum + priceAdjustment, [lineSum, priceAdjustment]);

  const salesNetNum = headerNetNum;
  const vatNum = useMemo(() => (vatRate.trim() === '' ? 0 : Number(canonicalVatRateKey(vatRate)) || 0), [vatRate]);
  const otvNum = useMemo(() => (otvRate.trim() === '' ? 0 : Number(otvRate) || 0), [otvRate]);

  const vatSelectOptions = useMemo(() => {
    const base = vatRateOptions.length ? vatRateOptions : FALLBACK_TURKEY_VAT_OPTIONS;
    const keys = new Set(base.map((o) => canonicalVatRateKey(o.rate_percent)));
    const currentKey = canonicalVatRateKey(vatRate);
    if (currentKey && !keys.has(currentKey)) {
      return [
        ...base,
        { rate_percent: vatRate, label: `%${vatRate} — Kayıtlı (standart dışı); geçerli bir KDV seçin` },
      ];
    }
    return base;
  }, [vatRateOptions, vatRate]);

  /** Kur tablosundaki (TCMB) para birimleri + TRY. */
  const currencyOptions = useMemo(() => {
    const fromRates = new Set<string>();
    for (const r of ratesData?.rates ?? []) {
      const c = String(r.currency_code ?? '')
        .toUpperCase()
        .trim();
      if (c.length === 3) fromRates.add(c);
    }
    const rest = Array.from(fromRates)
      .filter((c) => c !== 'TRY')
      .sort((a, b) => a.localeCompare(b, 'tr'));
    const base = rest.length === 0 ? ['TRY', 'USD', 'EUR', 'GBP'] : ['TRY', ...rest];
    const cur = currency.trim().toUpperCase();
    if (cur && !base.includes(cur)) {
      return [...base, cur].sort((a, b) => (a === 'TRY' ? -1 : b === 'TRY' ? 1 : a.localeCompare(b, 'tr')));
    }
    return base;
  }, [ratesData, currency]);
  const discNum = useMemo(() => Number(salesDiscountRate) || 0, [salesDiscountRate]);

  const netAfterDiscount = useMemo(() => {
    const d = Math.min(Math.max(discNum, 0), 100);
    return salesNetNum * (1 - d / 100);
  }, [salesNetNum, discNum]);

  const grossWithTax = useMemo(() => {
    return netAfterDiscount * (1 + vatNum / 100 + otvNum / 100);
  }, [netAfterDiscount, vatNum, otvNum]);

  const linesValid = useMemo(
    () =>
      lines.length > 0 &&
      lines.every(
        (l) =>
          l.component_material_id &&
          l.unit_of_measure_id &&
          (Number(l.quantity) || 0) > 0,
      ),
    [lines],
  );

  const canSave = Boolean(name.trim() && linesValid);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    const today = new Date().toISOString().slice(0, 10);
    try {
      const [u, mats, branches, vatList, ratesPayload] = await Promise.all([
        listUnitsOfMeasure(),
        listMaterials({ limit: 500 }),
        listBranches().catch(() => []),
        listTurkeyVatRates().catch(() => []),
        getGeneralExchangeRatesByDate({
          date: today,
          max_fallback_days: MAX_EXCHANGE_RATE_FALLBACK_DAYS,
        }).catch(() => null),
      ]);
      setRatesData(ratesPayload);
      setVatRateOptions(vatList.length ? vatList : FALLBACK_TURKEY_VAT_OPTIONS);
      setUnits(u);
      setCatalog(mats);
      setBranchCatalog(branches.filter((x) => x.is_active));
      setBaseUnitId((prev) => prev || u[0]?.id || '');
    } catch {
      setRatesData(null);
      setVatRateOptions(FALLBACK_TURKEY_VAT_OPTIONS);
      setUnits([]);
      setCatalog([]);
      setBranchCatalog([]);
    } finally {
      setLoadingRefs(false);
      setBranchesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (branchesLoading || branchCatalog.length === 0 || allBranchesPkg) return;
    setBranchIdsPkg((prev) => {
      if (prev.length > 0) return prev;
      const def = branchCatalog.find((x) => x.is_default) || branchCatalog[0];
      return def ? [def.id] : [];
    });
  }, [branchesLoading, branchCatalog, allBranchesPkg]);

  useEffect(() => {
    if (isExisting) return; // mevcut paket düzenlemesinde otomatik kod tahsisi yapılmaz
    if (!categoryForNumber || manualNumber) return;
    let c = false;
    void (async () => {
      try {
        const n = await getNextMaterialNumber(categoryForNumber);
        if (!c) setMaterialNumber(n);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      c = true;
    };
  }, [categoryForNumber, manualNumber, isExisting]);

  // Mevcut paketi yükle (view/edit modu).
  useEffect(() => {
    if (!existingMaterialId) return;
    let cancelled = false;
    setExistingLoading(true);
    void (async () => {
      try {
        const [mat, boms] = await Promise.all([
          getMaterial(existingMaterialId),
          listBomsByMaterial(existingMaterialId).catch(() => [] as BomHeaderResponse[]),
        ]);
        if (cancelled) return;
        // Paket alanları
        setBundleKind((mat.bundle_type === 'DYNAMIC' ? 'DYNAMIC' : 'STATIC') as 'STATIC' | 'DYNAMIC');
        setMaterialNumber(mat.material_number);
        setManualNumber(true);
        setName(mat.name);
        setDescription(mat.description ?? '');
        setInternalNote(mat.internal_note ?? '');
        setBaseUnitId(mat.base_unit_of_measure_id || '');
        setCurrency(mat.currency || 'TRY');
        setVatRate(String(parseDecimalInput(mat.vat_rate)));
        setOtvRate(String(parseDecimalInput(mat.special_consumption_tax_rate)));
        setSalesDiscountRate(String(parseDecimalInput(mat.sales_discount_rate ?? '0')));
        setMinStock(String(parseDecimalInput(mat.min_stock_level)));
        setMaxStock(String(parseDecimalInput(mat.max_stock_level)));
        setCriticalStock(String(parseDecimalInput(mat.critical_stock_level)));
        if (mat.assembly_duration != null && mat.assembly_duration !== '') {
          setAssemblyDuration(String(parseDecimalInput(mat.assembly_duration)));
        }
        const au = mat.assembly_duration_unit;
        if (au === 'HOUR' || au === 'MINUTE' || au === 'DAY') setAssemblyUnit(au);
        if (mat.lead_time_days != null) setLeadTimeDays(String(mat.lead_time_days));
        if (typeof mat.all_branches === 'boolean') setAllBranchesPkg(mat.all_branches);
        if (Array.isArray(mat.branch_ids)) setBranchIdsPkg(mat.branch_ids);
        // BOM satırları (aktif olanı tercih et)
        const activeBom = boms.find((b) => b.is_active) ?? boms[0] ?? null;
        if (activeBom) {
          setExistingBomId(activeBom.id);
          setLines(
            activeBom.lines
              .slice()
              .sort((a, b) => a.line_number - b.line_number)
              .map((l) => ({
                key: `l-${l.id}`,
                component_material_id: l.component_material_id,
                quantity: numFromApi(l.quantity),
                unit_price: numFromApi(l.unit_price_snapshot),
                unit_of_measure_id: l.unit_of_measure_id,
                scrap_rate: numFromApi(l.scrap_rate),
                is_critical: Boolean(l.is_critical),
                note: l.note ?? '',
                expanded: false,
              })),
          );
        }
        // Net satış fiyatı: header'da kayıtlı sales_price ile satır toplamı arasındaki fark
        const headerSales = parseDecimalInput(mat.sales_price);
        const linesSum = activeBom
          ? activeBom.lines.reduce((acc, l) => {
              const q = parseDecimalInput(l.quantity);
              const p = parseDecimalInput(l.unit_price_snapshot ?? '0');
              return acc + q * p;
            }, 0)
          : 0;
        setPriceAdjustment(headerSales - linesSum);
      } catch {
        // sessiz başarısızlık — kullanıcı yeni paket gibi başlar
      } finally {
        if (!cancelled) setExistingLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [existingMaterialId]);

  async function refreshNumber() {
    if (!categoryForNumber) return;
    setNextBusy(true);
    try {
      const n = await getNextMaterialNumber(categoryForNumber);
      setMaterialNumber(n);
    } finally {
      setNextBusy(false);
    }
  }

  function addLine() {
    setLines((prev) => [
      ...prev,
      {
        key: `l-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        component_material_id: '',
        quantity: '1',
        unit_price: '0',
        unit_of_measure_id: baseUnitId || '',
        scrap_rate: '0',
        is_critical: false,
        note: '',
        expanded: false,
      },
    ]);
  }

  function removeLine(key: string) {
    setLines((prev) => prev.filter((x) => x.key !== key));
  }

  function toggleLineExpand(key: string) {
    setLines((prev) =>
      prev.map((row) => (row.key === key ? { ...row, expanded: !row.expanded } : row)),
    );
  }

  function updateLine(key: string, patch: Partial<Line>) {
    setLines((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        if (patch.component_material_id) {
          const m = catalog.find((x) => x.id === patch.component_material_id);
          if (m) {
            const uid = m.stock_unit_of_measure_id || m.base_unit_of_measure_id;
            next.unit_of_measure_id = uid;
            const base = Number(numFromApi(m.sales_price));
            const conv = convertToPackCurrency(base, m.currency, currency, ratesMap);
            next.unit_price = (conv != null ? conv : base).toFixed(4);
          }
        }
        return next;
      }),
    );
  }

  const recalcAllLinePricesForCurrency = useCallback(
    (nextCur: string) => {
      setLines((prev) =>
        prev.map((row) => {
          if (!row.component_material_id) return row;
          const m = catalog.find((x) => x.id === row.component_material_id);
          if (!m) return row;
          const base = Number(numFromApi(m.sales_price));
          const conv = convertToPackCurrency(base, m.currency, nextCur, ratesMap);
          return { ...row, unit_price: (conv != null ? conv : base).toFixed(4) };
        }),
      );
    },
    [catalog, ratesMap],
  );

  const fxSeededRef = useRef(false);
  useEffect(() => {
    if (fxSeededRef.current || ratesMap.size === 0 || lines.length === 0) return;
    fxSeededRef.current = true;
    recalcAllLinePricesForCurrency(currency);
  }, [ratesMap, lines.length, currency, recalcAllLinePricesForCurrency]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSuccess('');
    if (!materialNumber.trim() || !name.trim()) {
      setFormError('Malzeme numarası ve ad zorunludur.');
      return;
    }
    if (!baseUnitId) {
      setFormError('Temel ölçü birimi seçin.');
      return;
    }
    if (!allBranchesPkg && branchIdsPkg.length === 0) {
      setFormError('Şube kapsamı: en az bir şube seçin veya «Tüm şubeler»i işaretleyin.');
      return;
    }
    if (lines.length === 0) {
      setFormError('En az bir bileşen satırı ekleyin.');
      return;
    }
    for (const l of lines) {
      if (!l.component_material_id || !l.unit_of_measure_id) {
        setFormError('Her satırda bileşen malzeme ve birim seçili olmalı.');
        return;
      }
      if ((Number(l.quantity) || 0) <= 0) {
        setFormError('Bileşen miktarı pozitif olmalıdır.');
        return;
      }
    }

    setCreateConfirmOpen(true);
  }

  async function performCreate() {
    setCreateConfirmOpen(false);
    setSubmitting(true);
    try {
      const stockOn = bundleKind === 'STATIC';
      const otv = Number(otvRate) || 0;
      const vat = vatRate.trim() === '' ? 0 : Number(canonicalVatRateKey(vatRate)) || 0;
      const disc = Math.min(Math.max(Number(salesDiscountRate) || 0, 0), 100);
      const lead = leadTimeDays.trim() === '' ? null : Math.max(0, Math.floor(Number(leadTimeDays) || 0));

      const assemblyDur =
        bundleKind === 'STATIC' && assemblyDuration.trim() !== ''
          ? Math.max(0, Number(assemblyDuration) || 0)
          : null;

      const bomLinesPayload = lines.map((l, i) => {
        const scrap = Math.min(Math.max(Number(l.scrap_rate) || 0, 0), 100);
        const snap = parseDecimalInput(l.unit_price);
        return {
          line_number: i + 1,
          component_material_id: l.component_material_id,
          quantity: l.quantity,
          unit_of_measure_id: l.unit_of_measure_id,
          scrap_rate: String(scrap),
          is_critical: l.is_critical,
          note: l.note.trim() || null,
          unit_price_snapshot: snap > 0 ? snap.toFixed(4) : null,
        };
      });

      // === EDIT MODE: mevcut paket + aktif BOM güncellenir ===
      if (mode === 'edit' && existingMaterialId) {
        await patchMaterial(existingMaterialId, {
          name: name.trim(),
          description: description.trim() || null,
          purchase_unit_of_measure_id: baseUnitId,
          sales_unit_of_measure_id: baseUnitId,
          stock_unit_of_measure_id: baseUnitId,
          purchase_price: bundleKind === 'DYNAMIC' ? 0 : headerNetNum,
          sales_price: headerNetNum,
          currency: currency.trim().toUpperCase() || 'TRY',
          vat_rate: vat,
          special_consumption_tax_rate: otv,
          sales_discount_rate: disc,
          stock_management_enabled: stockOn,
          min_stock_level: stockOn ? Math.max(0, Number(minStock) || 0) : 0,
          max_stock_level: stockOn ? Math.max(0, Number(maxStock) || 0) : 0,
          critical_stock_level: stockOn ? Math.max(0, Number(criticalStock) || 0) : 0,
          lead_time_days: lead ?? undefined,
          assembly_duration: stockOn ? assemblyDur : null,
          assembly_duration_unit: stockOn && assemblyDur != null && assemblyDur > 0 ? assemblyUnit : null,
          internal_note: internalNote.trim() || null,
          all_branches: allBranchesPkg,
          branch_ids: allBranchesPkg ? [] : branchIdsPkg,
        });

        if (existingBomId) {
          await patchBom(existingBomId, {
            name: `${name.trim()} — Reçete`,
            base_unit_id: baseUnitId,
            lines: bomLinesPayload,
          });
        } else {
          const bom = await createBom({
            material_id: existingMaterialId,
            bom_code: `${materialNumber.trim()}-R1`.slice(0, 40),
            name: `${name.trim()} — Reçete`,
            description: null,
            version: 1,
            base_quantity: '1',
            base_unit_id: baseUnitId,
            lines: bomLinesPayload,
          });
          await activateBom(bom.id);
          setExistingBomId(bom.id);
        }

        setSuccess('Paket güncellendi.');
        setMode('view');
        return;
      }

      // === NEW MODE: yeni paket malzemesi + BOM ===
      const created = await createMaterial({
        material_number: materialNumber.trim(),
        name: name.trim(),
        description: description.trim() || null,
        material_type: 'finished_good',
        procurement_type: 'production',
        base_unit_of_measure_id: baseUnitId,
        purchase_unit_of_measure_id: baseUnitId,
        sales_unit_of_measure_id: baseUnitId,
        stock_unit_of_measure_id: baseUnitId,
        purchase_price: bundleKind === 'DYNAMIC' ? 0 : headerNetNum,
        sales_price: headerNetNum,
        currency: currency.trim().toUpperCase() || 'TRY',
        vat_rate: vat,
        special_consumption_tax_rate: otv,
        sales_discount_rate: disc,
        stock_management_enabled: stockOn,
        batch_tracking_enabled: false,
        serial_tracking_enabled: false,
        allow_negative_stock: false,
        min_stock_level: stockOn ? Math.max(0, Number(minStock) || 0) : 0,
        max_stock_level: stockOn ? Math.max(0, Number(maxStock) || 0) : 0,
        critical_stock_level: stockOn ? Math.max(0, Number(criticalStock) || 0) : 0,
        lead_time_days: lead ?? undefined,
        assembly_duration: stockOn ? assemblyDur : null,
        assembly_duration_unit: stockOn && assemblyDur != null && assemblyDur > 0 ? assemblyUnit : null,
        internal_note: internalNote.trim() || null,
        is_active: true,
        bundle_type: bundleKind,
        all_branches: allBranchesPkg,
        branch_ids: allBranchesPkg ? [] : branchIdsPkg,
      });

      const bom = await createBom({
        material_id: created.id,
        bom_code: `${created.material_number}-R1`.slice(0, 40),
        name: `${name.trim()} — Reçete`,
        description: null,
        version: 1,
        base_quantity: '1',
        base_unit_id: baseUnitId,
        lines: bomLinesPayload,
      });
      await activateBom(bom.id);

      setSuccess('Paket malzemesi ve BOM oluşturuldu (aktif).');
      router.replace(`/dashboard/materials/paket-ve-recete`);
    } catch (err) {
      const ax = err as AxiosError<APIResponse>;
      setFormError(ax.response?.data?.message ?? 'Kayıt tamamlanamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!canAccess) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Paket oluşturmak için malzeme ve BOM adımları eksik.
      </div>
    );
  }

  const summaryTree = lines.map((l) => {
    const m = catalog.find((x) => x.id === l.component_material_id);
    return { label: m?.name ?? '—', qty: l.quantity, uom: units.find((u) => u.id === l.unit_of_measure_id)?.code ?? '', crit: l.is_critical };
  });

  return (
    <MaterialsWorkspaceShell className="flex h-full min-h-0 flex-1 flex-col">
      <MaterialsWorkspaceBody className="flex h-full min-h-0 flex-1 flex-col overflow-hidden !p-0">
        <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain px-3 pb-36 pt-3 sm:px-6 sm:pb-40 sm:pt-4">
        <div className="w-full min-w-0 max-w-none">
          {/* Top bar */}
          <div className="sticky top-0 z-40 -mx-1 mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card/95 px-3 py-2.5 shadow-sm backdrop-blur sm:-mx-0">
            <Link
              href="/dashboard/materials/paket-ve-recete"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
              aria-label="Geri"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] text-text-muted">Malzemeler / Paketler ve Reçeteler</div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold text-text-heading sm:text-lg">
                  {mode === 'new'
                    ? 'Yeni paket / set malzeme'
                    : mode === 'edit'
                      ? 'Paket düzenle'
                      : 'Paket görüntüle'}
                </h1>
                <span
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                    bundleKind === 'STATIC'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-blue-200 bg-blue-50 text-blue-800',
                  )}
                >
                  {bundleKind === 'STATIC' ? 'Statik (SP-)' : 'Dinamik (DP-)'}
                </span>
              </div>
            </div>
            {isExisting && (
              <div className="flex items-center gap-1 rounded-lg border border-border bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setMode('view')}
                  className={cn(
                    'inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition',
                    mode === 'view'
                      ? 'bg-primary text-white shadow-sm'
                      : 'text-text-body hover:bg-slate-50',
                  )}
                  aria-label="Görüntüle"
                  title="Görüntüle"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Görüntüle</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('edit')}
                  className={cn(
                    'inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition',
                    mode === 'edit'
                      ? 'bg-primary text-white shadow-sm'
                      : 'text-text-body hover:bg-slate-50',
                  )}
                  aria-label="Düzenle"
                  title="Düzenle"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Düzenle</span>
                </button>
              </div>
            )}
            {!readOnly && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={!canSave || submitting || loadingRefs || existingLoading}
                onClick={() => formRef.current?.requestSubmit()}
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                <span className="ml-1 hidden sm:inline">{mode === 'edit' ? 'Kaydet' : 'Oluştur'}</span>
              </Button>
            )}
          </div>

          <div
            className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-sm text-amber-950 mb-6"
            role="status"
          >
            <strong className="font-semibold">Paket tipi:</strong> Kayıt öncesi doğru paket tipini seçin. Dinamik pakette
            stok tutulmaz; statikte montaj ve stok seviyeleri kullanılır.
          </div>

          {(formError || success) && (
            <div
              className={cn(
                'rounded-xl px-4 py-3 text-sm mb-6',
                formError ? 'bg-error/8 border border-error/20 text-error' : 'bg-primary/8 border border-primary/20 text-primary',
              )}
              role="alert"
            >
              {formError || success}
            </div>
          )}

          <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
            <div className="min-w-0 flex-1 space-y-6">
              <form ref={formRef} id="pkg-wizard-form" onSubmit={onSubmit} className="space-y-6">
                <fieldset disabled={readOnly} className="contents">
                {/* 1 Paket tipi */}
                <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-extrabold text-white">
                      1
                    </span>
                    <h2 className="text-lg font-semibold text-text-heading">Paket tipi</h2>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setBundleKind('STATIC')}
                      className={cn(
                        'rounded-xl border-2 p-4 text-left transition-colors',
                        bundleKind === 'STATIC'
                          ? 'border-emerald-500 bg-emerald-50/80'
                          : 'border-border hover:border-primary/30',
                      )}
                    >
                      <div className="mb-2 text-lg">📦</div>
                      <div className="font-bold text-emerald-900">Rafa üretim — Statik</div>
                      <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">SP- öneki</div>
                      <p className="mt-2 text-xs text-text-muted">
                        Paket stoğu tutulur; montaj ile bileşenler düşer, paket stoğa girer.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBundleKind('DYNAMIC')}
                      className={cn(
                        'rounded-xl border-2 p-4 text-left transition-colors',
                        bundleKind === 'DYNAMIC'
                          ? 'border-blue-500 bg-blue-50/80'
                          : 'border-border hover:border-primary/30',
                      )}
                    >
                      <div className="mb-2 text-lg">⚡</div>
                      <div className="font-bold text-blue-800">Dinamik paket</div>
                      <div className="text-[10px] font-bold uppercase tracking-wide text-blue-700">DP- öneki</div>
                      <p className="mt-2 text-xs text-text-muted">
                        Paket stoğu tutulmaz; satışta bileşenler otomatik düşer.
                      </p>
                    </button>
                  </div>
                </Card>

                {/* 2 Kart bilgileri */}
                <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-extrabold text-white">
                      2
                    </span>
                    <h2 className="text-lg font-semibold text-text-heading">Kart bilgileri</h2>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5 sm:col-span-2">
                      <span className="block text-sm font-semibold text-slate-800">Malzeme numarası</span>
                      <div className="flex flex-wrap gap-2">
                        {!manualNumber ? (
                          <Button type="button" variant="secondary" size="sm" onClick={() => setManualNumber(true)}>
                            Harici kod
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setManualNumber(false);
                              void refreshNumber();
                            }}
                            disabled={nextBusy}
                          >
                            Otomatik sıra
                          </Button>
                        )}
                        <Button type="button" variant="secondary" size="sm" onClick={() => void refreshNumber()} disabled={nextBusy}>
                          {nextBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Dices className="h-4 w-4" />}
                          <span className="ml-1">Sıradaki</span>
                        </Button>
                      </div>
                      <input
                        className="block w-full h-11 px-3 rounded-xl border border-border bg-white text-sm font-mono disabled:opacity-60"
                        value={materialNumber}
                        onChange={(e) => setMaterialNumber(e.target.value)}
                        required
                        maxLength={40}
                        disabled={!manualNumber}
                      />
                      <p className="text-xs text-text-muted">
                        {manualNumber ? 'Benzersiz kod girin.' : 'SP- / DP- otomatik üretilir.'}
                      </p>
                    </div>
                    <Input label="Paket adı *" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
                    <div className="space-y-1.5">
                      <label className="block text-sm font-semibold text-slate-800">Temel / stok birimi *</label>
                      <select
                        className={selectClass}
                        value={baseUnitId}
                        onChange={(e) => setBaseUnitId(e.target.value)}
                        disabled={loadingRefs}
                      >
                        {units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.code} — {u.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2 border-t border-border pt-4">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-text-muted">Fiyatlandırma</div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-sm font-semibold text-slate-800">Para birimi (paket)</label>
                      <select
                        className={selectClass}
                        value={
                          currencyOptions.includes(currency.trim().toUpperCase())
                            ? currency.trim().toUpperCase()
                            : 'TRY'
                        }
                        onChange={(e) => {
                          const next = e.target.value;
                          setCurrency(next);
                          recalcAllLinePricesForCurrency(next);
                        }}
                        disabled={loadingRefs}
                      >
                        {currencyOptions.map((c) => (
                          <option key={c} value={c}>
                            {c}
                            {c === 'TRY' ? ' — Türk Lirası' : ''}
                          </option>
                        ))}
                      </select>
                      {ratesData ? (
                        <p className="text-[11px] text-text-muted">
                          Kur tablosu (sistem / TCMB):{' '}
                          <span className="font-medium text-text-heading">{ratesData.resolved_date}</span>
                          {ratesData.used_fallback ? ' · yedek iş günü' : ''}. Çevrim bu tarih kurlarıyla yapılır.
                        </p>
                      ) : (
                        <p className="text-[11px] text-amber-800">
                          Kur tablosu yüklenemedi; liste sınırlı. Bileşen çevrimi kur olmadan malzeme kartı tutarıyla yapılır.
                        </p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-sm font-semibold text-slate-800">KDV %</label>
                      <select
                        className={selectClass}
                        value={canonicalVatRateKey(vatRate)}
                        onChange={(e) => setVatRate(e.target.value)}
                        disabled={loadingRefs}
                      >
                        <option value="">— Seçin —</option>
                        {vatSelectOptions.map((o) => (
                          <option key={`vat-${o.rate_percent}`} value={o.rate_percent}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-text-muted">
                        Malzeme oluşturma ekranı ile aynı kaynak (GET /vat-rates). Yalnızca listedeki oranlar geçerlidir.
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-sm font-semibold text-slate-800">ÖTV %</label>
                      <input
                        className={cn(selectClass, noStepper)}
                        type="number"
                        step="0.01"
                        min={0}
                        value={otvRate}
                        onChange={(e) => setOtvRate(e.target.value)}
                      />
                      <p className="text-[11px] text-text-muted">Malzeme kartındaki gibi serbest sayısal giriş.</p>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-sm font-semibold text-slate-800">İsk. % (kart)</label>
                      <input
                        className={cn(selectClass, noStepper)}
                        type="number"
                        min={0}
                        max={100}
                        value={salesDiscountRate}
                        onChange={(e) => setSalesDiscountRate(e.target.value)}
                      />
                    </div>
                    {bundleKind === 'STATIC' ? (
                      <div className="sm:col-span-2 space-y-1.5">
                        <label className="block text-sm font-semibold text-slate-800">Net alış & satış (paket)</label>
                        <input
                          className={cn(selectClass, noStepper)}
                          type="text"
                          inputMode="decimal"
                          value={Number.isFinite(headerNetNum) ? String(headerNetNum) : ''}
                          onChange={(e) => setPriceAdjustment(parseDecimalInput(e.target.value) - lineSum)}
                        />
                      </div>
                    ) : (
                      <div className="sm:col-span-2 space-y-1.5">
                        <label className="block text-sm font-semibold text-slate-800">Satış fiyatı (net)</label>
                        <input
                          className={cn(selectClass, noStepper)}
                          type="text"
                          inputMode="decimal"
                          value={Number.isFinite(headerNetNum) ? String(headerNetNum) : ''}
                          onChange={(e) => setPriceAdjustment(parseDecimalInput(e.target.value) - lineSum)}
                        />
                        <p className="text-xs text-text-muted">Dinamik pakette alış fiyatı kullanılmaz; kayıtta 0 gönderilir.</p>
                      </div>
                    )}
                    <div className="sm:col-span-2 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
                      <span className="text-text-muted">
                        Bileşen satır toplamı:{' '}
                        <strong className="tabular-nums text-text-heading">{fmtTr(lineSum)}</strong> {currency}
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setPriceAdjustment(0);
                        }}
                      >
                        Satır toplamına sıfırla
                      </Button>
                      {Math.abs(priceAdjustment) > 1e-9 && (
                        <span className="rounded-full border border-primary/30 bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary">
                          Satırlar + manuel fark
                        </span>
                      )}
                    </div>
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="block text-sm font-semibold text-slate-800">Paket açıklaması</label>
                      <textarea
                        className={cn(selectClass, 'min-h-[72px] py-2 resize-y')}
                        rows={2}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Teklif ve belgelerde görünecek kısa açıklama…"
                      />
                    </div>
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="block text-sm font-semibold text-slate-800">İç not</label>
                      <textarea
                        className={cn(selectClass, 'min-h-[72px] py-2 resize-y')}
                        rows={2}
                        value={internalNote}
                        onChange={(e) => setInternalNote(e.target.value)}
                        placeholder="Sadece iç kullanım…"
                      />
                    </div>
                  </div>
                </Card>

                {/* 3 Şube */}
                <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-extrabold text-white">
                      3
                    </span>
                    <h2 className="text-lg font-semibold text-text-heading">Şube kapsamı</h2>
                  </div>
                  <BranchScopeFields
                    branches={branchCatalog}
                    loading={branchesLoading}
                    allBranches={allBranchesPkg}
                    selectedBranchIds={branchIdsPkg}
                    onAllBranchesChange={(v) => {
                      setAllBranchesPkg(v);
                      if (v) setBranchIdsPkg([]);
                    }}
                    onToggleBranch={(id) => {
                      setAllBranchesPkg(false);
                      setBranchIdsPkg((prev) => {
                        const s = new Set(prev);
                        if (s.has(id)) s.delete(id);
                        else s.add(id);
                        return [...s];
                      });
                    }}
                    disabled={loadingRefs}
                  />
                </Card>

                {/* 4 Stok & montaj — statik */}
                {bundleKind === 'STATIC' && (
                  <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-extrabold text-white">
                        4
                      </span>
                      <h2 className="text-lg font-semibold text-text-heading">Stok seviyeleri ve montaj</h2>
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        Yalnızca statik
                      </span>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Input label="Min. stok" type="number" min={0} value={minStock} onChange={(e) => setMinStock(e.target.value)} />
                      <Input label="Kritik stok" type="number" min={0} value={criticalStock} onChange={(e) => setCriticalStock(e.target.value)} />
                      <Input label="Max. stok" type="number" min={0} value={maxStock} onChange={(e) => setMaxStock(e.target.value)} />
                    </div>
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-text-muted">Montaj</div>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <Input
                        label="Montaj süresi"
                        type="number"
                        step="0.5"
                        min={0}
                        value={assemblyDuration}
                        onChange={(e) => setAssemblyDuration(e.target.value)}
                      />
                      <div className="space-y-1.5">
                        <label className="block text-sm font-semibold text-slate-800">Süre birimi</label>
                        <select
                          className={selectClass}
                          value={assemblyUnit}
                          onChange={(e) => setAssemblyUnit(e.target.value as AssemblyUnit)}
                        >
                          <option value="HOUR">Saat</option>
                          <option value="MINUTE">Dakika</option>
                          <option value="DAY">Gün</option>
                        </select>
                      </div>
                      <Input
                        label="Temin süresi (gün)"
                        type="number"
                        min={0}
                        value={leadTimeDays}
                        onChange={(e) => setLeadTimeDays(e.target.value)}
                      />
                    </div>
                  </Card>
                )}

                {/* 5 BOM */}
                <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-extrabold text-white">
                        {bundleKind === 'STATIC' ? 5 : 4}
                      </span>
                      <h2 className="text-lg font-semibold text-text-heading">Bileşenler (BOM)</h2>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-text-muted">
                      <span>{lines.length} satır</span>
                      <Button type="button" variant="secondary" size="sm" className="gap-1" onClick={addLine}>
                        <Plus className="h-4 w-4" />
                        Satır
                      </Button>
                    </div>
                  </div>
                  <p className="text-xs text-text-muted">
                    Paket olmayan malzemeler. Birim fiyat, bileşenin satış fiyatından paket para birimine (kur ile) aktarılır;
                    BOM’da snapshot saklanır. Fire, kritik ve not için satırı genişletin.
                  </p>
                  {lines.length === 0 ? (
                    <p className="text-sm text-text-muted">Henüz satır yok.</p>
                  ) : (
                    <div className="space-y-4">
                      {lines.map((line, idx) => {
                        const lineTotal = (Number(line.quantity) || 0) * (Number(line.unit_price) || 0);
                        const unitPack = Number(line.unit_price) || 0;
                        const unitTry = unitNetToTry(unitPack, currency, ratesMap);
                        return (
                          <div key={line.key} className="rounded-xl border border-border overflow-hidden">
                            <div className="p-4 space-y-3 bg-card">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-text-muted">#{idx + 1}</span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-text-muted hover:bg-slate-100 hover:text-primary"
                                    onClick={() => toggleLineExpand(line.key)}
                                  >
                                    {line.expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                    Detay
                                  </button>
                                  <button
                                    type="button"
                                    className="text-error text-sm font-medium inline-flex items-center gap-1"
                                    onClick={() => removeLine(line.key)}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                    Sil
                                  </button>
                                </div>
                              </div>
                              <div className="grid gap-3 sm:grid-cols-12">
                                <div className="sm:col-span-4 space-y-1.5">
                                  <label className="text-xs font-semibold text-slate-700">Bileşen</label>
                                  <select
                                    className={selectClass}
                                    value={line.component_material_id}
                                    onChange={(e) => updateLine(line.key, { component_material_id: e.target.value })}
                                    disabled={loadingRefs}
                                  >
                                    <option value="">— Seçin —</option>
                                    {componentOptions.map((m) => (
                                      <option key={m.id} value={m.id}>
                                        {m.material_number} — {m.name}
                                      </option>
                                    ))}
                                  </select>
                                  {line.is_critical && (
                                    <span className="inline-flex rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                                      Kritik
                                    </span>
                                  )}
                                </div>
                                <div className="sm:col-span-2 space-y-1.5">
                                  <label className="text-xs font-semibold text-slate-700">Miktar</label>
                                  <input
                                    className={cn(selectClass, noStepper)}
                                    type="number"
                                    step="0.0001"
                                    min="0"
                                    value={line.quantity}
                                    onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                                  />
                                </div>
                                <div className="sm:col-span-2 space-y-1.5">
                                  <label className="text-xs font-semibold text-slate-700">Birim fiyat (net, {currency})</label>
                                  <input
                                    className={cn(selectClass, noStepper, 'font-mono tabular-nums')}
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="0,00"
                                    value={line.unit_price}
                                    onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                                  />
                                </div>
                                <div className="sm:col-span-2 space-y-1.5">
                                  <label className="text-xs font-semibold text-slate-700">Birim fiyat (TRY)</label>
                                  <div
                                    className={cn(
                                      selectClass,
                                      'flex h-11 items-center font-mono tabular-nums text-text-heading bg-slate-50',
                                    )}
                                  >
                                    {unitTry != null ? fmtTr(unitTry, 4) : '—'}
                                  </div>
                                </div>
                                <div className="sm:col-span-2 space-y-1.5">
                                  <label className="text-xs font-semibold text-slate-700">Birim</label>
                                  <select
                                    className={selectClass}
                                    value={line.unit_of_measure_id}
                                    onChange={(e) => updateLine(line.key, { unit_of_measure_id: e.target.value })}
                                    disabled={loadingRefs}
                                  >
                                    <option value="">—</option>
                                    {units.map((u) => (
                                      <option key={u.id} value={u.id}>
                                        {u.code}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="sm:col-span-12 flex justify-end text-sm">
                                  <span className="text-text-muted">Satır: </span>
                                  <strong className="ml-1 tabular-nums">{fmtTr(lineTotal)}</strong>
                                  <span className="ml-1 text-text-muted">{currency}</span>
                                </div>
                              </div>
                            </div>
                            {line.expanded && (
                              <div className="border-t border-border bg-slate-50/80 px-4 py-3 flex flex-wrap gap-4">
                                <div className="space-y-1">
                                  <label className="text-[10px] font-bold uppercase text-text-muted">Iskarta %</label>
                                  <input
                                    className={cn(selectClass, 'h-9')}
                                    type="number"
                                    step="0.01"
                                    min={0}
                                    max={100}
                                    value={line.scrap_rate}
                                    onChange={(e) => updateLine(line.key, { scrap_rate: e.target.value })}
                                  />
                                </div>
                                <label className="flex items-center gap-2 self-end pb-1">
                                  <input
                                    type="checkbox"
                                    checked={line.is_critical}
                                    onChange={(e) => updateLine(line.key, { is_critical: e.target.checked })}
                                    className="h-4 w-4 rounded border-border"
                                  />
                                  <span className="text-xs font-semibold text-red-700">Kritik bileşen</span>
                                </label>
                                <div className="min-w-[200px] flex-1 space-y-1">
                                  <label className="text-[10px] font-bold uppercase text-text-muted">Not</label>
                                  <textarea
                                    className={cn(selectClass, 'min-h-[52px] py-2 resize-y')}
                                    value={line.note}
                                    onChange={(e) => updateLine(line.key, { note: e.target.value })}
                                    placeholder="Bileşen notu…"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                {!readOnly && (
                  <div className="flex justify-end gap-2 pb-4 xl:hidden">
                    <Button type="submit" disabled={submitting || loadingRefs || existingLoading}>
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : mode === 'edit' ? (
                        'Değişiklikleri kaydet'
                      ) : (
                        'Paketi ve BOM’u oluştur'
                      )}
                    </Button>
                  </div>
                )}
                </fieldset>
              </form>
            </div>

            {/* Sağ özet — xl */}
            <aside className="w-full shrink-0 space-y-4 xl:w-[340px] xl:sticky xl:top-20">
              <Card className="rounded-2xl border-slate-200/90 overflow-hidden p-0">
                <div className="bg-gradient-to-br from-primary-soft to-slate-100 px-4 py-3 border-b border-border">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-primary">Önizleme</div>
                  <div className="mt-1 text-base font-bold text-text-heading line-clamp-2">{name.trim() || '—'}</div>
                  <div className="font-mono text-xs text-primary">{materialNumber || '—'}</div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <span
                      className={cn(
                        'rounded-full border px-2 py-0.5 text-[10px] font-bold',
                        bundleKind === 'STATIC' ? 'border-emerald-200 bg-white text-emerald-800' : 'border-blue-200 bg-white text-blue-800',
                      )}
                    >
                      {bundleKind === 'STATIC' ? 'Statik' : 'Dinamik'}
                    </span>
                    <span className="rounded-full border border-border bg-white px-2 py-0.5 text-[10px] font-bold text-text-muted">
                      {baseUnitCode}
                    </span>
                  </div>
                </div>
                <div className="space-y-3 p-4 text-sm">
                  <div>
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-text-muted">Bileşenler</div>
                    {summaryTree.length === 0 ? (
                      <p className="mt-1 text-xs italic text-text-muted">Henüz yok</p>
                    ) : (
                      <ul className="mt-2 space-y-1.5">
                        {summaryTree.map((t, i) => (
                          <li
                            key={i}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-slate-50/80 px-2 py-1.5 text-xs"
                          >
                            <span className="min-w-0 truncate font-medium">{t.label}</span>
                            <span className="shrink-0 font-mono font-bold text-primary">
                              {t.qty} {t.uom}
                              {t.crit ? ' ●' : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="space-y-1 border-t border-border pt-3 text-xs">
                    <div className="flex justify-between">
                      <span className="text-text-muted">Bileşen toplamı</span>
                      <span className="font-mono font-semibold">
                        {fmtTr(lineSum)} {currency}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-text-muted">Satış (net)</span>
                      <span className="font-mono font-semibold">
                        {fmtTr(salesNetNum)} {currency}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-text-muted">KDV / ÖTV</span>
                      <span className="font-mono">
                        %{vatNum} / %{otvNum}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-text-muted">İsk. %</span>
                      <span className="font-mono">%{fmtTr(discNum, 2)}</span>
                    </div>
                  </div>
                  <div className="rounded-xl bg-gradient-to-br from-[#4b3fb0] to-[#6155c0] px-4 py-3 text-white">
                    <div className="text-[11px] font-bold text-white/80">Satış (KDV+ÖTV dahil)</div>
                    <div className="text-right font-mono text-lg font-extrabold">{fmtTr(grossWithTax)}</div>
                    <div className="text-right text-[11px] text-white/60">{currency}</div>
                  </div>
                </div>
              </Card>

              <Card className="rounded-2xl border-slate-200/90 p-4 space-y-2">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-text-muted">Hazırlık</div>
                <ul className="space-y-2 text-xs">
                  <li className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">✓</span>
                    <span className="text-emerald-800">Paket tipi seçildi</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <span
                      className={cn(
                        'flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold',
                        name.trim() ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700',
                      )}
                    >
                      {name.trim() ? '✓' : '✗'}
                    </span>
                    <span className={name.trim() ? 'text-emerald-800' : ''}>{name.trim() ? 'Paket adı girildi' : 'Paket adı eksik'}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">✓</span>
                    <span className="text-emerald-800">Şube kapsamı</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <span
                      className={cn(
                        'flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold',
                        linesValid ? 'bg-emerald-100 text-emerald-700' : lines.length ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-700',
                      )}
                    >
                      {linesValid ? '✓' : lines.length ? '!' : '✗'}
                    </span>
                    <span className={linesValid ? 'text-emerald-800' : ''}>
                      {linesValid ? `${lines.length} bileşen` : lines.length ? 'Satırları tamamlayın' : 'Bileşen yok'}
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <span
                      className={cn(
                        'flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold',
                        salesNetNum > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800',
                      )}
                    >
                      {salesNetNum > 0 ? '✓' : '!'}
                    </span>
                    <span className={salesNetNum > 0 ? 'text-emerald-800' : 'text-amber-900'}>
                      {salesNetNum > 0 ? 'Satış fiyatı > 0' : 'Fiyat 0 — kontrol'}
                    </span>
                  </li>
                </ul>
              </Card>

              <Card className="rounded-2xl border-slate-200/90 p-4 text-xs space-y-2">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-text-muted">BOM özeti</div>
                <div className="flex justify-between">
                  <span className="text-text-muted">Reçete kodu</span>
                  <span className="font-mono text-[10px]">{(materialNumber || '—').slice(0, 24)}-R1</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted">Versiyon</span>
                  <span className="font-mono">1</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted">Baz</span>
                  <span>
                    1 {baseUnitCode}
                  </span>
                </div>
              </Card>
            </aside>
          </div>
          </div>
        </div>

          {/* Alt footer */}
          <div className="shrink-0 border-t border-border bg-card/95 px-4 py-3 shadow-[0_-4px_20px_rgba(0,0,0,0.07)] backdrop-blur">
            <div className="mx-auto flex w-full max-w-none flex-wrap items-center gap-4 sm:px-2">
              <div className="flex flex-1 flex-wrap items-center gap-3 text-xs sm:gap-6">
                <div>
                  <div className="text-[9px] font-bold uppercase tracking-wider text-text-muted">Bileşen</div>
                  <div className="font-mono text-sm font-bold">{lines.length}</div>
                </div>
                <div className="hidden h-7 w-px bg-border sm:block" />
                <div>
                  <div className="text-[9px] font-bold uppercase tracking-wider text-text-muted">Bileşen toplamı</div>
                  <div className="font-mono text-sm font-bold text-primary">
                    {fmtTr(lineSum)} {currency}
                  </div>
                </div>
                <div className="hidden h-7 w-px bg-border sm:block" />
                <div>
                  <div className="text-[9px] font-bold uppercase tracking-wider text-text-muted">Satış net</div>
                  <div className="font-mono text-sm font-bold">{fmtTr(salesNetNum)} {currency}</div>
                </div>
                <div className="hidden h-7 w-px bg-border sm:block" />
                <div>
                  <div className="text-[9px] font-bold uppercase tracking-wider text-text-muted">Satış brüt</div>
                  <div className="font-mono text-sm font-bold text-primary">{fmtTr(grossWithTax)} {currency}</div>
                </div>
              </div>
              <div className="flex gap-2">
                <Link
                  href="/dashboard/materials/paket-ve-recete"
                  className={cn(
                    'inline-flex h-8 items-center justify-center rounded-md border border-primary/15 bg-white/80 px-3 text-sm font-medium text-primary shadow-[0_10px_24px_rgba(8,31,72,0.08)] transition-all hover:border-primary/30 hover:bg-primary-soft/80',
                  )}
                >
                  {readOnly ? 'Geri' : 'İptal'}
                </Link>
                {!readOnly && (
                  <Button
                    type="submit"
                    form="pkg-wizard-form"
                    variant="primary"
                    size="sm"
                    disabled={!canSave || submitting || loadingRefs || existingLoading}
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    <span className="ml-1">{mode === 'edit' ? 'Kaydet' : 'Oluştur'}</span>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </MaterialsWorkspaceBody>

      <ConfirmDialog
        open={createConfirmOpen}
        title={mode === 'edit' ? 'Paket güncelleme onayı' : 'Paket oluşturma onayı'}
        description={
          mode === 'edit'
            ? 'Paket malzeme kartı ve aktif BOM güncellenecek. Onaylıyor musunuz?'
            : 'Malzeme kartı ve aktif BOM kaydı oluşturulacak. Onaylıyor musunuz?'
        }
        confirmLabel={mode === 'edit' ? 'Evet, kaydet' : 'Evet, oluştur'}
        onClose={() => !submitting && setCreateConfirmOpen(false)}
        onConfirm={() => void performCreate()}
        loading={submitting}
      />
    </MaterialsWorkspaceShell>
  );
}
