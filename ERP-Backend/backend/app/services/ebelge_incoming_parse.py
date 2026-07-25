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


def _parse_party(party: ET.Element | None) -> dict[str, Any]:
    """UBL Party → cari kartı alanları (satıcı otomatik oluşturma ön-dolgusu için).

    UBL-TR'de adres/iletişim alanlarının ÇOĞU OPSİYONELDİR: gerçek gelen
    faturalarda çoğu zaman yalnızca il + ilçe + vergi dairesi bulunur; sokak,
    kapı no, posta kodu ve Contact bloğu hiç gelmeyebilir. Bu yüzden burada
    hiçbir alan zorunlu tutulmaz — eksikleri kullanıcı onay ekranında tamamlar.
    """
    if party is None:
        return {}
    addr = party.find("cac:PostalAddress", _NS)
    contact = party.find("cac:Contact", _NS)
    return {
        "vkn": _text(party, "cac:PartyIdentification/cbc:ID"),
        "vkn_scheme": _attr(party, "cac:PartyIdentification/cbc:ID", "schemeID"),  # VKN | TCKN
        "name": _text(party, "cac:PartyName/cbc:Name"),
        "first_name": _text(party, "cac:Person/cbc:FirstName"),
        "last_name": _text(party, "cac:Person/cbc:FamilyName"),
        "tax_office": _text(party, "cac:PartyTaxScheme/cac:TaxScheme/cbc:Name"),
        "website": _text(party, "cbc:WebsiteURI"),
        "city": _text(addr, "cbc:CityName"),
        "district": _text(addr, "cbc:CitySubdivisionName"),
        "street": _text(addr, "cbc:StreetName"),
        "building_number": _text(addr, "cbc:BuildingNumber"),
        "postal_zone": _text(addr, "cbc:PostalZone"),
        "country": _text(addr, "cac:Country/cbc:Name"),
        "phone": _text(contact, "cbc:Telephone"),
        "fax": _text(contact, "cbc:Telefax"),
        "email": _text(contact, "cbc:ElectronicMail"),
    }


def parse_incoming_ubl(xml: str) -> dict[str, Any]:
    """UBL-TR fatura XML'ini {header, supplier, lines} sözlüğüne çevirir."""
    root = ET.fromstring(xml.encode("utf-8") if isinstance(xml, str) else xml)
    supplier = root.find("cac:AccountingSupplierParty/cac:Party", _NS)
    customer = root.find("cac:AccountingCustomerParty/cac:Party", _NS)
    lmt = root.find("cac:LegalMonetaryTotal", _NS)
    wht = root.find("cac:WithholdingTaxTotal", _NS)
    exchange = _text(root, "cac:PricingExchangeRate/cbc:CalculationRate")

    header = {
        # ETTN — eşleştirme kaydının ANAHTARI. KÜÇÜK HARFE ÇEVRİLİR: gönderenin
        # sistemi ETTN'yi büyük harf yazabiliyor (ör. MotoERP), NES'in liste
        # yanıtındaki `id` ise hep küçük harf. Normalize edilmezse aynı belge iki
        # farklı anahtara düşer → eşleşmiş fatura kuyrukta "Eşleşmemiş" görünür.
        "uuid": _text(root, "cbc:UUID").lower(),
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
        # KDV TEVKİFATI: UBL-TR'de ayrı bir blokta gelir ve ödenecek tutarı düşürür
        # (PayableAmount = TaxInclusiveAmount − WithholdingTaxTotal). Okunmazsa
        # cariye tevkifat dahil FAZLA borç yazılır. Türkiye'de temizlik/güvenlik/
        # danışmanlık/işgücü hizmetlerinde çok yaygındır.
        "withholding_amount": _text(wht, "cbc:TaxAmount"),
        "withholding_percent": _text(wht, "cac:TaxSubtotal/cbc:Percent"),
        "withholding_code": _text(wht, "cac:TaxSubtotal/cac:TaxCategory/cac:TaxScheme/cbc:TaxTypeCode"),
        "withholding_name": _text(wht, "cac:TaxSubtotal/cac:TaxCategory/cac:TaxScheme/cbc:Name"),
        "has_withholding": bool(_text(wht, "cbc:TaxAmount")),
    }
    lines = [_parse_line(ln, i) for i, ln in enumerate(root.findall(".//cac:InvoiceLine", _NS), start=1)]
    return {"header": header, "supplier": _parse_party(supplier), "lines": lines}
