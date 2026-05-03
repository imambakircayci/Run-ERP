'use client';

import Link from 'next/link';
import {
  BookOpen,
  ClipboardList,
  FilePenLine,
  Lightbulb,
  LineChart,
  PackageCheck,
  ShoppingBag,
} from 'lucide-react';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import type { SectionShortcutCandidate } from '@/features/ui-layout/shortcutCandidates';
import {
  KpiCard,
  ProcurementModuleHero,
  PROCUREMENT_IHTIYAC_PLANLAMA_HREF,
  procurement,
} from '@/features/procurement/procurementUi';
import type { ProcurementWorkspaceSummary } from '@/features/procurement/services/procurementApi';
import { cn } from '@/utils/cn';

type TipKey = 'sat' | 'sas' | 'mak' | 'doc';

type TipItem = {
  key: TipKey;
  title: string;
  body: string;
  Icon: typeof FilePenLine;
};

const TIP_LIBRARY: TipItem[] = [
  {
    key: 'sat',
    title: 'Satın alma talebi',
    body:
      'İhtiyaçlarınızı kayıt altına alır, yönetim onayından geçirir ve onaylandıktan sonra sipariş aşamasına hazır hale getirirsiniz. Tüm adımlar tek ekrandan izlenir.',
    Icon: FilePenLine,
  },
  {
    key: 'sas',
    title: 'Satın alma siparişi',
    body:
      'Tedarikçiye verilen siparişleri burada görürsünüz. Açık veya kısmen teslim edilmiş siparişler, teslimat ve fatura takibinin temelini oluşturur.',
    Icon: ShoppingBag,
  },
  {
    key: 'mak',
    title: 'Mal kabul',
    body:
      'Tedarikçiden gelen ürünlerin stoğa alındığı adımdır. İşlem tamamlandığında stok miktarları ve maliyet bilgileri güncellenir.',
    Icon: PackageCheck,
  },
  {
    key: 'doc',
    title: 'Satın alma faturası',
    body:
      'Alış faturalarınızı mal kabul kayıtlarıyla eşleştirerek muhasebe kayıtlarını düzenli ve denetlenebilir tutarsınız.',
    Icon: BookOpen,
  },
];

type ProcurementHubViewProps = {
  summary: ProcurementWorkspaceSummary | null;
  sumLoading: boolean;
  candidates: SectionShortcutCandidate[];
};

function fmtNum(loading: boolean, n: number | null | undefined): string {
  if (loading) return '…';
  if (n == null || !Number.isFinite(n)) return '—';
  return n.toLocaleString('tr-TR');
}

function TipStatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-slate-100/90 py-1.5 last:border-0">
      <span className="text-[11px] font-medium text-slate-500">{label}</span>
      <span className="font-mono text-xs font-semibold tabular-nums text-slate-800">{value}</span>
    </div>
  );
}

export default function ProcurementHubView({ summary, sumLoading, candidates }: ProcurementHubViewProps) {
  const s = summary;
  const draft = s?.purchase_requisitions_draft;
  const totalReq = s?.purchase_requisitions_total;
  const submitted = s?.purchase_requisitions_submitted;
  const approved = s?.purchase_requisitions_approved;
  const openPo = s?.purchase_orders_open_pipeline;
  const postedMak = s?.purchase_receipts_posted;

  return (
    <div className={cn(procurement.pageWrap, 'max-w-full')}>
      <ProcurementModuleHero
        title="Satın alma özeti"
        description="Aşağıdaki rakamlar ve kısayollar, satın alma süreçlerinizin güncel durumunu özetler. Yetkinize göre menüler listelenir."
        secondaryStatusText={
          sumLoading ? 'Veriler yükleniyor…' : s != null ? 'Özet güncel' : 'Özet şu an gösterilemiyor'
        }
        size="relaxed"
      />

      <section
        aria-label="İhtiyaç planlaması"
        className="rounded-xl border border-sky-200/90 bg-gradient-to-r from-sky-50/90 via-white to-white p-3 shadow-sm ring-1 ring-sky-100/80 sm:p-3.5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-700 ring-1 ring-sky-200/80">
              <LineChart className="h-4 w-4" strokeWidth={2} aria-hidden />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">İhtiyaç planlaması</p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                Serbest stok, yoldaki sipariş ve onaylı talep miktarlarını birleştirir; kritik ve minimum seviyelere göre
                satın alma önerisi üretir.
              </p>
            </div>
          </div>
          <Link
            href={PROCUREMENT_IHTIYAC_PLANLAMA_HREF}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-sky-300/80 bg-white px-3 py-2 text-xs font-semibold text-sky-800 shadow-sm transition hover:bg-sky-50"
          >
            Planlamaya git
          </Link>
        </div>
      </section>

      <section aria-label="Özet göstergeleri" className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-1.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-50" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            Özet göstergeleri
          </p>
          <p className="text-[11px] text-slate-400">Anlık sayım</p>
        </div>
        <div
          className={cn(
            procurement.kpiGrid,
            'rounded-xl border border-slate-200/90 bg-gradient-to-b from-white via-slate-50/95 to-white p-2.5 shadow-sm shadow-slate-900/5 ring-1 ring-slate-200/60 sm:p-3',
          )}
        >
          <KpiCard
            label="Toplam talep"
            value={sumLoading ? '…' : s != null ? String(s.purchase_requisitions_total) : '—'}
            sub="Tüm talep kayıtları"
            icon={ClipboardList}
            readable
          />
          <KpiCard
            label="Hazırlanıyor"
            value={sumLoading ? '…' : s != null ? String(s.purchase_requisitions_draft) : '—'}
            sub="Henüz onaya gönderilmemiş"
            icon={FilePenLine}
            readable
          />
          <KpiCard
            label="Açık sipariş"
            value={sumLoading ? '…' : s != null ? String(s.purchase_orders_open_pipeline) : '—'}
            sub="Teslimatı süren siparişler"
            tone="amber"
            icon={ShoppingBag}
            readable
          />
          <KpiCard
            label="Tamamlanan mal kabul"
            value={sumLoading ? '…' : s != null ? String(s.purchase_receipts_posted) : '—'}
            sub="Stoğa işlenmiş belge"
            tone="green"
            icon={PackageCheck}
            readable
          />
        </div>
        {!sumLoading && s != null ? (
          <p className="px-0.5 text-[11px] text-slate-500">
            Kayıtlı talep sayısı:{' '}
            <span className="font-mono font-semibold tabular-nums text-slate-700">
              {totalReq != null ? totalReq.toLocaleString('tr-TR') : '—'}
            </span>
          </p>
        ) : null}
      </section>

      <section
        className="overflow-hidden rounded-xl border border-slate-200/90 bg-gradient-to-b from-white via-slate-50/90 to-white p-3 shadow-sm shadow-slate-900/6 ring-1 ring-slate-200/70 sm:p-3.5"
        aria-label="Süreç açıklamaları"
      >
        <div className="mb-2.5 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-100 text-slate-600 ring-1 ring-slate-200/80">
              <Lightbulb className="h-3.5 w-3.5" aria-hidden />
            </span>
            Süreçler hakkında
          </p>
          <p className="text-[11px] text-slate-400">Üstteki sayılarla uyumludur</p>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {TIP_LIBRARY.map((tip) => {
            const showSatBlock = tip.key === 'sat';
            const showSasBlock = tip.key === 'sas';
            const showMakBlock = tip.key === 'mak';
            return (
              <div
                key={tip.key}
                className="group flex flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-gradient-to-b from-white to-slate-50/80 shadow-sm shadow-slate-900/5 ring-1 ring-slate-200/50 transition hover:border-slate-300/90 hover:shadow-md"
              >
                <div className="border-b border-slate-100/95 bg-gradient-to-r from-white via-slate-50/90 to-white px-3 py-2.5 sm:px-3.5">
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700 shadow-sm ring-1 ring-slate-200/80">
                      <tip.Icon className="h-4 w-4" strokeWidth={2} aria-hidden />
                    </div>
                    <h3 className="text-left text-sm font-semibold leading-snug text-slate-900">{tip.title}</h3>
                  </div>
                </div>
                <div className="flex min-h-0 flex-1 flex-col bg-white/60 px-3 py-2.5 sm:px-3.5 sm:py-3">
                  <p className="text-xs leading-relaxed text-slate-600">{tip.body}</p>
                  {showSatBlock ? (
                    <div className="mt-2 rounded-xl border border-slate-200/80 bg-gradient-to-b from-slate-50/90 to-white px-2 py-0.5">
                      <TipStatRow label="Hazırlanıyor" value={fmtNum(sumLoading, draft)} />
                      <TipStatRow label="Onay bekleyen" value={fmtNum(sumLoading, submitted)} />
                      <TipStatRow label="Onaylanan" value={fmtNum(sumLoading, approved)} />
                      <TipStatRow label="Toplam" value={fmtNum(sumLoading, totalReq)} />
                    </div>
                  ) : null}
                  {showSasBlock ? (
                    <div className="mt-2 rounded-xl border border-slate-200/80 bg-gradient-to-b from-slate-50/90 to-white px-2 py-0.5">
                      <TipStatRow label="Açık / kısmi sipariş" value={fmtNum(sumLoading, openPo)} />
                    </div>
                  ) : null}
                  {showMakBlock ? (
                    <div className="mt-2 rounded-xl border border-slate-200/80 bg-gradient-to-b from-slate-50/90 to-white px-2 py-0.5">
                      <TipStatRow label="Stoğa işlenen belge" value={fmtNum(sumLoading, postedMak)} />
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section aria-label="Menü kısayolları" className="space-y-2">
        <div className="px-0.5">
          <h2 className="text-sm font-semibold tracking-tight text-slate-800">Sık kullanılan sayfalar</h2>
          <p className="text-xs leading-relaxed text-slate-500">
            Yetkinize göre listelenir; sırayı uygulama ayarlarından düzenleyebilirsiniz.
          </p>
        </div>
        <SectionShortcutGrid
          sectionKey="/dashboard/procurement"
          heading="İşlem ekranları"
          description="Talep, sipariş, mal kabul ve satınalma faturası adımlarına hızlı geçiş."
          candidates={candidates}
          variant="showcase"
          className="max-w-full"
        />
      </section>

      <div className="flex flex-col justify-center rounded-lg border border-slate-200/90 bg-gradient-to-br from-white via-slate-50/95 to-white px-3 py-2.5 shadow-sm shadow-slate-900/5 ring-1 ring-slate-200/60 sm:px-3.5 sm:py-3">
        <p className="text-sm font-semibold text-slate-800">Önerilen kullanım</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          Önce talep veya sipariş hacmini üst özetten kontrol edin; ardından ilgili listeye veya yeni kayıt ekranına
          kısayoldan geçin. Tedarikçi ve muhasebe detayları ilgili cari ve muhasebe menülerinde tamamlanır.
        </p>
      </div>
    </div>
  );
}
