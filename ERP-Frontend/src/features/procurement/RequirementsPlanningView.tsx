'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Info,
  Loader2,
  Package,
  RefreshCw,
  Search,
  ShoppingCart,
  TrendingDown,
} from 'lucide-react';
import {
  getRequirementsPlanning,
  getProcurementWorkspaceSummary,
  type ProcurementWorkspaceSummary,
  type RequirementsPlanningResponse,
  type RequirementsPlanningRow,
} from '@/features/procurement/services/procurementApi';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import {
  PROCUREMENT_SIPARIS_YENI_HREF,
  procurementSiparisYeniHrefWithFreshQuery,
  PROCUREMENT_TALEP_YENI_HREF,
} from '@/features/procurement/procurementUi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { WarehouseResponse } from '@/types';
import { cn } from '@/utils/cn';

const PAGE_SIZE = 50;

function fmtNum(s: string, frac = 2): string {
  const n = Number(s);
  if (!Number.isFinite(n)) return s;
  return n.toLocaleString('tr-TR', { minimumFractionDigits: frac, maximumFractionDigits: frac });
}

function severityPill(sev: string) {
  if (sev === 'critical')
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800 ring-1 ring-rose-200/80">
        <AlertTriangle className="h-3 w-3" aria-hidden />
        Kritik
      </span>
    );
  if (sev === 'warning')
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200/90">
        <TrendingDown className="h-3 w-3" aria-hidden />
        Minimum altı
      </span>
    );
  return (
    <span className="inline-flex rounded-full bg-[var(--pr-paper)] px-2 py-0.5 text-[11px] font-medium text-[var(--pr-ink-3)] ring-1 ring-[var(--pr-line)]">
      Normal
    </span>
  );
}

export function RequirementsPlanningView() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<RequirementsPlanningResponse | null>(null);
  const [workspace, setWorkspace] = useState<ProcurementWorkspaceSummary | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [onlyShortage, setOnlyShortage] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [page, setPage] = useState(0);

  const warehouseFilterOptions = useMemo(
    () =>
      warehouses.map((w) => ({
        value: w.id,
        title: `${w.code} — ${w.name}`,
        subtitle: w.is_default ? 'Varsayılan depo' : undefined,
      })),
    [warehouses],
  );

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), 400);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    void listWarehouses(true)
      .then(setWarehouses)
      .catch(() => setWarehouses([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [plan, ws] = await Promise.all([
        getRequirementsPlanning({
          warehouse_id: warehouseId || undefined,
          only_shortage: onlyShortage,
          q: debouncedQ || undefined,
          skip: page * PAGE_SIZE,
          limit: PAGE_SIZE,
        }),
        getProcurementWorkspaceSummary().catch(() => null),
      ]);
      setData(plan);
      if (ws) setWorkspace(ws);
    } catch {
      setError('İhtiyaç planlaması verileri yüklenemedi. Oturum ve ağ bağlantınızı kontrol edin.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [warehouseId, onlyShortage, debouncedQ, page]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(0);
  }, [warehouseId, onlyShortage, debouncedQ]);

  const totalPages = useMemo(() => {
    if (!data) return 1;
    return Math.max(1, Math.ceil(data.total_count / PAGE_SIZE));
  }, [data]);

  const kpi = data?.kpi;

  return (
    <div className="pr-page max-w-full pb-8">
      <div className="pr-page-hd">
        <div className="min-w-0 flex-1">
          <div className="pr-page-eyebrow">Satın alma</div>
          <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
            İhtiyaç planlaması
          </h1>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
            Malzeme kartındaki minimum, maksimum ve kritik stok seviyeleri ile{' '}
            <strong className="font-medium text-[var(--pr-ink-2)]">güncel stok</strong>,{' '}
            <strong className="font-medium text-[var(--pr-ink-2)]">açık satın alma siparişleri</strong> ve{' '}
            <strong className="font-medium text-[var(--pr-ink-2)]">onaylı talep hattı</strong> bir araya getirilir;
            önerilen satın alma miktarı bu görünümde hesaplanır.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="pr-btn pr-btn-outline pr-btn-sm gap-1.5"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Yenile
          </button>
          <Link href={PROCUREMENT_TALEP_YENI_HREF} className="pr-btn pr-btn-outline pr-btn-sm gap-1">
            <ClipboardList className="h-3.5 w-3.5" />
            Yeni satın alma talebi
          </Link>
          <Link
            href={PROCUREMENT_SIPARIS_YENI_HREF}
            prefetch={false}
            className="pr-btn pr-btn-primary pr-btn-sm gap-1 shadow-md shadow-[var(--pr-blue)]/20"
            onClick={(e) => {
              e.preventDefault();
              router.push(procurementSiparisYeniHrefWithFreshQuery());
            }}
          >
            <ShoppingCart className="h-3.5 w-3.5" />
            Yeni satın alma siparişi
          </Link>
        </div>
      </div>

      {workspace ? (
        <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] px-3 py-2.5 shadow-[var(--pr-shadow-sm)]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--pr-ink-3)]">Açık sipariş</p>
            <p className="pr-mono mt-0.5 text-lg font-bold text-[var(--pr-ink)]">{workspace.purchase_orders_open_pipeline}</p>
            <p className="text-[11px] text-[var(--pr-ink-3)]">Teslimatı süren belge</p>
          </div>
          <div className="rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] px-3 py-2.5 shadow-[var(--pr-shadow-sm)]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--pr-ink-3)]">Siparişe hazır talep</p>
            <p className="pr-mono mt-0.5 text-lg font-bold text-[var(--pr-ink)]">
              {workspace.purchase_requisitions_approved}
            </p>
            <p className="text-[11px] text-[var(--pr-ink-3)]">Siparişe dönüşebilir</p>
          </div>
          <div className="rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] px-3 py-2.5 shadow-[var(--pr-shadow-sm)]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--pr-ink-3)]">Mal kabul (işlenmiş)</p>
            <p className="pr-mono mt-0.5 text-lg font-bold text-[var(--pr-ink)]">
              {workspace.purchase_receipts_posted}
            </p>
            <p className="text-[11px] text-[var(--pr-ink-3)]">Stok girişi tamamlanan</p>
          </div>
          <div className="rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] px-3 py-2.5 shadow-[var(--pr-shadow-sm)]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--pr-ink-3)]">Talep (taslak)</p>
            <p className="pr-mono mt-0.5 text-lg font-bold text-[var(--pr-ink)]">
              {workspace.purchase_requisitions_draft}
            </p>
            <p className="text-[11px] text-[var(--pr-ink-3)]">Hazırlanıyor</p>
          </div>
        </div>
      ) : null}

      {kpi ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] p-3 shadow-[var(--pr-shadow-sm)]">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--pr-ink-3)]">
              <Package className="h-3.5 w-3.5 text-[var(--pr-blue)]" aria-hidden />
              İzlenen malzeme
            </p>
            <p className="pr-mono mt-1 text-xl font-bold text-[var(--pr-blue)]">{kpi.materials_tracked}</p>
            <p className="text-[11px] text-[var(--pr-ink-3)]">Satın alınabilir + stok yönetimli</p>
          </div>
          <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-3 shadow-[var(--pr-shadow-sm)]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-800/90">Kritik stok</p>
            <p className="pr-mono mt-1 text-xl font-bold text-rose-700">{kpi.below_critical}</p>
            <p className="text-[11px] text-rose-800/80">Kritik seviyenin altında</p>
          </div>
          <div className="rounded-xl border border-amber-200/90 bg-amber-50/60 p-3 shadow-[var(--pr-shadow-sm)]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-900/90">Minimum altı</p>
            <p className="pr-mono mt-1 text-xl font-bold text-amber-800">{kpi.below_minimum}</p>
            <p className="text-[11px] text-amber-900/75">Minimumun altında; kritik eşik üzerinde</p>
          </div>
          <div className="rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] p-3 shadow-[var(--pr-shadow-sm)]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--pr-ink-3)]">Öneri satırı</p>
            <p className="pr-mono mt-1 text-xl font-bold text-[var(--pr-ink)]">{kpi.with_purchase_suggestion}</p>
            <p className="text-[11px] text-[var(--pr-ink-3)]">Pozitif öneri içeren satırlar</p>
          </div>
          <div className="rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] p-3 shadow-[var(--pr-shadow-sm)]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--pr-ink-3)]">Öneri tutarı (TRY)</p>
            <p className="pr-mono mt-1 text-xl font-bold text-[var(--pr-ink)]">
              ₺{fmtNum(kpi.estimated_value_try, 2)}
            </p>
            <p className="text-[11px] text-[var(--pr-ink-3)]">Tahmini tutar için kart birim fiyatı kullanılır</p>
          </div>
        </div>
      ) : null}

      <div className="mb-4 overflow-hidden rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] shadow-[var(--pr-shadow-sm)]">
        <div className="flex flex-wrap items-center gap-3 border-b border-[var(--pr-line)] bg-[var(--pr-paper)]/50 p-3">
          <div className="flex min-w-[200px] flex-1 items-center gap-2">
            <Building2 className="h-4 w-4 shrink-0 text-[var(--pr-ink-3)]" aria-hidden />
            <ProcurementSearchableSelect
              value={warehouseId}
              onChange={setWarehouseId}
              options={warehouseFilterOptions}
              placeholder="Depo süzümü"
              searchPlaceholder="Depo kodu veya adı…"
              allowEmpty
              emptyLabel="Tüm depolar"
              emptyDescription="Projeksiyon tüm depolarda hesaplanır."
              debounceMs={100}
              searchHelp="Kod veya ad; listeden seçin veya tüm depolar için temizleyin."
              presentation="modal"
              modalTitle="Depo süzümü"
              modalSubtitle="İhtiyaç planlamasını belirli bir depo için süzün veya tüm depoları seçin."
              aria-label="Depo süzümü"
              className="pr-filter-sel max-w-xs min-w-[12rem] flex-1"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--pr-ink-2)]">
            <input
              type="checkbox"
              className="rounded border-[var(--pr-line)]"
              checked={onlyShortage}
              onChange={(e) => setOnlyShortage(e.target.checked)}
            />
            Yalnızca ihtiyaç / risk satırları
          </label>
          <div className="pr-search-box min-w-[200px] flex-1">
            <Search className="h-4 w-4" strokeWidth={2} aria-hidden />
            <input
              type="search"
              placeholder="Malzeme kodu veya ad…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Malzeme ara"
            />
          </div>
        </div>
        <div className="flex items-start gap-2 px-3 py-2">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--pr-ink-4)]" aria-hidden />
          <p className="text-[11px] leading-snug text-[var(--pr-ink-3)]">
            <strong className="text-[var(--pr-ink-2)]">Projeksiyon</strong>, serbest stok ile açık siparişteki kalan ve
            onaylı talepte henüz siparişe dönüşmemiş miktarların toplamıdır. Önerilen satın alma miktarı; maksimum stok,
            minimum hedef ve yeniden sipariş miktarı dikkate alınarak hesaplanır. Tahmini tutarda malzeme kartındaki birim
            fiyat bilgisi referans kabul edilir.
          </p>
        </div>
      </div>

      <ProcurementErrorDialog
        open={Boolean(error)}
        message={error ?? ''}
        onClose={() => setError(null)}
      />

      <div className="pr-card">
        <div className="pr-card-hd">
          <div className="pr-card-title">Planlama tablosu</div>
          <span className="pr-card-hint">
            {data ? `${data.total_count} satır` : '—'} · sayfa {page + 1}/{totalPages}
          </span>
        </div>
        <div className="pr-card-body p-0">
          {loading && !data ? (
            <p className="flex items-center gap-2 p-6 text-sm text-[var(--pr-ink-3)]">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
              Hesaplanıyor…
            </p>
          ) : !data?.items.length ? (
            <p className="p-6 text-sm text-[var(--pr-ink-3)]">
              Kriterlere uyan satır yok. Depo süzümünü kaldırmayı, aramayı temizlemeyi veya tüm malzemeleri görmek için
              &quot;Yalnızca ihtiyaç / risk satırları&quot; seçimini kapatmayı deneyin.
            </p>
          ) : (
            <div className="pr-tbl-wrap border-0 shadow-none">
              <div className="pr-tbl-scroll max-h-[min(70vh,720px)]">
                <table className="pr-tbl">
                  <thead>
                    <tr>
                      <th>Durum</th>
                      <th>Malzeme</th>
                      <th className="text-right">Serbest</th>
                      <th className="text-right">Yolda (SAS)</th>
                      <th className="text-right">Talep hattı</th>
                      <th className="text-right">Projeksiyon</th>
                      <th className="text-right">Min / Krit.</th>
                      <th className="text-right">Öneri</th>
                      <th className="text-right">Tahmini TRY</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((row) => (
                      <PlanningRow key={row.material_id} row={row} />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {data && data.total_count > PAGE_SIZE ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] text-[var(--pr-ink-3)]">
            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, data.total_count)} / {data.total_count}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="pr-pg-btn"
              disabled={page <= 0 || loading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              aria-label="Önceki sayfa"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="pr-pg-btn"
              disabled={page >= totalPages - 1 || loading}
              onClick={() => setPage((p) => p + 1)}
              aria-label="Sonraki sayfa"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PlanningRow({ row }: { row: RequirementsPlanningRow }) {
  return (
    <tr>
      <td>{severityPill(row.severity)}</td>
      <td className="max-w-[14rem]">
        <div className="font-medium text-[var(--pr-ink)]">{row.material_number}</div>
        <div className="truncate text-[11px] text-[var(--pr-ink-3)]" title={row.material_name}>
          {row.material_name}
        </div>
        <div className="text-[10px] text-[var(--pr-ink-4)]">{row.unit_code}</div>
      </td>
      <td className="pr-mono text-right tabular-nums text-[12px]">{fmtNum(row.available_quantity)}</td>
      <td className="pr-mono text-right tabular-nums text-[12px]">{fmtNum(row.on_order_quantity)}</td>
      <td className="pr-mono text-right tabular-nums text-[12px]">{fmtNum(row.pipeline_requisition_quantity)}</td>
      <td className="pr-mono text-right tabular-nums text-[12px] font-semibold text-[var(--pr-ink)]">
        {fmtNum(row.projected_quantity)}
      </td>
      <td className="pr-mono text-right text-[11px] text-[var(--pr-ink-2)]">
        {fmtNum(row.min_stock_level)} / {fmtNum(row.critical_stock_level)}
      </td>
      <td className="pr-mono text-right tabular-nums text-[12px] font-semibold text-[var(--pr-blue)]">
        {fmtNum(row.suggested_purchase_quantity)}
      </td>
      <td className="pr-mono text-right tabular-nums text-[12px]">₺{fmtNum(row.estimated_line_value_try)}</td>
      <td className="text-center">
        <Link
          href={`/dashboard/materials/duzenle/${row.material_id}`}
          className="inline-flex text-[var(--pr-blue)] hover:underline"
          title="Malzeme kartı"
          aria-label="Malzeme kartına git"
        >
          <ArrowRight className="h-4 w-4" />
        </Link>
      </td>
    </tr>
  );
}
