import { kasaFisBelgeTuruLabel } from './kasaFisTypes';

/** Banka fişi — FisGirisForm ile aynı (`cash_trans_type_num` banka fişlerinde). */
export const BANK_FIS_TYPES = [
  { num: '0001', label: 'BANKA GİRİŞ / BORÇ HAREKETİ', dc: 'B' as const, belgeTuru: 'BG' },
  { num: '0002', label: 'BANKA ÇIKIŞ / ALACAK HAREKETİ', dc: 'A' as const, belgeTuru: 'BC' },
  { num: '0003', label: 'BANKADAN SATICI ÖDEMESİ', dc: 'A' as const, belgeTuru: 'SO' },
  { num: '0004', label: 'BANKADAN MÜŞTERİ TAHSİLAT', dc: 'B' as const, belgeTuru: 'BT' },
  { num: '0005', label: 'BANKADAN MÜŞTERİ AVANS', dc: 'B' as const, belgeTuru: 'BM' },
  { num: '0006', label: 'BANKADAN SATICI AVANS', dc: 'A' as const, belgeTuru: 'BA' },
  { num: '0007', label: 'BANKADAN BANKAYA VİRMAN', dc: 'B' as const, belgeTuru: 'BB' },
] as const;

export function bankaFisBelgeTuruLabel(
  cashTransTypeNum: string | null | undefined,
  seriesCodeFallback?: string | null,
): string {
  const n = (cashTransTypeNum ?? '').trim();
  if (n) {
    const row = BANK_FIS_TYPES.find((x) => x.num === n);
    if (row) return row.label;
  }
  const sc = (seriesCodeFallback ?? '').trim().toUpperCase();
  if (sc) {
    const row = BANK_FIS_TYPES.find((x) => x.belgeTuru === sc);
    if (row) return row.label;
  }
  if (n) return `Tip ${n}`;
  return '—';
}

/** Fiş listesi / tablolarda gösterim: banka belge türü + diğer bankayı ilgilendiren fişler. */
export function bankFisListesiTipMetni(v: {
  voucher_type: string;
  cash_trans_type_num?: string | null;
  series_code?: string | null;
  expense_settlement_type?: string | null;
  cash_journal_id?: string | null;
  bank_account_id?: string | null;
  counter_bank_account_id?: string | null;
  virman_from_bank?: boolean | null;
  dc_indicator?: string | null;
}): string {
  const vt = v.voucher_type;
  if (vt === 'BANK_PAYMENT') {
    return bankaFisBelgeTuruLabel(v.cash_trans_type_num, v.series_code);
  }
  if (vt === 'CASH_RECEIPT') {
    if ((v.cash_journal_id ?? '').trim()) {
      const label = kasaFisBelgeTuruLabel(v.cash_trans_type_num, v.series_code);
      return label === '—' ? 'Kasa fişi' : label;
    }
    if ((v.series_code ?? '').trim().toUpperCase() === 'POS') return 'POS tahsilatı';
    // Banka kenarlı CASH_RECEIPT hem tahsilat hem ödeme olabilir: banka fiş girişi
    // ODEME'yi de CASH_RECEIPT olarak yazar, yönü yalnızca dc_indicator taşır
    // ("B" bankaya giriş, "A" bankadan çıkış). Yön okunmazsa ödeme fişi listede
    // "Tahsilat fişi" görünür.
    if ((v.dc_indicator ?? '').trim() === 'A') return 'Ödeme fişi';
    return 'Tahsilat fişi';
  }
  if (vt === 'EXPENSE' && v.expense_settlement_type === 'BANK') {
    return 'Gider fişi (banka ödemesi)';
  }
  if (vt === 'EXPENSE' && v.expense_settlement_type === 'CASH') {
    return 'Gider fişi (kasa ödemesi)';
  }
  if (vt === 'VIRMAN_CASH_BANK') {
    // Aynı yardımcı hem kasa hem banka fiş listesinde kullanılıyor; "bankaya giriş"
    // gibi banka merkezli ifade kasa listesinde ters okunuyordu (kasadan çıkan para
    // "giriş" görünüyor). Yön okla yazılınca iki listede de aynı anlama geliyor.
    if (v.virman_from_bank === true) return 'Virman: Banka → Kasa';
    if (v.virman_from_bank === false) return 'Virman: Kasa → Banka';
    return 'Kasa–banka virmanı';
  }
  const hasBank = Boolean((v.bank_account_id ?? '').trim() || (v.counter_bank_account_id ?? '').trim());
  if (vt === 'PARTNER_DEBIT' && hasBank) return 'Cari borç fişi (banka)';
  if (vt === 'PARTNER_CREDIT' && hasBank) return 'Cari alacak fişi (banka)';
  if (vt === 'PARTNER_VIRMAN' && hasBank) return 'Cari virman (banka)';
  if (vt === 'PARTNER_DEBIT') return 'Cari borç fişi';
  if (vt === 'PARTNER_CREDIT') return 'Cari alacak fişi';
  if (vt === 'PARTNER_VIRMAN') return 'Cari virman';
  return vt;
}

export type BankFisTipFilterGroup = { label: string; options: { value: string; label: string }[] };

/** Banka fiş listesi açılır süzgeç — tahsilat / ödeme / cari (banka satırı) grupları. */
export function getBankFisTipFilterGroups(): BankFisTipFilterGroup[] {
  const tahsilat = BANK_FIS_TYPES.filter((t) => t.dc === 'B');
  const odeme = BANK_FIS_TYPES.filter((t) => t.dc === 'A');
  return [
    {
      label: 'Tahsilat (bankaya giriş)',
      options: [
        ...tahsilat.map((t) => ({
          value: `bank:${t.num}`,
          label: `${t.num} — ${t.label}`,
        })),
        { value: 'virman_giris', label: 'Kasa → banka virmanı' },
      ],
    },
    {
      label: 'Ödeme (bankadan çıkış)',
      options: [
        ...odeme.map((t) => ({
          value: `bank:${t.num}`,
          label: `${t.num} — ${t.label}`,
        })),
        { value: 'expense_bank', label: 'Gider fişi (banka ödemesi)' },
        { value: 'virman_cikis', label: 'Banka → kasa virmanı' },
      ],
    },
    {
      label: 'Cari — banka satırı',
      options: [
        { value: 'cari_borc_bank', label: 'Cari borç fişi' },
        { value: 'cari_alacak_bank', label: 'Cari alacak fişi' },
        { value: 'cari_virman_bank', label: 'Cari virman fişi' },
      ],
    },
  ];
}

/** Satır, seçilen süzgeç değeriyle eşleşiyor mu (bkz. `getBankFisTipFilterGroups`). */
function _rowTouchesBankLine(r: {
  bank_account_id?: string | null;
  counter_bank_account_id?: string | null;
}): boolean {
  return Boolean((r.bank_account_id ?? '').trim() || (r.counter_bank_account_id ?? '').trim());
}

export function rowMatchesBankaFisTipFilter(
  r: {
    voucher_type: string;
    cash_trans_type_num?: string | null;
    series_code?: string | null;
    expense_settlement_type?: string | null;
    virman_from_bank?: boolean | null;
    bank_account_id?: string | null;
    counter_bank_account_id?: string | null;
  },
  filter: string,
): boolean {
  if (!filter) return true;
  if (filter === 'expense_bank') {
    return r.voucher_type === 'EXPENSE' && r.expense_settlement_type === 'BANK';
  }
  if (filter === 'virman') {
    return r.voucher_type === 'VIRMAN_CASH_BANK';
  }
  if (filter === 'virman_giris') {
    return r.voucher_type === 'VIRMAN_CASH_BANK' && r.virman_from_bank === false;
  }
  if (filter === 'virman_cikis') {
    return r.voucher_type === 'VIRMAN_CASH_BANK' && r.virman_from_bank === true;
  }
  if (filter === 'cari_borc_bank') {
    return r.voucher_type === 'PARTNER_DEBIT' && _rowTouchesBankLine(r);
  }
  if (filter === 'cari_alacak_bank') {
    return r.voucher_type === 'PARTNER_CREDIT' && _rowTouchesBankLine(r);
  }
  if (filter === 'cari_virman_bank') {
    return r.voucher_type === 'PARTNER_VIRMAN' && _rowTouchesBankLine(r);
  }
  if (filter.startsWith('bank:')) {
    const num = filter.slice('bank:'.length);
    if (r.voucher_type !== 'BANK_PAYMENT') return false;
    const n = (r.cash_trans_type_num ?? '').trim();
    if (n === num) return true;
    const meta = BANK_FIS_TYPES.find((x) => x.num === num);
    if (meta && (r.series_code ?? '').trim().toUpperCase() === meta.belgeTuru) return true;
    return false;
  }
  return true;
}
