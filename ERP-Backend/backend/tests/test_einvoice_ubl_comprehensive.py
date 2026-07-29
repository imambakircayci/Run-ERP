"""Kapsamlı e-Fatura/UBL QA — tüm fatura tipleri × vergi kombinasyonları.

sales_to_ubl + build_invoice_ubl'i uçtan uca üretir, XML'i namespace'li parse edip
BAĞIMSIZ hesaplanan tutarlarla doğrular. Amaç: KDV/ÖTV/tevkifat matematiği ve UBL
yapısındaki hataları çıkarmak (standart / iade / tevkifat / döviz / çok-oranlı).
"""

from __future__ import annotations

import uuid
import xml.etree.ElementTree as ET
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from types import SimpleNamespace

import pytest

from app.core.exceptions import ERPException
from app.services.ebelge_sales_service import _pick_invoice_address, build_supplier_party, sales_to_ubl
from app.services.ebelge_ubl import UblParty, UblReturnRef, build_invoice_ubl


def test_pick_invoice_address_type_key():
    # Gerçek cari adres JSONB'u 'type' anahtarı kullanır; is_default_invoice yoksa INVOICE tipli seçilmeli.
    addrs = [
        {"type": "HQ", "city": "Ankara"},
        {"type": "INVOICE", "city": "İzmir"},
    ]
    assert _pick_invoice_address(addrs)["city"] == "İzmir"


def test_pick_invoice_address_default_flag_wins():
    addrs = [
        {"type": "INVOICE", "city": "İzmir"},
        {"type": "HQ", "city": "Ankara", "is_default_invoice": True},
    ]
    assert _pick_invoice_address(addrs)["city"] == "Ankara"


def test_pick_invoice_address_legacy_address_type_key():
    # Eski/harici 'address_type' anahtarı da desteklenmeli.
    addrs = [{"city": "Bursa"}, {"address_type": "INVOICE", "city": "İzmir"}]
    assert _pick_invoice_address(addrs)["city"] == "İzmir"


def test_pick_invoice_address_fallback_first():
    addrs = [{"type": "HQ", "city": "Ankara"}, {"type": "SHIPPING", "city": "İzmir"}]
    assert _pick_invoice_address(addrs)["city"] == "Ankara"

NS = {
    "i": "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
    "cac": "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
    "cbc": "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
}
ADET = uuid.uuid4()
UOM = {ADET: "NIU"}
SUP = UblParty(vkn="9999999999", name="BİZ AŞ")


def q2(v: Decimal) -> Decimal:
    return v.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def line(qty, price, vat, *, otv=0, otv_code=None, wht=None, disc_pct=None, disc_amt=None):
    return SimpleNamespace(
        material_name_snapshot="Malzeme", description_snapshot=None, unit_of_measure_id=ADET,
        quantity=Decimal(str(qty)), unit_price=Decimal(str(price)),
        line_discount_amount=Decimal(str(disc_amt)) if disc_amt else None,
        line_discount_percent=Decimal(str(disc_pct)) if disc_pct else None,
        vat_rate=Decimal(str(vat)), otv_rate=Decimal(str(otv)), otv_tax_type_code=otv_code,
        withholding_tax_code=wht,
    )


def header(lines, *, kind="STANDARD", cur="TRY", fx=None, src=None, note=None):
    return SimpleNamespace(
        lines=lines, invoice_kind=kind, source_invoice_id=src, currency_code=cur,
        exchange_rate=Decimal(str(fx)) if fx else None, invoice_date=date(2026, 7, 25), note=note,
    )


def partner(tax_id="1234567890", einv="YES"):
    return SimpleNamespace(
        legal_name="MÜŞTERİ AŞ", first_name=None, last_name=None, search_name=None,
        tax_id=tax_id, tax_office="Konak VD", country="TR",
        addresses=[{"address_type": "INVOICE", "city": "İzmir", "district": "Konak",
                    "line1": "Bağdat Cd. 1", "postal_code": "35000", "is_default_invoice": True}],
        phone1="0", email1="a@b.c", customer_json={"e_invoice_status": einv},
    )


def build(h, *, prof="TEMELFATURA", part=None, sup=SUP, return_ref=None):
    inv = sales_to_ubl(header=h, partner=part or partner(), supplier=sup, profile=prof,
                       invoice_id="AAA2026000000001", uom_codes=UOM, return_ref=return_ref)
    xml = build_invoice_ubl(inv)
    root = ET.fromstring(xml)  # iyi biçimli değilse burada patlar
    return inv, xml, root


def money(root, path) -> Decimal:
    el = root.find(path, NS)
    assert el is not None, f"eksik: {path}"
    return Decimal(el.text)


def expected_totals(lines):
    """build_invoice_ubl ile AYNI mantığı bağımsız uygular."""
    from app.core.withholding_codes import WITHHOLDING_CODE_BY_CODE
    line_ext = kdv = otv = wht = Decimal("0")
    for ln in lines:
        gross = q2(Decimal(str(ln.quantity)) * Decimal(str(ln.unit_price)))
        disc = Decimal("0")
        if ln.line_discount_amount:
            disc = Decimal(str(ln.line_discount_amount))
        elif ln.line_discount_percent:
            disc = q2(gross * Decimal(str(ln.line_discount_percent)) / 100)
        ext = gross - disc
        o = q2(ext * Decimal(str(ln.otv_rate)) / 100) if ln.otv_rate else Decimal("0")
        k = q2((ext + o) * Decimal(str(ln.vat_rate)) / 100)
        line_ext += ext
        otv += o
        kdv += k
        if ln.withholding_tax_code and k > 0:
            cat = WITHHOLDING_CODE_BY_CODE[ln.withholding_tax_code]
            wht += q2(k * Decimal(cat.rate_numerator) / 10)
    tax_incl = line_ext + otv + kdv
    return {
        "ext": line_ext, "otv": otv, "kdv": kdv, "wht": wht,
        "tax_inclusive": tax_incl, "payable": tax_incl - wht,
    }


def assert_reconciles(root, lines):
    exp = expected_totals(lines)
    assert money(root, "cac:LegalMonetaryTotal/cbc:LineExtensionAmount") == q2(exp["ext"])
    assert money(root, "cac:LegalMonetaryTotal/cbc:TaxExclusiveAmount") == q2(exp["ext"])
    assert money(root, "cac:LegalMonetaryTotal/cbc:TaxInclusiveAmount") == q2(exp["tax_inclusive"])
    assert money(root, "cac:LegalMonetaryTotal/cbc:PayableAmount") == q2(exp["payable"])
    # başlık toplam vergi = ÖTV + KDV
    assert money(root, "cac:TaxTotal/cbc:TaxAmount") == q2(exp["otv"] + exp["kdv"])
    return exp


# ───────────────────────── Standart / KDV ─────────────────────────

def test_s1_kdv_tek_oran():
    lines = [line(2, 100, 20)]
    inv, xml, root = build(header(lines))
    assert inv.invoice_type_code == "SATIS"
    exp = assert_reconciles(root, lines)
    assert exp["payable"] == Decimal("240.00")
    assert "WithholdingTaxTotal" not in xml


def test_s2_coklu_kdv_orani_basexta_gruplanir():
    lines = [line(1, 1000, 20), line(1, 1000, 10)]
    inv, xml, root = build(header(lines))
    assert_reconciles(root, lines)
    # başlık TaxTotal altında iki KDV subtotal (oran 20 ve 10)
    subs = root.findall("cac:TaxTotal/cac:TaxSubtotal", NS)
    percents = {s.findtext("cbc:Percent", namespaces=NS) for s in subs}
    assert "20.00" in percents and "10.00" in percents


# ───────────────────────── ÖTV ─────────────────────────

def test_s3_otv_kdv_matrahina_eklenir():
    lines = [line(1, 1000, 20, otv=10, otv_code="0071")]
    inv, xml, root = build(header(lines))
    exp = assert_reconciles(root, lines)
    assert exp["otv"] == Decimal("100.00")
    assert exp["kdv"] == Decimal("220.00")  # (1000+100)*20%
    assert exp["payable"] == Decimal("1320.00")
    assert "<cbc:TaxTypeCode>0071</cbc:TaxTypeCode>" in xml


def test_s3b_otv_kodsuz_hata():
    with pytest.raises(ERPException):
        build(header([line(1, 100, 20, otv=10, otv_code=None)]))


def test_s3c_gecersiz_otv_kodu_hata():
    with pytest.raises(ERPException):
        build(header([line(1, 100, 20, otv=10, otv_code="9999")]))


# ───────────────────────── Tevkifat ─────────────────────────

def test_s4_tevkifat_624_2_10():
    lines = [line(1, 10000, 20, wht="624")]
    inv, xml, root = build(header(lines))
    assert inv.invoice_type_code == "TEVKIFAT"
    exp = assert_reconciles(root, lines)
    assert exp["wht"] == Decimal("400.00")  # 2000 * 2/10
    assert exp["payable"] == Decimal("11600.00")
    w = root.find("cac:WithholdingTaxTotal", NS)
    assert w is not None
    assert money(root, "cac:WithholdingTaxTotal/cbc:TaxAmount") == Decimal("400.00")
    assert w.findtext("cac:TaxSubtotal/cac:TaxCategory/cac:TaxScheme/cbc:TaxTypeCode", namespaces=NS) == "624"


def test_s5_kombine_otv_ve_tevkifat():
    # net 1000, ÖTV %10=100, KDV matrahı 1100, KDV %20=220, tevkifat 601(4/10)=88
    lines = [line(1, 1000, 20, otv=10, otv_code="0071", wht="601")]
    inv, xml, root = build(header(lines))
    assert inv.invoice_type_code == "TEVKIFAT"
    exp = assert_reconciles(root, lines)
    assert exp["otv"] == Decimal("100.00")
    assert exp["kdv"] == Decimal("220.00")
    assert exp["wht"] == Decimal("88.00")
    assert exp["tax_inclusive"] == Decimal("1320.00")
    assert exp["payable"] == Decimal("1232.00")
    assert money(root, "cac:WithholdingTaxTotal/cbc:TaxAmount") == Decimal("88.00")


def test_s5b_gecersiz_tevkifat_kodu_hata():
    with pytest.raises(ERPException):
        build(header([line(1, 100, 20, wht="999")]))


def test_s4b_kdv_sifir_tevkifat_yok():
    # KDV %0 → tevkif edilecek KDV yok
    lines = [line(1, 1000, 0, wht="624")]
    inv, xml, root = build(header(lines))
    assert "WithholdingTaxTotal" not in xml
    assert money(root, "cac:LegalMonetaryTotal/cbc:PayableAmount") == Decimal("1000.00")


# ───────────────────────── İade (CREDIT_NOTE) ─────────────────────────

def test_s6_iade_faturasi_tip_ve_referans():
    lines = [line(1, 500, 20)]
    ref = UblReturnRef(invoice_id="AAA2026000000000", issue_date="2026-07-01")
    inv, xml, root = build(header(lines, kind="CREDIT_NOTE", src=uuid.uuid4()), return_ref=ref)
    assert inv.invoice_type_code == "IADE"
    assert_reconciles(root, lines)
    br = root.find("cac:BillingReference/cac:InvoiceDocumentReference/cbc:ID", NS)
    assert br is not None and br.text == "AAA2026000000000"


def test_s6b_iade_tevkifatli_yine_iade_kalir():
    # iade + tevkifat kodu: belge tipi IADE kalmalı (TEVKIFAT'a dönmemeli)
    lines = [line(1, 10000, 20, wht="624")]
    ref = UblReturnRef(invoice_id="X", issue_date="2026-07-01")
    inv, xml, root = build(header(lines, kind="CREDIT_NOTE", src=uuid.uuid4()), return_ref=ref)
    assert inv.invoice_type_code == "IADE"


# ───────────────────────── Döviz ─────────────────────────

def test_s7_doviz_kur_blogu():
    lines = [line(1, 100, 20)]
    inv, xml, root = build(header(lines, cur="USD", fx="34.50"))
    assert money(root, "cac:PricingExchangeRate/cbc:CalculationRate") == Decimal("34.50")
    assert root.find("cac:PricingExchangeRate/cbc:SourceCurrencyCode", NS).text == "USD"
    # tutarlar USD para biriminde
    amt = root.find("cac:LegalMonetaryTotal/cbc:PayableAmount", NS)
    assert amt.get("currencyID") == "USD"


def test_s7b_doviz_kursuz_hata():
    # TL dışı belge + kur yok → erken 400 (kursuz UBL GİB'de reddedilir)
    with pytest.raises(ERPException):
        build(header([line(1, 100, 20)], cur="USD", fx=None))


# ───────────────────────── İskonto ─────────────────────────

def test_s8_satir_iskontosu_matrahi_dusurur():
    lines = [line(1, 1000, 20, disc_pct=10)]  # net 900, kdv 180
    inv, xml, root = build(header(lines))
    exp = assert_reconciles(root, lines)
    assert exp["ext"] == Decimal("900.00")
    assert exp["kdv"] == Decimal("180.00")


# ───────────────────────── Gönderen/Alıcı ─────────────────────────

def test_s9_supplier_subeden():
    branch = SimpleNamespace(legal_name="BİZ SANAYİ AŞ", tax_office="Boğaziçi", address_line="OSB 10",
                             city="İzmir", district="Çiğli", postal_code="35620", country="TR")
    sup = build_supplier_party(vkn="9999999999", branch=branch, fallback_name="NES")
    _, xml, root = build(header([line(1, 100, 20)]), sup=sup)
    sp = xml.split("AccountingSupplierParty")[1].split("AccountingCustomerParty")[0]
    for v in ("BİZ SANAYİ AŞ", "Boğaziçi", "OSB 10", "Çiğli", "35620"):
        assert v in sp


def test_s10_earsiv_vkn_yoksa_placeholder():
    _, xml, root = build(header([line(1, 100, 20)]), prof="EARSIVFATURA", part=partner(tax_id=None, einv="NO"))
    assert "11111111111" in xml


def test_s11_efatura_vkn_yoksa_hata():
    with pytest.raises(ERPException):
        build(header([line(1, 100, 20)]), prof="TEMELFATURA", part=partner(tax_id=None))


def test_s12_baslik_notu_ublde():
    _, xml, root = build(header([line(1, 100, 20)], note="30 gün vade"))
    assert "30 gün vade" in xml


# ───────────────────────── Çoklu satır / karışık ─────────────────────────

def test_s13_coklu_satir_karisik_vergi():
    # 1) sade KDV, 2) ÖTV'li, 3) tevkifatlı → hepsi tek faturada uzlaşmalı
    lines = [
        line(2, 100, 20),                                   # ext 200, kdv 40
        line(1, 1000, 20, otv=10, otv_code="0071"),         # ext 1000, otv 100, kdv 220
        line(1, 5000, 20, wht="624"),                       # ext 5000, kdv 1000, wht 200
    ]
    inv, xml, root = build(header(lines))
    assert inv.invoice_type_code == "TEVKIFAT"  # herhangi bir satırda tevkifat varsa
    exp = assert_reconciles(root, lines)
    assert exp["otv"] == Decimal("100.00")
    assert exp["kdv"] == Decimal("1260.00")  # 40+220+1000
    assert exp["wht"] == Decimal("200.00")   # 1000*2/10
    assert money(root, "cac:WithholdingTaxTotal/cbc:TaxAmount") == Decimal("200.00")


def test_s14_coklu_tevkifat_kodu_ayri_gruplanir():
    lines = [line(1, 10000, 20, wht="624"), line(1, 10000, 20, wht="601")]  # 400 + 800
    inv, xml, root = build(header(lines))
    assert_reconciles(root, lines)
    subs = root.findall("cac:WithholdingTaxTotal/cac:TaxSubtotal", NS)
    codes = {s.findtext("cac:TaxCategory/cac:TaxScheme/cbc:TaxTypeCode", namespaces=NS) for s in subs}
    assert codes == {"624", "601"}
    assert money(root, "cac:WithholdingTaxTotal/cbc:TaxAmount") == Decimal("1200.00")


def test_s15_coklu_otv_kodu_ayri_gruplanir():
    lines = [line(1, 1000, 20, otv=10, otv_code="0071"), line(1, 1000, 20, otv=5, otv_code="0074")]
    inv, xml, root = build(header(lines))
    assert_reconciles(root, lines)
    # başlık TaxTotal altında iki ÖTV subtotal (0071, 0074) + KDV
    schemes = [s.findtext("cac:TaxCategory/cac:TaxScheme/cbc:TaxTypeCode", namespaces=NS)
               for s in root.findall("cac:TaxTotal/cac:TaxSubtotal", NS)]
    assert "0071" in schemes and "0074" in schemes and "0015" in schemes


def test_s16_yuvarlama_uzlasir():
    # kesirli tutarlar: her satır 2 ondalığa yuvarlanır, toplam tutarlı olmalı
    lines = [line(3, "33.33", 18), line(7, "12.345", 8)]
    inv, xml, root = build(header(lines))
    assert_reconciles(root, lines)  # bağımsız hesap ile birebir


def test_s17_earsiv_otv_tevkifat_da_uretir():
    # e-Arşiv profilinde de ÖTV + tevkifat üretilmeli
    lines = [line(1, 1000, 20, otv=10, otv_code="0071", wht="601")]
    inv, xml, root = build(header(lines), prof="EARSIVFATURA")
    assert inv.invoice_type_code == "TEVKIFAT"
    assert "<cbc:TaxTypeCode>0071</cbc:TaxTypeCode>" in xml
    assert root.find("cac:WithholdingTaxTotal", NS) is not None


def test_s18_sifir_miktar_satiri_bozmaz():
    lines = [line(0, 100, 20), line(1, 100, 20)]
    inv, xml, root = build(header(lines))
    exp = assert_reconciles(root, lines)
    assert exp["kdv"] == Decimal("20.00")
