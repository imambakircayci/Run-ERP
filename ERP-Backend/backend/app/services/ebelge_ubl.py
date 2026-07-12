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
    line_total = Decimal("0")
    tax_total = Decimal("0")
    lines_xml: list[str] = []

    for idx, ln in enumerate(inv.lines, start=1):
        qty = _d(ln.quantity)
        price = _d(ln.unit_price)
        gross = (qty * price).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        disc_rate = _d(ln.discount_rate)
        discount = (gross * disc_rate / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        ext = gross - discount
        rate = _d(ln.vat_rate)
        line_tax = (ext * rate / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        line_total += ext
        tax_total += line_tax

        note_xml = f"\n    <cbc:Note>{_esc(ln.note)}</cbc:Note>" if ln.note else ""
        allowance_xml = ""
        if discount > 0:
            allowance_xml = f"""
    <cac:AllowanceCharge>
      <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
      <cbc:MultiplierFactorNumeric>{_money(disc_rate / Decimal('100'))}</cbc:MultiplierFactorNumeric>
      <cbc:Amount currencyID="{inv.currency}">{_money(discount)}</cbc:Amount>
      <cbc:BaseAmount currencyID="{inv.currency}">{_money(gross)}</cbc:BaseAmount>
    </cac:AllowanceCharge>"""

        lines_xml.append(
            f"""<cac:InvoiceLine>
    <cbc:ID>{idx}</cbc:ID>{note_xml}
    <cbc:InvoicedQuantity unitCode="{_esc(ln.unit_code)}">{_qty(qty)}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="{inv.currency}">{_money(ext)}</cbc:LineExtensionAmount>{allowance_xml}
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="{inv.currency}">{_money(line_tax)}</cbc:TaxAmount>
      <cac:TaxSubtotal>
        <cbc:TaxableAmount currencyID="{inv.currency}">{_money(ext)}</cbc:TaxableAmount>
        <cbc:TaxAmount currencyID="{inv.currency}">{_money(line_tax)}</cbc:TaxAmount>
        <cbc:Percent>{_money(rate)}</cbc:Percent>
        <cac:TaxCategory><cac:TaxScheme><cbc:Name>KDV</cbc:Name><cbc:TaxTypeCode>0015</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory>
      </cac:TaxSubtotal>
    </cac:TaxTotal>
    <cac:Item><cbc:Name>{_esc(ln.name)}</cbc:Name></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="{inv.currency}">{_money(price)}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>"""
        )

    payable = line_total + tax_total
    cur = inv.currency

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
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="{cur}">{_money(tax_total)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="{cur}">{_money(line_total)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="{cur}">{_money(tax_total)}</cbc:TaxAmount>
      <cac:TaxCategory><cac:TaxScheme><cbc:Name>KDV</cbc:Name><cbc:TaxTypeCode>0015</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="{cur}">{_money(line_total)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="{cur}">{_money(line_total)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="{cur}">{_money(payable)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="{cur}">{_money(payable)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  {chr(10).join('  ' + x for x in lines_xml)}
</Invoice>"""
