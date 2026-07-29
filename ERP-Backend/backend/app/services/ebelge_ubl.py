"""UBL-TR fatura XML üreteci (NES'e yüklenmek üzere; imzayı NES mali mühürle ekler).

Minimal ama GİB UBL-TR 1.2 şemasına uygun e-Fatura/e-Arşiv üretir. Para alanları
2 ondalık string; KDV oranı kalem bazında. Şema doğrulaması NES `/uploads/document/preview`
ile yapılır (kaydetmeden).

UBL eleman sıralaması XSD açısından kritiktir; alan eklerken sıra korunmalıdır.
"""

from __future__ import annotations

import html
import uuid as uuidlib
from dataclasses import dataclass, field
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal


def _d(v: object) -> Decimal:
    return Decimal(str(v or "0"))


def _money(v: Decimal) -> str:
    return str(v.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _qty(v: Decimal) -> str:
    return str(v.quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP).normalize())


def _esc(s: object) -> str:
    return html.escape(str(s or ""), quote=True)


def _scheme(vkn: str) -> str:
    """11 haneli → TCKN, aksi halde VKN."""
    return "TCKN" if len((vkn or "").strip()) == 11 else "VKN"


def _tax_subtotal(
    *,
    currency: str,
    taxable: Decimal,
    tax_amount: Decimal,
    scheme_name: str,
    type_code: str,
    percent: Decimal | None = None,
) -> str:
    """Tek bir cac:TaxSubtotal (KDV/ÖTV) üretir. percent None ise (başlık toplamı) atlanır."""
    percent_xml = f"\n        <cbc:Percent>{_money(percent)}</cbc:Percent>" if percent is not None else ""
    return (
        f"""<cac:TaxSubtotal>
        <cbc:TaxableAmount currencyID="{currency}">{_money(taxable)}</cbc:TaxableAmount>
        <cbc:TaxAmount currencyID="{currency}">{_money(tax_amount)}</cbc:TaxAmount>{percent_xml}
        <cac:TaxCategory><cac:TaxScheme><cbc:Name>{_esc(scheme_name)}</cbc:Name>"""
        f"""<cbc:TaxTypeCode>{_esc(type_code)}</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory>
      </cac:TaxSubtotal>"""
    )


@dataclass
class UblParty:
    vkn: str
    name: str
    tax_office: str = ""
    city: str = ""
    district: str = ""
    street: str = ""
    country: str = "Türkiye"
    building_number: str = ""
    postal_zone: str = ""
    phone: str = ""
    email: str = ""


@dataclass
class UblLine:
    name: str
    quantity: Decimal
    unit_code: str  # UBL birim kodu: C62 (adet), KGM, LTR...
    unit_price: Decimal
    vat_rate: Decimal  # yüzde, örn. 20
    discount_rate: Decimal = Decimal("0")  # yüzde, kalem bazında iskonto
    note: str = ""  # kalem açıklaması
    otv_rate: Decimal = Decimal("0")  # ÖTV yüzdesi (matrah üzerinden); KDV matrahına eklenir
    otv_tax_type_code: str = ""  # GİB ÖTV vergi türü kodu (0071/0073/...); otv_rate>0 ise zorunlu
    withholding_tax_code: str = ""  # KDV tevkifat kodu (601/624/...); doluysa KDV'nin bir kısmı tevkif edilir
    withholding_ratio: Decimal = Decimal("0")  # tevkifat oranı kesir olarak (ör. 4/10 → 0.4)


@dataclass
class UblReturnRef:
    """İade faturasında referans verilen orijinal fatura."""
    invoice_id: str
    issue_date: str


@dataclass
class UblInvoice:
    invoice_id: str
    supplier: UblParty
    customer: UblParty
    lines: list[UblLine]
    profile_id: str = "TEMELFATURA"  # TEMELFATURA | TICARIFATURA | EARSIVFATURA
    invoice_type_code: str = "SATIS"  # SATIS | IADE
    currency: str = "TRY"
    exchange_rate: Decimal | None = None  # döviz kuru (currency != TRY için)
    uuid: str = field(default_factory=lambda: str(uuidlib.uuid4()))
    issue_date: str = field(default_factory=lambda: datetime.now().strftime("%Y-%m-%d"))
    issue_time: str = field(default_factory=lambda: datetime.now().strftime("%H:%M:%S"))
    due_date: str = ""  # vade tarihi (opsiyonel)
    notes: list[str] = field(default_factory=list)  # fatura notları
    return_refs: list[UblReturnRef] = field(default_factory=list)  # IADE için orijinal faturalar


def _postal_address(p: UblParty) -> str:
    parts = [f"        <cbc:StreetName>{_esc(p.street or '-')}</cbc:StreetName>"]
    if p.building_number:
        parts.append(f"        <cbc:BuildingNumber>{_esc(p.building_number)}</cbc:BuildingNumber>")
    parts.append(f"        <cbc:CitySubdivisionName>{_esc(p.district or '-')}</cbc:CitySubdivisionName>")
    parts.append(f"        <cbc:CityName>{_esc(p.city or '-')}</cbc:CityName>")
    if p.postal_zone:
        parts.append(f"        <cbc:PostalZone>{_esc(p.postal_zone)}</cbc:PostalZone>")
    parts.append(f"        <cac:Country><cbc:Name>{_esc(p.country)}</cbc:Name></cac:Country>")
    return "\n".join(parts)


def _contact(p: UblParty) -> str:
    if not (p.phone or p.email):
        return ""
    rows = []
    if p.phone:
        rows.append(f"        <cbc:Telephone>{_esc(p.phone)}</cbc:Telephone>")
    if p.email:
        rows.append(f"        <cbc:ElectronicMail>{_esc(p.email)}</cbc:ElectronicMail>")
    return "\n      <cac:Contact>\n" + "\n".join(rows) + "\n      </cac:Contact>"


def _party_xml(tag: str, p: UblParty) -> str:
    return f"""<cac:{tag}>
    <cac:Party>
      <cbc:WebsiteURI/>
      <cac:PartyIdentification><cbc:ID schemeID="{_scheme(p.vkn)}">{_esc(p.vkn)}</cbc:ID></cac:PartyIdentification>
      <cac:PartyName><cbc:Name>{_esc(p.name)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
{_postal_address(p)}
      </cac:PostalAddress>
      <cac:PartyTaxScheme><cac:TaxScheme><cbc:Name>{_esc(p.tax_office or '-')}</cbc:Name></cac:TaxScheme></cac:PartyTaxScheme>{_contact(p)}
    </cac:Party>
  </cac:{tag}>"""


def build_invoice_ubl(inv: UblInvoice) -> str:
    cur = inv.currency
    line_total = Decimal("0")       # ÖTV/KDV hariç net (mal-hizmet) toplamı
    kdv_total = Decimal("0")        # toplam KDV
    otv_total = Decimal("0")        # toplam ÖTV
    tax_grand_total = Decimal("0")  # tüm vergiler (ÖTV + KDV)
    # ÖTV kod bazında başlık kırılımı: kod -> [matrah (ÖTV hariç net), ÖTV tutarı]
    otv_by_code: dict[str, list[Decimal]] = {}
    # #10 — KDV oran bazında başlık kırılımı: oran -> [matrah (ÖTV dahil), KDV tutarı]
    kdv_by_rate: dict[Decimal, list[Decimal]] = {}
    # Tevkifat kod bazında: kod -> [matrah (KDV tutarı), tevkif edilen, yüzde]
    wht_by_code: dict[str, list[Decimal]] = {}
    wht_total = Decimal("0")  # toplam tevkif edilen KDV
    lines_xml: list[str] = []

    for idx, ln in enumerate(inv.lines, start=1):
        qty = _d(ln.quantity)
        price = _d(ln.unit_price)
        gross = (qty * price).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        disc_rate = _d(ln.discount_rate)
        discount = (gross * disc_rate / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        ext = gross - discount
        rate = _d(ln.vat_rate)
        otv_rate = _d(ln.otv_rate)
        otv_amount = (ext * otv_rate / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        kdv_base = ext + otv_amount  # KDV matrahı ÖTV'yi içerir
        kdv_amount = (kdv_base * rate / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        line_tax = otv_amount + kdv_amount

        line_total += ext
        kdv_total += kdv_amount
        otv_total += otv_amount
        tax_grand_total += line_tax
        kdv_bucket = kdv_by_rate.setdefault(rate, [Decimal("0"), Decimal("0")])
        kdv_bucket[0] += kdv_base
        kdv_bucket[1] += kdv_amount

        # KDV tevkifatı: kodlu satırda KDV'nin bir kısmı tevkif edilir (matrah = KDV tutarı).
        wht_ratio = _d(ln.withholding_ratio)
        wht_code = (ln.withholding_tax_code or "").strip()
        if wht_code and wht_ratio > 0 and kdv_amount > 0:
            withheld = (kdv_amount * wht_ratio).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            wht_total += withheld
            bucket = wht_by_code.setdefault(wht_code, [Decimal("0"), Decimal("0"), (wht_ratio * Decimal("100"))])
            bucket[0] += kdv_amount
            bucket[1] += withheld

        note_xml = f"\n    <cbc:Note>{_esc(ln.note)}</cbc:Note>" if ln.note else ""
        allowance_xml = ""
        if discount > 0:
            allowance_xml = f"""
    <cac:AllowanceCharge>
      <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
      <cbc:MultiplierFactorNumeric>{_money(disc_rate / Decimal('100'))}</cbc:MultiplierFactorNumeric>
      <cbc:Amount currencyID="{cur}">{_money(discount)}</cbc:Amount>
      <cbc:BaseAmount currencyID="{cur}">{_money(gross)}</cbc:BaseAmount>
    </cac:AllowanceCharge>"""

        # Kalem vergileri: ÖTV (varsa) matrah üzerinden, ardından KDV (ÖTV dahil matrah üzerinden).
        subtotals = ""
        if otv_amount > 0:
            otv_code = (ln.otv_tax_type_code or "").strip()
            subtotals += "\n      " + _tax_subtotal(
                currency=cur, taxable=ext, tax_amount=otv_amount,
                scheme_name="ÖTV", type_code=otv_code, percent=otv_rate,
            )
            bucket = otv_by_code.setdefault(otv_code, [Decimal("0"), Decimal("0")])
            bucket[0] += ext
            bucket[1] += otv_amount
        subtotals += "\n      " + _tax_subtotal(
            currency=cur, taxable=kdv_base, tax_amount=kdv_amount,
            scheme_name="KDV", type_code="0015", percent=rate,
        )

        lines_xml.append(
            f"""<cac:InvoiceLine>
    <cbc:ID>{idx}</cbc:ID>{note_xml}
    <cbc:InvoicedQuantity unitCode="{_esc(ln.unit_code)}">{_qty(qty)}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="{cur}">{_money(ext)}</cbc:LineExtensionAmount>{allowance_xml}
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="{cur}">{_money(line_tax)}</cbc:TaxAmount>{subtotals}
    </cac:TaxTotal>
    <cac:Item><cbc:Name>{_esc(ln.name)}</cbc:Name></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="{cur}">{_money(price)}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>"""
        )

    # Tevkifat: KDV-dahil toplam değişmez; ödenecek tutar tevkif edilen KDV kadar düşer.
    tax_inclusive = line_total + tax_grand_total
    payable = tax_inclusive - wht_total

    # KDV tevkifatı başlık bloğu (WithholdingTaxTotal) — her tevkifat kodu için ayrı subtotal.
    withholding_xml = ""
    if wht_total > 0:
        wht_subs = ""
        for code, (taxable, amt, percent) in wht_by_code.items():
            wht_subs += "\n    " + _tax_subtotal(
                currency=cur, taxable=taxable, tax_amount=amt,
                scheme_name="KDV Tevkifatı", type_code=code, percent=percent,
            )
        withholding_xml = (
            f"""
  <cac:WithholdingTaxTotal>
    <cbc:TaxAmount currencyID="{cur}">{_money(wht_total)}</cbc:TaxAmount>{wht_subs}
  </cac:WithholdingTaxTotal>"""
        )

    # Başlık vergi kırılımı: her ÖTV kodu için ayrı TaxSubtotal + KDV her oran için ayrı (#10).
    header_subs = ""
    for code, (taxable, amt) in otv_by_code.items():
        header_subs += "\n    " + _tax_subtotal(
            currency=cur, taxable=taxable, tax_amount=amt, scheme_name="ÖTV", type_code=code,
        )
    for rate in sorted(kdv_by_rate, reverse=True):
        taxable, amt = kdv_by_rate[rate]
        header_subs += "\n    " + _tax_subtotal(
            currency=cur, taxable=taxable, tax_amount=amt, scheme_name="KDV", type_code="0015", percent=rate,
        )
    header_taxtotal_xml = (
        f"""<cac:TaxTotal>
    <cbc:TaxAmount currencyID="{cur}">{_money(tax_grand_total)}</cbc:TaxAmount>{header_subs}
  </cac:TaxTotal>"""
    )

    notes_xml = "".join(f"\n  <cbc:Note>{_esc(n)}</cbc:Note>" for n in inv.notes if n)

    # Vade tarihi UBL-TR'de PaymentMeans altında taşınır (header'da cbc:DueDate geçersiz).
    payment_means_xml = ""
    if inv.due_date:
        payment_means_xml = f"""
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>1</cbc:PaymentMeansCode>
    <cbc:PaymentDueDate>{_esc(inv.due_date)}</cbc:PaymentDueDate>
  </cac:PaymentMeans>"""

    # İade faturası: orijinal faturalara BillingReference (Signature'dan önce gelir).
    billing_xml = "".join(
        f"""
  <cac:BillingReference>
    <cac:InvoiceDocumentReference>
      <cbc:ID>{_esc(r.invoice_id)}</cbc:ID>
      <cbc:IssueDate>{_esc(r.issue_date)}</cbc:IssueDate>
      <cbc:DocumentTypeCode>IADE</cbc:DocumentTypeCode>
    </cac:InvoiceDocumentReference>
  </cac:BillingReference>"""
        for r in inv.return_refs
    )

    exchange_xml = ""
    if cur != "TRY" and inv.exchange_rate:
        exchange_xml = f"""
  <cac:PricingExchangeRate>
    <cbc:SourceCurrencyCode>{cur}</cbc:SourceCurrencyCode>
    <cbc:TargetCurrencyCode>TRY</cbc:TargetCurrencyCode>
    <cbc:CalculationRate>{_money(_d(inv.exchange_rate))}</cbc:CalculationRate>
    <cbc:Date>{_esc(inv.issue_date)}</cbc:Date>
  </cac:PricingExchangeRate>"""

    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">
  <ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent/></ext:UBLExtension></ext:UBLExtensions>
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>TR1.2</cbc:CustomizationID>
  <cbc:ProfileID>{_esc(inv.profile_id)}</cbc:ProfileID>
  <cbc:ID>{_esc(inv.invoice_id)}</cbc:ID>
  <cbc:CopyIndicator>false</cbc:CopyIndicator>
  <cbc:UUID>{_esc(inv.uuid)}</cbc:UUID>
  <cbc:IssueDate>{_esc(inv.issue_date)}</cbc:IssueDate>
  <cbc:IssueTime>{_esc(inv.issue_time)}</cbc:IssueTime>
  <cbc:InvoiceTypeCode>{_esc(inv.invoice_type_code)}</cbc:InvoiceTypeCode>{notes_xml}
  <cbc:DocumentCurrencyCode>{cur}</cbc:DocumentCurrencyCode>
  <cbc:LineCountNumeric>{len(inv.lines)}</cbc:LineCountNumeric>{billing_xml}
  <cac:Signature>
    <cbc:ID schemeID="VKN_TCKN">{_esc(inv.supplier.vkn)}</cbc:ID>
    <cac:SignatoryParty>
      <cac:PartyIdentification><cbc:ID schemeID="{_scheme(inv.supplier.vkn)}">{_esc(inv.supplier.vkn)}</cbc:ID></cac:PartyIdentification>
      <cac:PartyName><cbc:Name>{_esc(inv.supplier.name)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
{_postal_address(inv.supplier)}
      </cac:PostalAddress>
    </cac:SignatoryParty>
    <cac:DigitalSignatureAttachment><cac:ExternalReference><cbc:URI>#Signature</cbc:URI></cac:ExternalReference></cac:DigitalSignatureAttachment>
  </cac:Signature>
  {_party_xml('AccountingSupplierParty', inv.supplier)}
  {_party_xml('AccountingCustomerParty', inv.customer)}{payment_means_xml}{exchange_xml}
  {header_taxtotal_xml}{withholding_xml}
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="{cur}">{_money(line_total)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="{cur}">{_money(line_total)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="{cur}">{_money(tax_inclusive)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="{cur}">{_money(payable)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  {chr(10).join('  ' + x for x in lines_xml)}
</Invoice>"""
