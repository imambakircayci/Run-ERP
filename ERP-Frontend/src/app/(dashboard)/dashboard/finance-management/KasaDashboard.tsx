'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Printer,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import FisGirisForm from '@/components/finance/FisGirisForm';
import {
  KasaDefteriGunSonuCikti,
  type KasaDefteriGunSonuData,
} from '@/components/finance/KasaDefteriGunSonuCikti';
import {
  getCashJournalVoucherBalanceSummary,
  listBranches,
  listCashJournals,
  type AccountingBranch,
  type CashJournalRow,
  type CashJournalVoucherBalanceRow,
} from '@/features/finance/services/accountingSetupApi';
import {
  buildKasaFisPrintPayloadFromVoucher,
  printKasaFisSlip,
} from '@/features/finance/utils/kasaFisPrint';
import { kasaFisBelgeTuruLabel } from '@/features/finance/utils/kasaFisTypes';
import { useAuthStore } from '@/features/auth/store/authStore';
import { deleteVoucherEntry, listVoucherEntries, type VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

type KasaTur = 'giren' | 'cikan';
type RowDurum = 'onay' | 'taslak' | 'bekle';

type TabloSatir = {
  id: string;
  tarih: string;
  belge: string;
  tur: KasaTur;
  aciklama: string;
  ref: string;
  odeme: string;
  tutar: number;
  durum: RowDurum;
  kdvPct: number;
  fisTipKisa: string;
  raw: VoucherEntryResponse;
};

function kisaKasaFisLabel(v: VoucherEntryResponse): string {
  if (v.voucher_type !== 'CASH_RECEIPT') return '—';
  return kasaFisBelgeTuruLabel(v.cash_trans_type_num, v.series_code);
}

function fmt(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtT(s: string): string {
  const p = s.split('-');
  if (p.length !== 3) return s;
  return `${p[2]}.${p[1]}.${p[0]}`;
}

function badgeFor(durum: RowDurum): { cls: string; text: string } {
  if (durum === 'onay') return { cls: 'bg-[#E8F5E9] text-[#2E7D32]', text: '✓ Onaylı' };
  if (durum === 'taslak') return { cls: 'bg-[#FFF3E0] text-[#E65100]', text: '● Taslak' };
  return { cls: 'bg-[#E8EAF6] text-[#283593]', text: '⏳ İptal / diğer' };
}

function parseBal(s: string | undefined): number {
  if (s == null || s === '') return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function mapVoucherToRow(v: VoucherEntryResponse): TabloSatir {
  const dc = (v.dc_indicator ?? '').trim();
  let tur: KasaTur = 'giren';
  if (dc === 'A') tur = 'cikan';
  else if (dc === 'B') tur = 'giren';
  else if (v.voucher_type === 'VIRMAN_CASH_BANK') {
    tur = v.virman_from_bank === true ? 'cikan' : 'giren';
  }

  let durum: RowDurum = 'bekle';
  if (v.status === 'APPROVED') durum = 'onay';
  else if (v.status === 'DRAFT') durum = 'taslak';

  const tutar = Number(v.amount_local);
  const safeTutar = Number.isFinite(tutar) ? tutar : 0;

  const docNorm = (() => {
    const d = v.document_date as unknown as string;
    if (!d) return '';
    if (typeof d === 'string' && d.length >= 10) return d.slice(0, 10);
    return String(d);
  })();

  const belge = v.document_number_10
    ? `${v.series_code} · ${v.fiscal_year}/${v.document_number_10}`
    : `${v.series_code} · taslak`;

  const kdvRaw = v.lines?.[0]?.vat_rate;
  let kdvPct = 0;
  if (kdvRaw != null && String(kdvRaw).trim() !== '') {
    const kn = Number(kdvRaw);
    kdvPct = Number.isFinite(kn) ? Math.round(kn) : 0;
  }

  const rawHt = v.header_text?.trim() ?? '';
  const aciklama =
    (rawHt.startsWith('AUTO_SUPPLIER_PURCHASE_INVOICE:') ? 'Satınalma faturası (otomatik)' :
     rawHt.startsWith('DIRECT_ACCEPT:') ? 'Doğrudan kabul (e-fatura)' :
     rawHt || null) ||
    v.lines?.[0]?.description?.trim() ||
    v.voucher_type;

  return {
    id: v.id,
    tarih: docNorm,
    belge,
    tur,
    aciklama,
    ref: '—',
    odeme: 'Kasa fişi',
    tutar: safeTutar,
    durum,
    kdvPct,
    fisTipKisa: kisaKasaFisLabel(v),
    raw: v,
  };
}

function fmtSaatFromVoucher(v: VoucherEntryResponse): string {
  const t = v.document_time;
  if (t == null || String(t).trim() === '') return '—';
  const s = String(t);
  const m = s.match(/(\d{1,2}):(\d{2})/);
  if (m) return `${m[1]!.padStart(2, '0')}:${m[2]}`;
  return '—';
}

function compareOnayliSatir(a: TabloSatir, b: TabloSatir): number {
  const cd = a.tarih.localeCompare(b.tarih);
  if (cd !== 0) return cd;
  const ta = fmtSaatFromVoucher(a.raw);
  const tb = fmtSaatFromVoucher(b.raw);
  if (ta !== '—' && tb !== '—') {
    const ct = ta.localeCompare(tb);
    if (ct !== 0) return ct;
  } else if (ta !== '—') return -1;
  else if (tb !== '—') return 1;
  return a.raw.created_at.localeCompare(b.raw.created_at);
}

function belgeYazdirim(b: string): string {
  return b.replace(/\s·\s/g, '/');
}

/**
 * Finans → Kasa: HTML mockup düzenine yakın tam yükseklik kasa fiş ekranı (bakiye bandı, sekmeler, liste).
 */
export default function KasaDashboard() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlJournalId = searchParams.get('cash_journal_id')?.trim() ?? '';
  const urlEntryId = searchParams.get('entry_id')?.trim() ?? '';

  const [journals, setJournals] = useState<CashJournalRow[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [balanceRows, setBalanceRows] = useState<CashJournalVoucherBalanceRow[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [vouchers, setVouchers] = useState<VoucherEntryResponse[]>([]);

  const [loadJournals, setLoadJournals] = useState(true);
  const [loadRows, setLoadRows] = useState(false);
  const [saving, setSaving] = useState(false);

  const [asideEntryId, setAsideEntryId] = useState<string | null>(null);
  const [formNonce, setFormNonce] = useState(0);
  const [kasaMovement, setKasaMovement] = useState<'tahsilat' | 'odeme'>('tahsilat');
  /** ?entry_id= yalnızca doğrudan link (fiş no) ile bir kez uygulansın; defter seçimi yeni fiş kalsın. */
  const entryDeepLinkConsumed = useRef(false);

  const [secililer, setSecililer] = useState<Set<string>>(new Set());
  const [filtre, setFiltre] = useState<'tumu' | 'giren' | 'cikan' | 'taslak' | 'onayli'>('tumu');
  const [arama, setArama] = useState('');
  const [silModalAcik, setSilModalAcik] = useState(false);
  const [statusDot, setStatusDot] = useState<'ok' | 'w' | 'e'>('ok');
  const [statusMsg, setStatusMsg] = useState('Hazır');
  const msgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [gunSonuCiktiAcik, setGunSonuCiktiAcik] = useState(false);
  const [gunSonuCiktiKey, setGunSonuCiktiKey] = useState(0);
  const [gunSonuRaporTarihi, setGunSonuRaporTarihi] = useState(() => new Date().toISOString().slice(0, 10));
  const authUser = useAuthStore((s) => s.user);

  const setMsg = useCallback((t: 'ok' | 'w' | 'e', m: string) => {
    if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
    setStatusDot(t);
    setStatusMsg(m);
    if (t !== 'e') {
      msgTimerRef.current = setTimeout(() => {
        setStatusDot('ok');
        setStatusMsg('Hazır');
      }, 4000);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (urlEntryId) return;
    entryDeepLinkConsumed.current = false;
    setAsideEntryId(null);
  }, [urlEntryId]);

  /** Fiş listesinden ?cash_journal_id=&entry_id= ile gelindiğinde tek sefer aç. */
  useEffect(() => {
    if (!urlEntryId || !urlJournalId) return;
    if (selectedId !== urlJournalId) return;
    if (entryDeepLinkConsumed.current) return;
    entryDeepLinkConsumed.current = true;
    setAsideEntryId(urlEntryId);
  }, [urlEntryId, urlJournalId, selectedId]);

  const selectedJournal = useMemo(
    () => journals.find((j) => j.id === selectedId) ?? null,
    [journals, selectedId],
  );

  const balanceById = useMemo(() => {
    const m = new Map<string, CashJournalVoucherBalanceRow>();
    for (const b of balanceRows) m.set(b.cash_journal_id, b);
    return m;
  }, [balanceRows]);

  const ozet = useMemo(() => {
    if (!selectedId) {
      return { gin: 0, cik: 0, bakiye: 0 };
    }
    const b = balanceById.get(selectedId);
    if (!b) return { gin: 0, cik: 0, bakiye: 0 };
    const gin = parseBal(b.borc_total);
    const cik = parseBal(b.alacak_total);
    const bakiye = parseBal(b.bakiye);
    return { gin, cik, bakiye };
  }, [selectedId, balanceById]);

  const loadMeta = useCallback(async () => {
    setLoadJournals(true);
    try {
      const [j, bal, brList] = await Promise.all([
        listCashJournals(),
        getCashJournalVoucherBalanceSummary(),
        listBranches().catch(() => [] as AccountingBranch[]),
      ]);
      setJournals(j.filter((x) => x.is_active));
      setBalanceRows(bal);
      setBranches(Array.isArray(brList) ? brList : []);
    } catch (e) {
      setJournals([]);
      setBalanceRows([]);
      setBranches([]);
      setMsg('e', getAxiosErrorMessage(e, 'Kasa listesi yüklenemedi.'));
    } finally {
      setLoadJournals(false);
    }
  }, [setMsg]);

  const loadVouchers = useCallback(async () => {
    if (!selectedId) {
      setVouchers([]);
      return;
    }
    setLoadRows(true);
    try {
      const rows = await listVoucherEntries({
        cash_journal_id: selectedId,
        limit: 500,
        skip: 0,
      });
      setVouchers(rows.filter((r) => r.status !== 'CANCELLED'));
    } catch (e) {
      setVouchers([]);
      setMsg('e', getAxiosErrorMessage(e, 'Fişler yüklenemedi.'));
    } finally {
      setLoadRows(false);
    }
  }, [selectedId, setMsg]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    if (journals.length === 0) {
      if (selectedId) setSelectedId('');
      return;
    }
    const fromUrl =
      urlJournalId && journals.some((j) => j.id === urlJournalId) ? urlJournalId : null;
    if (fromUrl) {
      if (selectedId !== fromUrl) setSelectedId(fromUrl);
      return;
    }
    if (selectedId && journals.some((j) => j.id === selectedId)) return;
    setSelectedId('');
  }, [journals, urlJournalId, selectedId]);

  useEffect(() => {
    void loadVouchers();
  }, [loadVouchers]);

  const replaceJournalInUrl = useCallback(
    (journalId: string, opts?: { dropEntry?: boolean }) => {
      const q = new URLSearchParams(searchParams.toString());
      if (journalId) q.set('cash_journal_id', journalId);
      else q.delete('cash_journal_id');
      if (opts?.dropEntry !== false) q.delete('entry_id');
      const qs = q.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    },
    [pathname, router, searchParams],
  );

  const onWorkspaceDataChange = useCallback(
    (opts?: { clearPickedEntry?: boolean }) => {
      void loadVouchers();
      void loadMeta();
      if (opts?.clearPickedEntry) {
        setAsideEntryId(null);
        if (selectedId) replaceJournalInUrl(selectedId, { dropEntry: true });
      }
    },
    [loadVouchers, loadMeta, selectedId, replaceJournalInUrl],
  );

  const yeniFis = useCallback(() => {
    setAsideEntryId(null);
    setFormNonce((n) => n + 1);
    if (selectedId) replaceJournalInUrl(selectedId, { dropEntry: true });
  }, [selectedId, replaceJournalInUrl]);

  const journalDegisti = useCallback(
    (id: string) => {
      setSelectedId(id);
      setAsideEntryId(null);
      setFormNonce((n) => n + 1);
      if (id) replaceJournalInUrl(id, { dropEntry: true });
      else replaceJournalInUrl('', { dropEntry: true });
    },
    [replaceJournalInUrl],
  );

  const tabloSatirlari = useMemo(() => vouchers.map((v) => mapVoucherToRow(v)), [vouchers]);

  useEffect(() => {
    if (!asideEntryId) return;
    const row = tabloSatirlari.find((r) => r.id === asideEntryId);
    if (row) setKasaMovement(row.tur === 'giren' ? 'tahsilat' : 'odeme');
  }, [asideEntryId, tabloSatirlari]);

  const liste = useMemo(() => {
    let l = [...tabloSatirlari];
    if (filtre === 'giren') l = l.filter((d) => d.tur === 'giren');
    else if (filtre === 'cikan') l = l.filter((d) => d.tur === 'cikan');
    else if (filtre === 'taslak') l = l.filter((d) => d.durum === 'taslak');
    else if (filtre === 'onayli') l = l.filter((d) => d.durum === 'onay');

    const a = arama.trim().toLowerCase();
    if (a) {
      l = l.filter(
        (d) =>
          d.aciklama.toLowerCase().includes(a) ||
          d.belge.toLowerCase().includes(a) ||
          d.ref.toLowerCase().includes(a) ||
          d.fisTipKisa.toLowerCase().includes(a),
      );
    }
    return l;
  }, [tabloSatirlari, filtre, arama]);

  const kasaSeciliFisYazdir = useCallback(() => {
    if (!selectedId) {
      setMsg('w', 'Önce kasa defteri seçin.');
      return;
    }
    if (!secililer.size) {
      setMsg('w', 'Yazdırılacak fişi listeden işaretleyin.');
      return;
    }
    const authLabel = authUser?.full_name?.trim() || authUser?.email?.trim() || '';
    const payloads = [...secililer]
      .map((fid) => vouchers.find((x) => x.id === fid))
      .filter((v): v is VoucherEntryResponse => Boolean(v))
      .map((v) => {
        const br = branches.find((b) => b.id === v.branch_id);
        return buildKasaFisPrintPayloadFromVoucher(v, {
          journal: selectedJournal,
          branch: br ? { code: br.code, name: br.name, description: br.description } : null,
          authDisplay: authLabel,
        });
      });
    if (!payloads.length) {
      setMsg('w', 'Seçili fiş bulunamadı.');
      return;
    }
    printKasaFisSlip(payloads.length === 1 ? payloads[0]! : payloads);
  }, [selectedId, secililer, vouchers, branches, selectedJournal, authUser, setMsg]);

  const gunSonuCiktiVeri = useMemo((): KasaDefteriGunSonuData | null => {
    if (!selectedJournal || !selectedId) return null;

    const raporYmd = gunSonuRaporTarihi.trim().slice(0, 10);
    const onayli = tabloSatirlari.filter((r) => r.durum === 'onay');
    const sortedAsc = [...onayli].sort(compareOnayliSatir);

    const toplamGirisAll = sortedAsc.filter((r) => r.tur === 'giren').reduce((s, r) => s + r.tutar, 0);
    const toplamCikisAll = sortedAsc.filter((r) => r.tur === 'cikan').reduce((s, r) => s + r.tutar, 0);
    const acilisListe = ozet.bakiye - toplamGirisAll + toplamCikisAll;

    let gunOncesiBakiye = acilisListe;
    for (const r of sortedAsc) {
      if (r.tarih >= raporYmd) break;
      if (r.tur === 'giren') gunOncesiBakiye += r.tutar;
      else if (r.tur === 'cikan') gunOncesiBakiye -= r.tutar;
    }

    const gunSatirlari = sortedAsc.filter((r) => r.tarih === raporYmd);
    const toplamGiris = gunSatirlari.filter((r) => r.tur === 'giren').reduce((s, r) => s + r.tutar, 0);
    const toplamCikis = gunSatirlari.filter((r) => r.tur === 'cikan').reduce((s, r) => s + r.tutar, 0);
    const acilis = gunOncesiBakiye;
    const kapanis = acilis + toplamGiris - toplamCikis;

    const tahsilatAdet = gunSatirlari.filter((r) => r.tur === 'giren').length;
    const odemeAdet = gunSatirlari.filter((r) => r.tur === 'cikan').length;

    const rp = raporYmd.split('-').map((x) => Number(x));
    const raporDate =
      rp.length === 3 && rp[0] && rp[1] && rp[2] ? new Date(rp[0], rp[1] - 1, rp[2]) : new Date();

    const pad = (n: number) => String(n).padStart(2, '0');
    const y = raporDate.getFullYear();
    const belgeNo = `KD-${y}-${pad(raporDate.getMonth() + 1)}-${pad(raporDate.getDate())}-${String(gunSonuCiktiKey).padStart(3, '0')}`;

    const raporTarihUzun = raporDate.toLocaleDateString('tr-TR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const raporTarihKisa = raporDate.toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
    const donemEtiket = raporDate.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });

    const now = new Date();
    const olusturmaStr = now.toLocaleString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    let bal = acilis;
    const satirlar: KasaDefteriGunSonuData['satirlar'] = [
      {
        siraGoster: '—',
        tarih: fmtT(raporYmd),
        saat: '—',
        fisNo: '—',
        tur: 'devir',
        aciklama: `${fmtT(raporYmd)} tarihinden önceki onaylı hareketler sonrası devir bakiyesi`,
        giris: null,
        cikis: null,
        bakiye: acilis,
      },
    ];

    gunSatirlari.forEach((r, i) => {
      const gin = r.tur === 'giren' ? r.tutar : null;
      const cik = r.tur === 'cikan' ? r.tutar : null;
      if (gin != null) bal += gin;
      if (cik != null) bal -= cik;
      satirlar.push({
        siraGoster: String(i + 1),
        tarih: fmtT(r.tarih),
        saat: fmtSaatFromVoucher(r.raw),
        fisNo: belgeYazdirim(r.belge),
        tur: r.tur === 'giren' ? 'tahsilat' : 'odeme',
        aciklama: r.aciklama,
        giris: gin,
        cikis: cik,
        bakiye: bal,
      });
    });

    const pb = selectedJournal.currency_code ?? 'TRY';
    const kur = pb === 'TRY' ? '₺' : `${pb} `;

    const taslakSayisi = tabloSatirlari.filter((r) => r.durum === 'taslak').length;
    const uyariParcalari: string[] = [];
    if (vouchers.length >= 500) {
      uyariParcalari.push(
        'Liste en fazla 500 fiş getirir; devir ve gün özeti yalnızca yüklenen küme üzerinden hesaplanmıştır.',
      );
    }
    if (taslakSayisi > 0) {
      uyariParcalari.push(`${taslakSayisi} adet taslak fiş çıktıda yok; yalnızca onaylı fişler listelenir.`);
    }
    if (gunSatirlari.length === 0) {
      uyariParcalari.push('Seçilen rapor tarihinde listelenen onaylı kasa fişi bulunmuyor.');
    }
    const onayDisiNot = uyariParcalari.length ? uyariParcalari.join(' ') : null;

    return {
      firmaAdi: 'Firma ünvanı (şirket ayarlarından tanımlanacak)',
      firmaDetayHtml:
        'Merkez adresi · Vergi dairesi / no · İletişim<br><span style="color:#888">Şirket kartı eklendiğinde otomatik doldurulur.</span>',
      kasaEtiket: `${selectedJournal.name} — ${pb}`,
      paraBirimi: pb,
      kurSembolu: kur,
      raporTarihUzun,
      raporTarihKisa,
      donemEtiket,
      belgeNo,
      olusturmaStr,
      sorumluAd: authUser?.full_name?.trim() || authUser?.email?.trim() || '—',
      acilis,
      toplamGiris,
      toplamCikis,
      kapanis,
      tahsilatAdet,
      odemeAdet,
      listeFisSayisi: gunSatirlari.length,
      onayDisiNot,
      satirlar,
    };
  }, [
    selectedJournal,
    selectedId,
    gunSonuRaporTarihi,
    tabloSatirlari,
    ozet.bakiye,
    vouchers.length,
    authUser,
    gunSonuCiktiKey,
  ]);

  const tumunuSec = useCallback(
    (checked: boolean) => {
      setSecililer(() => {
        const next = new Set<string>();
        if (checked) vouchers.forEach((d) => next.add(d.id));
        return next;
      });
    },
    [vouchers],
  );

  const satirSecToggle = useCallback((id: string, checked: boolean) => {
    setSecililer((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const openKasaEntry = useCallback(
    (id: string) => {
      setSecililer(new Set([id]));
      setAsideEntryId(id);
      if (selectedId) {
        const q = new URLSearchParams();
        q.set('cash_journal_id', selectedId);
        q.set('entry_id', id);
        router.replace(`${pathname}?${q}`);
      }
    },
    [selectedId, pathname, router],
  );

  const satiraTikla = useCallback(
    (id: string, e: React.MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input[type="checkbox"]')) return;
      openKasaEntry(id);
    },
    [openKasaEntry],
  );

  const silOnayAc = useCallback(() => {
    if (!secililer.size) {
      setMsg('w', 'Silmek için satır seçin.');
      return;
    }
    const bad = [...secililer].some((id) => {
      const v = vouchers.find((x) => x.id === id);
      return Boolean(v && v.status !== 'DRAFT');
    });
    if (bad) {
      setMsg('w', 'Yalnızca taslak fişler silinebilir.');
      return;
    }
    setSilModalAcik(true);
  }, [secililer, vouchers, setMsg]);

  const secileniSil = useCallback(async () => {
    const ids = [...secililer];
    setSaving(true);
    try {
      for (const id of ids) {
        await deleteVoucherEntry(id);
      }
      setSecililer(new Set());
      setSilModalAcik(false);
      setMsg('ok', 'Seçili taslaklar silindi.');
      if (ids.some((id) => id === asideEntryId)) {
        yeniFis();
      }
      await loadVouchers();
      await loadMeta();
    } catch (e) {
      setMsg('e', getAxiosErrorMessage(e, 'Silme başarısız.'));
    } finally {
      setSaving(false);
    }
  }, [secililer, setMsg, loadVouchers, loadMeta, asideEntryId, yeniFis]);

  const editorRow = useMemo(
    () => (asideEntryId ? tabloSatirlari.find((r) => r.id === asideEntryId) ?? null : null),
    [asideEntryId, tabloSatirlari],
  );

  const onKasaMovementTab = useCallback(
    (m: 'tahsilat' | 'odeme') => {
      if (asideEntryId) {
        setMsg(
          'w',
          'Açık fiş düzenlenirken hareket sekmesi kilitli. Yeni hareket için üst araç çubuğundan «Yeni fiş» kullanın.',
        );
        return;
      }
      setKasaMovement(m);
      setFormNonce((n) => n + 1);
    },
    [asideEntryId, setMsg],
  );

  const csvIndir = useCallback(() => {
    const basliklar = [
      'Belge',
      'Tarih',
      'Tür',
      'Açıklama',
      'Kategori',
      'Ref',
      'Ödeme',
      'KDV%',
      'Tutar',
      'PB',
      'Durum',
    ];
    const satirlar = tabloSatirlari.map((d) =>
      [
        d.belge,
        d.tarih ? fmtT(d.tarih) : '',
        d.tur === 'giren' ? 'Tahsilat' : 'Ödeme',
        `"${d.aciklama.replace(/"/g, '""')}"`,
        d.fisTipKisa,
        d.ref,
        d.odeme,
        String(d.kdvPct),
        d.tutar.toFixed(2),
        selectedJournal?.currency_code ?? '',
        d.durum,
      ].join(','),
    );
    const icerik = ['\uFEFF' + basliklar.join(','), ...satirlar].join('\n');
    const blob = new Blob([icerik], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kasa-fisleri.csv';
    a.click();
    URL.revokeObjectURL(url);
    setMsg('ok', 'CSV indirildi.');
  }, [tabloSatirlari, setMsg, selectedJournal?.currency_code]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSilModalAcik(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const stTarih = new Date().toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
  const curPrefix = selectedJournal?.currency_code === 'TRY' ? '₺' : `${selectedJournal?.currency_code ?? ''} `;
  const todayStr = new Date().toISOString().slice(0, 10);
  const bugunFisSayisi = tabloSatirlari.filter((d) => d.tarih === todayStr).length;

  const formKey = asideEntryId
    ? `kasa-${selectedId}-e-${asideEntryId}-n-${formNonce}`
    : `kasa-${selectedId}-m-${kasaMovement}-n-${formNonce}`;

  const harDurumLabel = editorRow
    ? editorRow.durum === 'onay'
      ? 'Onaylı'
      : editorRow.durum === 'taslak'
        ? 'Taslak'
        : 'Diğer'
    : 'Yeni';
  const harDurumClass = editorRow
    ? editorRow.durum === 'onay'
      ? 'bg-emerald-50 text-emerald-700'
      : editorRow.durum === 'taslak'
        ? 'bg-amber-50 text-amber-700'
        : 'bg-slate-100 text-slate-600'
    : 'border border-slate-200 bg-slate-50 text-text-muted';

  const tabActiveTahsilat = asideEntryId ? editorRow?.tur === 'giren' : kasaMovement === 'tahsilat';
  const tabActiveOdeme = asideEntryId ? editorRow?.tur === 'cikan' : kasaMovement === 'odeme';

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] w-full min-w-0 max-w-none flex-col print:min-h-0">
      <div className="w-full min-w-0 max-w-none space-y-6 px-4 py-2 sm:min-h-[calc(100dvh-3.5rem)] sm:px-5 lg:px-6 print:space-y-0 print:px-0 print:py-0">
        <nav
          className="flex flex-wrap items-center gap-2 text-xs text-text-muted print:hidden"
          aria-label="İçerik yolu"
        >
          <Link href="/dashboard" className="hover:text-text-heading">
            Pano
          </Link>
          <span className="text-slate-300">›</span>
          <Link href="/dashboard/finance-management" className="hover:text-text-heading">
            Finans
          </Link>
          <span className="text-slate-300">›</span>
          <Link href="/dashboard/finance-management/kasa" className="hover:text-text-heading">
            Kasa listesi
          </Link>
          <span className="text-slate-300">›</span>
          <span className="font-medium text-text-heading">Kasa defteri</span>
        </nav>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_2px_12px_rgba(15,23,42,0.04)] print:hidden sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 flex-1 space-y-1.5">
              <label htmlFor="kasa-defter-ust" className="block text-xs font-semibold text-text-heading">
                Kasa defteri <span className="text-red-600">*</span>
              </label>
              <select
                id="kasa-defter-ust"
                value={selectedId}
                onChange={(e) => journalDegisti(e.target.value)}
                disabled={loadJournals || journals.length === 0}
                required
                className={cn(
                  'h-11 w-full max-w-2xl rounded-xl border bg-white px-3 text-sm font-medium text-text-heading shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-slate-50',
                  !selectedId && journals.length > 0 ? 'border-amber-300/90' : 'border-slate-200',
                )}
                aria-required
                aria-label="Kasa defteri"
              >
                {journals.length === 0 ? (
                  <option value="">— Tanımlı kasa yok —</option>
                ) : (
                  <>
                    <option value="">— Kasa defteri seçin —</option>
                    {journals.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.name} — {j.company_code}/{j.journal_number} · {j.currency_code}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </div>
            <div className="flex flex-wrap items-end justify-end gap-2">
              <label className="flex flex-col gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Rapor tarihi
                <input
                  type="date"
                  value={gunSonuRaporTarihi}
                  onChange={(e) => setGunSonuRaporTarihi(e.target.value)}
                  disabled={!selectedId || loadRows}
                  className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-text-heading shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-slate-50 disabled:opacity-60"
                />
              </label>
              <button
                type="button"
                disabled={!selectedId || loadRows}
                onClick={() => {
                  setGunSonuCiktiKey((k) => k + 1);
                  setGunSonuCiktiAcik(true);
                }}
                className={cn(
                  'inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-text-heading shadow-sm transition hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-45',
                )}
              >
                <Printer className="h-3.5 w-3.5" aria-hidden />
                Kasa defteri çıktısı
              </button>
              <Link
                href="/dashboard/finance-management/kasa/tanimlar"
                className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-4 text-xs font-semibold text-text-heading transition hover:bg-slate-100"
              >
                <Settings2 className="h-3.5 w-3.5" aria-hidden />
                Kasa tanımla
              </Link>
            </div>
          </div>
        </div>

        <div className="page-banner relative overflow-hidden rounded-[1.4rem] p-5 text-white sm:p-6 print:hidden">
          <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="inline-flex flex-wrap items-center gap-2">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 shadow-inner">
                  <Wallet className="h-4 w-4" aria-hidden />
                </span>
                <span className="rounded-full border border-white/22 bg-white/12 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white/90">
                  Kasa
                </span>
              </div>
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Kasa fişi ve hareketler</h1>
              <p className="max-w-2xl text-sm leading-relaxed text-white/85">
                Üstten kasa defterini seçin; ardından tahsilat / ödeme fişi ve fiş listesini kullanın.
              </p>
            </div>
            <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:items-end">
              <span className="w-full rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-left font-mono text-[11px] leading-snug text-white/95 sm:max-w-md sm:text-right">
                {selectedJournal
                  ? `${selectedJournal.name} · ${selectedJournal.company_code}/${selectedJournal.journal_number} · ${selectedJournal.currency_code}`
                  : loadJournals
                    ? 'Yükleniyor…'
                    : journals.length === 0
                      ? 'Önce kasa tanımlayın'
                      : 'Kasa defteri seçilmedi'}
              </span>
            </div>
          </div>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 print:hidden">
          <div className="relative col-span-2 overflow-hidden rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55 md:col-span-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Güncel kasa bakiyesi</div>
            <div className="mt-1 text-xl font-bold tracking-tight text-text-heading tabular-nums sm:text-[22px]">
              {curPrefix}
              {fmt(ozet.bakiye)}
            </div>
            <div className="mt-1 text-[10px] text-text-muted">
              Giren {curPrefix}
              {fmt(ozet.gin)} · Çıkan {curPrefix}
              {fmt(ozet.cik)} · {stTarih}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Toplam giren</div>
            <div className="mt-1 text-sm font-bold tabular-nums text-emerald-600">
              {curPrefix}
              {fmt(ozet.gin)}
            </div>
            <div className="mt-1 text-[10px] text-text-muted">
              {tabloSatirlari.filter((d) => d.tur === 'giren').length} tahsilat
            </div>
          </div>
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Toplam çıkan</div>
            <div className="mt-1 text-sm font-bold tabular-nums text-red-600">
              {curPrefix}
              {fmt(ozet.cik)}
            </div>
            <div className="mt-1 text-[10px] text-text-muted">
              {tabloSatirlari.filter((d) => d.tur === 'cikan').length} ödeme
            </div>
          </div>
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Bugün</div>
            <div className="mt-1 text-sm font-bold tabular-nums text-amber-600">{bugunFisSayisi}</div>
            <div className="mt-1 text-[10px] text-text-muted">fiş</div>
          </div>
          <div className="col-span-2 rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55 sm:col-span-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Dönem</div>
            <div className="mt-1 text-xs font-bold text-text-heading">{stTarih}</div>
            <div className="mt-1 text-[10px] text-text-muted">
              {new Date().toLocaleDateString('tr-TR', { day: '2-digit', month: 'long' })}
            </div>
          </div>
        </div>

        <section className="shrink-0 rounded-2xl border border-slate-200/90 bg-white ring-1 ring-slate-200/55 shadow-[0_4px_28px_rgba(15,23,42,0.05)] print:border-0 print:shadow-none">
          <div className="flex flex-col gap-2 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between print:hidden sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-text-heading">Kasa fişi</span>
              <span className="rounded-lg bg-primary-soft px-2 py-0.5 font-mono text-[11px] font-bold text-primary">
                {editorRow?.belge ?? 'YENİ FİŞ'}
              </span>
              <span className={cn('rounded-lg px-2 py-0.5 text-[11px] font-bold', harDurumClass)}>{harDurumLabel}</span>
            </div>
          </div>
          {!asideEntryId ? (
            <div className="grid grid-cols-1 gap-4 border-b border-slate-100 px-4 py-4 sm:grid-cols-2 sm:px-5 print:hidden">
              <button
                type="button"
                onClick={() => onKasaMovementTab('tahsilat')}
                disabled={!selectedId}
                className={cn(
                  'group rounded-2xl border bg-white p-5 text-left shadow-[0_4px_28px_rgba(15,23,42,0.05)] transition hover:-translate-y-0.5 disabled:pointer-events-none disabled:opacity-45',
                  tabActiveTahsilat
                    ? 'border-primary/60 ring-2 ring-primary/20'
                    : 'border-slate-200 hover:border-primary/30',
                )}
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <TrendingUp className="h-5 w-5" aria-hidden />
                  </span>
                  {tabActiveTahsilat ? (
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                      Seçili
                    </span>
                  ) : null}
                </div>
                <h3 className="font-semibold text-text-heading">Kasa Tahsilat Fişi</h3>
                <p className="mt-1 text-xs leading-relaxed text-text-muted">
                  Kasaya giren hareketler. Fiş tipini sağdan (ör. perakende, müşteri tahsilatı) seçin.
                </p>
              </button>
              <button
                type="button"
                onClick={() => onKasaMovementTab('odeme')}
                disabled={!selectedId}
                className={cn(
                  'group rounded-2xl border bg-white p-5 text-left shadow-[0_4px_28px_rgba(15,23,42,0.05)] transition hover:-translate-y-0.5 disabled:pointer-events-none disabled:opacity-45',
                  tabActiveOdeme
                    ? 'border-primary/60 ring-2 ring-primary/20'
                    : 'border-slate-200 hover:border-primary/30',
                )}
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                    <TrendingDown className="h-5 w-5" aria-hidden />
                  </span>
                  {tabActiveOdeme ? (
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                      Seçili
                    </span>
                  ) : null}
                </div>
                <h3 className="font-semibold text-text-heading">Kasa Ödeme Fişi</h3>
                <p className="mt-1 text-xs leading-relaxed text-text-muted">
                  Kasadan çıkan hareketler. Fiş tipini sağdan (ör. genel ödeme, satıcı ödemesi) seçin.
                </p>
              </button>
            </div>
          ) : (
            <div className="border-b border-slate-100 bg-slate-50/60 px-4 py-3 sm:px-5 print:hidden">
              <p className="text-xs text-text-muted">
                Bu fiş düzenlenirken hareket tipi değiştirilemez.{' '}
                <span className="font-semibold text-text-heading">
                  {editorRow?.tur === 'giren' ? 'Kasa tahsilat' : 'Kasa ödeme'}
                </span>
                {editorRow?.fisTipKisa ? ` · ${editorRow.fisTipKisa}` : ''}
              </p>
            </div>
          )}
          <div className="px-4 pb-5 pt-4 sm:px-5">
            {journals.length === 0 && !loadJournals ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-8 text-center text-sm text-slate-600">
                Henüz kasa tanımı yok.{' '}
                <Link href="/dashboard/finance-management/kasa/tanimlar" className="font-semibold text-primary hover:underline">
                  Kasa tanımla
                </Link>
              </div>
            ) : selectedId ? (
              <FisGirisForm
                key={formKey}
                searchContext="kasa"
                initialEntryId={asideEntryId ?? undefined}
                initialCashJournalId={selectedId}
                embedInKasaWorkspace
                hideWorkspaceKasaFisTypeSelect
                workspaceKasaMovement={asideEntryId ? null : kasaMovement}
                onWorkspaceDataChange={onWorkspaceDataChange}
              />
            ) : (
              <p className="text-sm text-text-muted">Kasa defteri seçin.</p>
            )}
          </div>
        </section>

        <div className="flex min-h-[min(52vh,480px)] min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white ring-1 ring-slate-200/55 shadow-[0_4px_28px_rgba(15,23,42,0.05)] print:min-h-0 print:rounded-none print:border print:shadow-none">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-4 py-1.5 print:hidden sm:px-5">
          <label className="sr-only" htmlFor="kasa-defter-liste-bar">
            Kasa defteri
          </label>
          <select
            id="kasa-defter-liste-bar"
            value={selectedId}
            onChange={(e) => journalDegisti(e.target.value)}
            disabled={loadJournals || journals.length === 0}
            required
            className={cn(
              'h-8 min-w-[12rem] max-w-[min(100%,20rem)] shrink-0 rounded-lg border bg-white px-2 text-[11px] font-semibold text-text-heading shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60',
              !selectedId && journals.length > 0 ? 'border-amber-400/80' : 'border-slate-200',
            )}
            aria-label="Kasa defteri (liste)"
          >
            {journals.length === 0 ? (
              <option value="">— Kasa yok —</option>
            ) : (
              <>
                <option value="">— Kasa defteri seçin —</option>
                {journals.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.name} · {j.currency_code}
                  </option>
                ))}
              </>
            )}
          </select>
          <span className="hidden h-[18px] w-px bg-slate-200 sm:block" />
          <span className="text-[11px] font-semibold text-text-heading">Fiş listesi</span>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-px text-[10px] text-text-muted">
            {liste.length} / {tabloSatirlari.length} fiş
          </span>
          <span className="hidden h-[18px] w-px bg-slate-200 sm:block" />
          <button
            type="button"
            onClick={() => void loadVouchers()}
            disabled={loadRows || !selectedId}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-text-heading shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={cn('h-3 w-3', loadRows && 'animate-spin')} aria-hidden />
            Yenile
          </button>
          <button
            type="button"
            onClick={yeniFis}
            disabled={!selectedId}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary bg-primary px-2.5 text-[11px] font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
          >
            Yeni fiş
          </button>
          <button
            type="button"
            onClick={silOnayAc}
            disabled={saving || !selectedId}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="h-3 w-3" aria-hidden />
            Sil
          </button>
          <button
            type="button"
            onClick={csvIndir}
            disabled={!tabloSatirlari.length}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-text-heading shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3 w-3" aria-hidden />
            CSV
          </button>
          <button
            type="button"
            onClick={kasaSeciliFisYazdir}
            disabled={!selectedId || !secililer.size}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-text-heading shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <Printer className="h-3 w-3" aria-hidden />
            Yazdır
          </button>
          <div className="relative min-w-0 flex-1 basis-[140px] sm:ml-auto sm:max-w-[240px]">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              placeholder="Ara…"
              value={arama}
              onChange={(e) => setArama(e.target.value)}
              className="h-8 w-full rounded-lg border border-slate-200 bg-white py-1 pl-7 pr-2 text-[11px] shadow-sm outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="flex w-full flex-wrap gap-0 overflow-hidden rounded-lg border border-slate-200 sm:ml-0 sm:w-auto">
            {(
              [
                ['tumu', 'Tümü'],
                ['giren', '↑ Giren'],
                ['cikan', '↓ Çıkan'],
                ['taslak', 'Taslak'],
                ['onayli', 'Onaylı'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFiltre(k)}
                className={cn(
                  'border-r border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold transition last:border-r-0',
                  filtre === k ? 'bg-primary-soft text-primary' : 'bg-white text-slate-600 hover:bg-slate-50',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          {loadRows ? (
            <p className="p-10 text-center text-xs text-[#6B7280]">Yükleniyor…</p>
          ) : !selectedId && journals.length > 0 ? (
            <p className="p-10 text-center text-xs text-amber-800/90">Fiş listesini görmek için üstten kasa defteri seçin.</p>
          ) : liste.length === 0 ? (
            <p className="p-10 text-center text-xs text-[#9CA3AF]">Eşleşen fiş yok.</p>
          ) : (
            <table className="w-full min-w-[960px] border-collapse text-left text-[11px]">
              <thead className="sticky top-0 z-[1] border-b-2 border-[#E5E7EB] bg-[#F9FAFB] text-[10px] font-bold uppercase tracking-wide text-[#9CA3AF]">
                <tr>
                  <th className="w-10 px-2 py-2">
                    <input
                      type="checkbox"
                      checked={vouchers.length > 0 && secililer.size === vouchers.length}
                      onChange={(e) => tumunuSec(e.target.checked)}
                      className="cursor-pointer accent-[#1A5CB8]"
                      aria-label="Tümü"
                    />
                  </th>
                  <th className="w-8 px-1 py-2 text-[#9CA3AF]">#</th>
                  <th className="px-2 py-2">Tarih</th>
                  <th className="px-2 py-2">Belge no</th>
                  <th className="px-2 py-2">Tür</th>
                  <th className="min-w-[200px] px-2 py-2">Cari / Açıklama</th>
                  <th className="px-2 py-2">Kategori</th>
                  <th className="px-2 py-2">Ödeme</th>
                  <th className="px-2 py-2 text-right">KDV</th>
                  <th className="px-2 py-2 text-right">Giren</th>
                  <th className="px-2 py-2 text-right">Çıkan</th>
                  <th className="px-2 py-2">Durum</th>
                </tr>
              </thead>
              <tbody>
                {liste.map((d, idx) => {
                  const b = badgeFor(d.durum);
                  const secili = secililer.has(d.id);
                  const aktif = asideEntryId === d.id;
                  return (
                    <tr
                      key={d.id}
                      onClick={(e) => satiraTikla(d.id, e)}
                      onDoubleClick={() => openKasaEntry(d.id)}
                      className={cn(
                        'cursor-pointer border-b border-[#F3F4F6] transition-colors hover:bg-[#F6F9FF]',
                        secili && 'bg-[#EBF2FC]',
                        aktif && 'bg-[#C2D8F5]/40',
                      )}
                    >
                      <td className="px-2 py-2" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={secili}
                          onChange={(e) => satirSecToggle(d.id, e.target.checked)}
                          className="cursor-pointer accent-[#1A5CB8]"
                        />
                      </td>
                      <td className="px-1 py-2 text-[#9CA3AF]">{idx + 1}</td>
                      <td className="whitespace-nowrap px-2 py-2 text-[#9CA3AF]">{d.tarih ? fmtT(d.tarih) : '—'}</td>
                      <td className="px-2 py-2 font-mono text-[11px] font-bold text-[#1A5CB8]">{d.belge}</td>
                      <td className="px-2 py-2">
                        <span
                          className={cn(
                            'inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold',
                            d.tur === 'giren' ? 'bg-[#EBF7EE] text-[#1B873A]' : 'bg-[#FDF0EE] text-[#C0392B]',
                          )}
                        >
                          {d.tur === 'giren' ? '↑ Tahsilat' : '↓ Ödeme'}
                        </span>
                      </td>
                      <td className="max-w-0 px-2 py-2">
                        <div className="truncate font-medium text-[#1A1A2E]" title={d.aciklama}>
                          {d.aciklama}
                        </div>
                        <div className="truncate text-[10px] text-[#9CA3AF]">{d.ref}</div>
                      </td>
                      <td className="px-2 py-2 text-[#9CA3AF]">{d.fisTipKisa}</td>
                      <td className="px-2 py-2">
                        <span className="inline-block rounded border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-px text-[10px] text-[#9CA3AF]">
                          {d.odeme}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right">
                        {d.kdvPct > 0 ? (
                          <span className="rounded bg-[#FFFBEB] px-1.5 py-px text-[10px] font-bold text-[#D97706]">
                            %{d.kdvPct}
                          </span>
                        ) : (
                          <span className="text-[#E5E7EB]">—</span>
                        )}
                      </td>
                      <td
                        className={cn(
                          'px-2 py-2 text-right text-xs font-extrabold tabular-nums',
                          d.tur === 'giren' ? 'text-[#1B873A]' : 'text-[#E5E7EB]',
                        )}
                      >
                        {d.tur === 'giren' ? `${curPrefix}${fmt(d.tutar)}` : '—'}
                      </td>
                      <td
                        className={cn(
                          'px-2 py-2 text-right text-xs font-extrabold tabular-nums',
                          d.tur === 'cikan' ? 'text-[#C0392B]' : 'text-[#E5E7EB]',
                        )}
                      >
                        {d.tur === 'cikan' ? `${curPrefix}${fmt(d.tutar)}` : '—'}
                      </td>
                      <td className="px-2 py-2">
                        <span className={cn('inline-flex rounded-full px-2 py-px text-[10px] font-bold', b.cls)}>
                          {b.text}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <footer className="flex h-auto min-h-7 shrink-0 flex-wrap items-center gap-2 border-t border-[#E5E7EB] px-4 py-1.5 text-[10px] text-[#4B5563] print:hidden sm:px-[18px]">
          <span
            className={cn(
              'h-1.5 w-1.5 shrink-0 rounded-full',
              statusDot === 'ok' && 'bg-[#22C55E]',
              statusDot === 'w' && 'bg-amber-500',
              statusDot === 'e' && 'bg-red-500',
            )}
          />
          <span
            className={cn(
              'font-bold',
              statusDot === 'ok' && 'text-[#1B873A]',
              statusDot === 'w' && 'text-[#D97706]',
              statusDot === 'e' && 'text-[#C0392B]',
            )}
          >
            {statusMsg}
          </span>
          <span className="text-[#D1D5DB]">|</span>
          <span>{tabloSatirlari.length} fiş</span>
          <span className="text-[#D1D5DB]">|</span>
          <span>
            Seçili: <b>{secililer.size}</b>
          </span>
          <span className="text-[#D1D5DB]">|</span>
          <span>
            Bakiye:{' '}
            <b>
              {curPrefix}
              {fmt(ozet.bakiye)}
            </b>
          </span>
          <span className="ml-auto text-text-muted">Kasa · {stTarih}</span>
        </footer>
      </div>

      </div>

      {silModalAcik ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(15,18,40,0.45)] px-4 backdrop-blur-[3px]"
          role="dialog"
          aria-modal
          aria-labelledby="kasa-sil-baslik"
        >
          <div className="w-full max-w-[380px] rounded-[10px] bg-white p-6 shadow-xl">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#FDF0EE]">
              <Trash2 className="h-5 w-5 text-[#C0392B]" aria-hidden />
            </div>
            <h3 id="kasa-sil-baslik" className="text-[15px] font-extrabold text-[#1A1A2E]">
              Fişleri sil
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#4B5563]">
              {secililer.size} taslak kalıcı olarak silinecek. Devam edilsin mi?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSilModalAcik(false)}
                className="rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-2 text-xs font-bold text-[#1A1A2E] hover:bg-[#E5E7EB]"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => void secileniSil()}
                disabled={saving}
                className="rounded-md bg-[#C0392B] px-4 py-2 text-xs font-bold text-white hover:bg-[#8B2118] disabled:opacity-50"
              >
                Sil
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <KasaDefteriGunSonuCikti
        open={gunSonuCiktiAcik}
        onClose={() => setGunSonuCiktiAcik(false)}
        data={gunSonuCiktiVeri}
      />
    </div>
  );
}
