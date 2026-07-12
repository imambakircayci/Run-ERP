"""Gelen e-Fatura UBL-TR XML'inden başlık + kalem ayrıştırma.

NES gelen fatura JSON'u kalem vermez; kalemler yalnızca UBL XML'inde bulunur
(`/einvoice/v1/incoming/invoices/{uuid}/xml`). Bu modül XML'i satınalma
eşleştirmesi için yapısal hâle getirir. Para alanları string olarak korunur;
Decimal'e çevirme kararı eşleştirme servisine bırakılır.
"""

from __future__ import annotations

from typing import Any
from xml.etree import ElementTree as ET

_NS = {
    "inv": "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
    "cac": "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
    "cbc": "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
}


def _text(el: ET.Element | None, path: str) -> str:
    if el is None:
        return ""
    node = el.find(path, _NS)
    return (node.text or "").strip() if node is not None and node.text else ""


def _attr(el: ET.Element | None, path: str, attr: str) -> str:
    if el is None:
        return ""
    node = el.find(path, _NS)
    return (node.get(attr) or "").strip() if node is not None else ""


def _parse_line(ln: ET.Element, idx: int) -> dict[str, Any]:
    item = ln.find("cac:Item", _NS)
    # KDV alt toplamı (varsa) — TaxScheme adı KDV olan ilk subtotal
    vat_percent = ""
    vat_amount = ""
    for sub in ln.findall("cac:TaxTotal/cac:TaxSubtotal", _NS):
        name = _text(sub, "cac:TaxCategory/cac:TaxScheme/cbc:Name").upper()
        type_code = _text(sub, "cac:TaxCategory/cac:TaxScheme/cbc:TaxTypeCode")
        if "KDV" in name or type_code == "0015" or not vat_percent:
            vat_percent = _text(sub, "cbc:Percent")
            vat_amount = _text(sub, "cbc:TaxAmount")
            if "KDV" in name or type_code == "0015":
                break
    # İskonto (AllowanceCharge, ChargeIndicator=false)
    discount_amount = ""
    for ac in ln.findall("cac:AllowanceCharge", _NS):
        if _text(ac, "cbc:ChargeIndicator").lower() == "false":
            discount_amount = _text(ac, "cbc:Amount")
            break
    return {
        "line_no": _text(ln, "cbc:ID") or str(idx),
        "name": _text(item, "cbc:Name") if item is not None else "",
        "note": _text(ln, "cbc:Note"),
        "quantity": _text(ln, "cbc:InvoicedQuantity"),
        "unit_code": _attr(ln, "cbc:InvoicedQuantity", "unitCode"),
        "unit_price": _text(ln, "cac:Price/cbc:PriceAmount"),
        "line_amount": _text(ln, "cbc:LineExtensionAmount"),  # iskonto sonrası net
        "discount_amount": discount_amount,
        "vat_percent": vat_percent,
        "vat_amount": vat_amount,
        # Tedarikçinin XML'e gömdüğü ürün kodları (varsa otomatik eşleştirmede kullanılır)
        "seller_item_code": _text(item, "cac:SellersItemIdentification/cbc:ID") if item is not None else "",
        "buyer_item_code": _text(item, "cac:BuyersItemIdentification/cbc:ID") if item is not None else "",
    }


def parse_incoming_ubl(xml: str) -> dict[str, Any]:
    """UBL-TR fatura XML'ini {header, lines} sözlüğüne çevirir."""
    root = ET.fromstring(xml.encode("utf-8") if isinstance(xml, str) else xml)
    supplier = root.find("cac:AccountingSupplierParty/cac:Party", _NS)
    customer = root.find("cac:AccountingCustomerParty/cac:Party", _NS)
    lmt = root.find("cac:LegalMonetaryTotal", _NS)
    exchange = _text(root, "cac:PricingExchangeRate/cbc:CalculationRate")

    header = {
        "uuid": _text(root, "cbc:UUID"),  # ETTN
        "invoice_no": _text(root, "cbc:ID"),
        "profile_id": _text(root, "cbc:ProfileID"),
        "invoice_type_code": _text(root, "cbc:InvoiceTypeCode"),
        "issue_date": _text(root, "cbc:IssueDate"),
        "currency": _text(root, "cbc:DocumentCurrencyCode") or "TRY",
        "exchange_rate": exchange,
        "supplier_name": _text(supplier, "cac:PartyName/cbc:Name"),
        "supplier_vkn": _text(supplier, "cac:PartyIdentification/cbc:ID"),
        "customer_name": _text(customer, "cac:PartyName/cbc:Name"),
        "customer_vkn": _text(customer, "cac:PartyIdentification/cbc:ID"),
        "line_extension_amount": _text(lmt, "cbc:LineExtensionAmount"),
        "tax_exclusive_amount": _text(lmt, "cbc:TaxExclusiveAmount"),
        "tax_inclusive_amount": _text(lmt, "cbc:TaxInclusiveAmount"),
        "payable_amount": _text(lmt, "cbc:PayableAmount"),
        "tax_total_amount": _text(root, "cac:TaxTotal/cbc:TaxAmount"),
    }
    lines = [_parse_line(ln, i) for i, ln in enumerate(root.findall(".//cac:InvoiceLine", _NS), start=1)]
    return {"header": header, "lines": lines}
