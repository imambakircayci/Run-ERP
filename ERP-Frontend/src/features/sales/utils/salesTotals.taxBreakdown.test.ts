import { describe, expect, it } from 'vitest';
import { computeOrderMoneyTotals, computeTaxBreakdown } from './salesTotals';

const lineW = (
  quantity: number,
  unitPriceEx: number,
  vatRatePercent: number,
  withholdingRatio: number,
  otvRatePercent: number | null = null,
) => ({
  quantity,
  unitPriceEx,
  vatRatePercent,
  otvRatePercent,
  withholdingRatio,
  lineDiscountPercent: null,
  lineDiscountAmount: null,
});

const line = (
  quantity: number,
  unitPriceEx: number,
  vatRatePercent: number,
  otvRatePercent: number | null = null,
) => ({
  quantity,
  unitPriceEx,
  vatRatePercent,
  otvRatePercent,
  lineDiscountPercent: null,
  lineDiscountAmount: null,
});

describe('computeTaxBreakdown', () => {
  it('KDV oranına göre gruplar + ÖTV KDV matrahına eklenir', () => {
    const r = computeTaxBreakdown({
      lines: [
        line(2, 100, 20), // net 200, kdv 40
        line(1, 200, 10), // net 200, kdv 20
        line(1, 100, 20, 10), // net 100, otv 10, kdvBase 110, kdv 22
      ],
      headerDiscountType: 'none',
      headerDiscountValue: null,
    });
    expect(r.otvTotal).toBeCloseTo(10, 2);
    expect(r.vatTotal).toBeCloseTo(82, 2);
    // azalan sırada: %20 önce
    expect(r.vatByRate.map((x) => x.ratePercent)).toEqual([20, 10]);
    const v20 = r.vatByRate.find((x) => x.ratePercent === 20)!;
    const v10 = r.vatByRate.find((x) => x.ratePercent === 10)!;
    expect(v20.baseEx).toBeCloseTo(310, 2); // 200 + 110
    expect(v20.amount).toBeCloseTo(62, 2); // 40 + 22
    expect(v10.baseEx).toBeCloseTo(200, 2);
    expect(v10.amount).toBeCloseTo(20, 2);
  });

  it('başlık iskontosu (yüzde) tüm satırlara yansır', () => {
    const r = computeTaxBreakdown({
      lines: [line(1, 1000, 20)],
      headerDiscountType: 'percent',
      headerDiscountValue: 10,
    });
    // net 900, kdv 180
    expect(r.vatByRate[0].baseEx).toBeCloseTo(900, 2);
    expect(r.vatByRate[0].amount).toBeCloseTo(180, 2);
  });

  it('boş satır → boş kırılım', () => {
    const r = computeTaxBreakdown({ lines: [], headerDiscountType: 'none', headerDiscountValue: null });
    expect(r.vatByRate).toEqual([]);
    expect(r.vatTotal).toBe(0);
  });

  it('tevkifat: KDV üzerinden withholdingTotal (624 = 2/10)', () => {
    // net 10000, kdv 2000, tevkif = 2000 * 0.2 = 400
    const r = computeTaxBreakdown({
      lines: [lineW(1, 10000, 20, 0.2)],
      headerDiscountType: 'none',
      headerDiscountValue: null,
    });
    expect(r.vatTotal).toBeCloseTo(2000, 2);
    expect(r.withholdingTotal).toBeCloseTo(400, 2);
  });
});

describe('computeOrderMoneyTotals — tevkifat', () => {
  it('tevkifat yoksa payable == grandIncVat, withheldTotal 0', () => {
    const r = computeOrderMoneyTotals({
      lines: [lineW(2, 100, 20, 0)],
      headerDiscountType: 'none',
      headerDiscountValue: null,
    });
    expect(r.grandIncVat).toBeCloseTo(240, 2);
    expect(r.withheldTotal).toBe(0);
    expect(r.payable).toBeCloseTo(240, 2);
  });

  it('624 (2/10): ödenecek = KDV-dahil − tevkifat', () => {
    // net 10000, kdv 2000, grandIncVat 12000, tevkif 400, payable 11600
    const r = computeOrderMoneyTotals({
      lines: [lineW(1, 10000, 20, 0.2)],
      headerDiscountType: 'none',
      headerDiscountValue: null,
    });
    expect(r.grandIncVat).toBeCloseTo(12000, 2);
    expect(r.withheldTotal).toBeCloseTo(400, 2);
    expect(r.payable).toBeCloseTo(11600, 2);
  });

  it('ÖTV + tevkifat birlikte (601 = 4/10)', () => {
    // net 1000, ÖTV %10 = 100, kdvBase 1100, kdv 220, tevkif 220*0.4 = 88
    // grandIncVat = 1000 + 100 + 220 = 1320, payable = 1232
    const r = computeOrderMoneyTotals({
      lines: [lineW(1, 1000, 20, 0.4, 10)],
      headerDiscountType: 'none',
      headerDiscountValue: null,
    });
    expect(r.otvTotal).toBeCloseTo(100, 2);
    expect(r.vatTotal).toBeCloseTo(220, 2);
    expect(r.withheldTotal).toBeCloseTo(88, 2);
    expect(r.grandIncVat).toBeCloseTo(1320, 2);
    expect(r.payable).toBeCloseTo(1232, 2);
  });
});
