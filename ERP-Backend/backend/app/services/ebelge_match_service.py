"""Gelen e-fatura ↔ satınalma eşleştirme kayıtlarının okunması/yazılması.

Eşleştirme orkestrasyonu (mutabakat / oluşturma / ters işlem) sonraki fazda bu
modüle eklenecek. Şimdilik kayıt okuma + durum haritası.
"""

from __future__ import annotations

import re
import uuid as uuidlib
from datetime import date as date_cls, datetime
from decimal import Decimal, InvalidOperation
from difflib import SequenceMatcher
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ERPException
from app.core.procurement_constants import PURCHASE_HEADER_RETURN_KINDS
from app.models.ebelge_incoming_match import (
    EBelgeIncomingMatch,
    MATCH_STATUS_CREATED,
    MATCH_STATUS_DIRECT_ACCEPTED,
    MATCH_STATUS_IGNORED,
    MATCH_STATUS_MATCHED,
)
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.unit_of_measure import UnitOfMeasure
from app.models.partner import Partner
from app.models.procurement.purchase_receipt_header import PurchaseReceiptHeader
from app.models.procurement.purchase_receipt_line import PurchaseReceiptLine
from app.schemas.procurement import (
    PurchaseReceiptCreate,
    PurchaseReceiptLineCreate,
    PurchaseReturnCreate,
    PurchaseReturnLineCreate,
    RegisterSupplierPurchaseInvoice,
    RegisterSupplierPurchaseInvoiceLine,
)
from app.services.ebelge_sales_service import _first_address, partner_display_name
from app.services.partner_code_setting_service import PartnerCodeSettingService


def _to_dict(m: EBelgeIncomingMatch) -> dict[str, Any]:
    return {
        "incoming_uuid": m.incoming_uuid,
        "invoice_no": m.invoice_no,
        "supplier_vkn": m.supplier_vkn,
        "supplier_name": m.supplier_name,
        "issue_date": m.issue_date.isoformat() if m.issue_date else None,
        "currency": m.currency,
        "payable_amount": str(m.payable_amount) if m.payable_amount is not None else None,
        "status": m.status,
        "partner_id": str(m.partner_id) if m.partner_id else None,
        "receipt_group_id": str(m.receipt_group_id) if m.receipt_group_id else None,
        "primary_receipt_id": str(m.primary_receipt_id) if m.primary_receipt_id else None,
        "created_at": m.created_at.isoformat() if m.created_at else None,
    }


async def list_matches(session: AsyncSession) -> list[dict[str, Any]]:
    rows = (
        await session.execute(
            select(EBelgeIncomingMatch).order_by(EBelgeIncomingMatch.created_at.desc())
        )
    ).scalars().all()
    return [_to_dict(m) for m in rows]


async def get_match(session: AsyncSession, incoming_uuid: str) -> EBelgeIncomingMatch | None:
    """ETTN büyük/küçük harf duyarsız aranır — kayıtlar küçük harfle tutulur,
    ama eski satırlar büyük harf kalmış olabilir (bkz. parse_incoming_ubl)."""
    key = (incoming_uuid or "").strip().lower()
    return (
        await session.execute(
            select(EBelgeIncomingMatch).where(func.lower(EBelgeIncomingMatch.incoming_uuid) == key)
        )
    ).scalar_one_or_none()


# ───────────────────────── Otomatik satır eşleştirme (saf/test edilebilir) ─────────────────────────

_MATCH_THRESHOLD = 0.45
_PRICE_TOL = Decimal("0.02")  # %2 fiyat toleransı
# İsim benzerliği bu eşiğin altındaysa eşleşme KABUL EDİLMEZ.
# Neden: skor = 0.5*isim + 0.2*miktar + 0.3*fiyat. İsim 0 olsa bile miktar+fiyat
# tutarsa 0.20+0.30 = 0.50 ≥ 0.45 → adı TAMAMEN alakasız iki kalem otomatik eşleşir
# ve yanlış ürün faturalanırdı. Ürün kodu birebir tutuyorsa isim zaten 1.0 olur.
_MIN_NAME_SIM = 0.20


def _num(v: Any) -> Decimal:
    try:
        return Decimal(str(v).replace(",", ".")) if v not in (None, "") else Decimal("0")
    except (InvalidOperation, ValueError):
        return Decimal("0")


def _norm_name(s: str) -> str:
    s = (s or "")
    trmap = str.maketrans("ÇçĞğIİıÖöŞşÜü", "CcGgIIiOoSsUu")
    s = s.translate(trmap).lower()
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _name_sim(a: str, b: str) -> float:
    na, nb = _norm_name(a), _norm_name(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    ratio = SequenceMatcher(None, na, nb).ratio()
    # token kapsama bonusu (biri diğerini içeriyorsa)
    ta, tb = set(na.split()), set(nb.split())
    overlap = len(ta & tb) / max(1, len(ta | tb))
    return max(ratio, overlap)


def _rel_close(a: Decimal, b: Decimal, tol: Decimal) -> float:
    if a == b:
        return 1.0
    base = max(abs(a), abs(b), Decimal("1"))
    diff = abs(a - b) / base
    if diff <= tol:
        return 1.0
    return float(max(Decimal("0"), Decimal("1") - diff))


def score_pair(inc: dict[str, Any], mak: dict[str, Any]) -> tuple[float, dict[str, Any]]:
    """Bir gelen e-fatura satırı ile bir MAK satırının eşleşme skoru + sapma bayrakları."""
    name = max(
        _name_sim(inc.get("name", ""), mak.get("material_name", "")),
        _name_sim(inc.get("name", ""), mak.get("material_code", "")),
    )
    # tedarikçinin gömdüğü alıcı ürün kodu MAK koduyla birebir ise güçlü sinyal
    if inc.get("buyer_item_code") and inc.get("buyer_item_code") == mak.get("material_code"):
        name = 1.0
    qi, qm = _num(inc.get("quantity")), _num(mak.get("quantity"))
    pi, pm = _num(inc.get("unit_price")), _num(mak.get("unit_price"))
    qty_s = _rel_close(qi, qm, Decimal("0.001"))
    price_s = _rel_close(pi, pm, _PRICE_TOL)
    score = 0.5 * name + 0.2 * qty_s + 0.3 * price_s
    flags = {
        "name_sim": round(name, 3),
        "qty_match": qi == qm,
        "price_match": price_s >= 1.0,
        "qty_incoming": str(qi),
        "qty_mak": str(qm),
        "price_incoming": str(pi),
        "price_mak": str(pm),
    }
    return round(score, 4), flags


def auto_match_lines(
    incoming_lines: list[dict[str, Any]],
    mak_lines: list[dict[str, Any]],
    *,
    threshold: float = _MATCH_THRESHOLD,
) -> list[dict[str, Any]]:
    """Gelen fatura satırlarını MAK satırlarına 1-1 (greedy, en yüksek skor önce) eşler.

    Dönen her öğe: incoming_index, matched(bool), receipt_line_id, score, flags.
    Eşleşmeyen MAK satırları çağıran tarafça 'fazla satır' (ters işlem adayı) olarak ele alınır.
    """
    pairs: list[tuple[float, int, int, dict[str, Any]]] = []
    for i, inc in enumerate(incoming_lines):
        for j, mak in enumerate(mak_lines):
            s, flags = score_pair(inc, mak)
            # Yalnız miktar+fiyat tutuyor diye eşleştirme: isim benzerliği tabanı şart.
            if s >= threshold and flags.get("name_sim", 0.0) >= _MIN_NAME_SIM:
                pairs.append((s, i, j, flags))
    pairs.sort(key=lambda t: t[0], reverse=True)
    used_inc: set[int] = set()
    used_mak: set[int] = set()
    matched: dict[int, tuple[int, float, dict[str, Any]]] = {}
    for s, i, j, flags in pairs:
        if i in used_inc or j in used_mak:
            continue
        used_inc.add(i)
        used_mak.add(j)
        matched[i] = (j, s, flags)
    result: list[dict[str, Any]] = []
    for i, inc in enumerate(incoming_lines):
        if i in matched:
            j, s, flags = matched[i]
            result.append({
                "incoming_index": i,
                "matched": True,
                "mak_index": j,
                "receipt_line_id": mak_lines[j].get("receipt_line_id"),
                "score": s,
                "flags": flags,
            })
        else:
            result.append({"incoming_index": i, "matched": False, "score": 0.0, "flags": {}})
    return result


# ───────────────────────── Aday Mal Kabul (MAK) bulma ─────────────────────────


async def resolve_supplier_partner(session: AsyncSession, vkn: str | None) -> Partner | None:
    if not vkn:
        return None
    return (
        await session.execute(select(Partner).where(Partner.tax_id == vkn.strip()))
    ).scalars().first()


def _partner_label(p: Partner | None) -> str | None:
    if p is None:
        return None
    if p.legal_name:
        return p.legal_name
    full = " ".join(x for x in [p.first_name, p.last_name] if x).strip()
    return full or p.search_name or p.code


async def build_match_view(session: AsyncSession, parsed: dict[str, Any]) -> dict[str, Any]:
    """Parse edilmiş gelen faturadan eşleştirme görünümü: tedarikçi + aday MAK'lar + oto-öneri."""
    header = parsed.get("header", {})
    lines = parsed.get("lines", [])
    partner = await resolve_supplier_partner(session, header.get("supplier_vkn"))
    candidates = await find_candidate_receipts(session, partner.id) if partner else []
    flat_mak: list[dict[str, Any]] = []
    for c in candidates:
        for ln in c["lines"]:
            flat_mak.append({**ln, "receipt_id": c["receipt_id"]})
    suggestion = auto_match_lines(lines, flat_mak)
    existing = await get_match(session, header.get("uuid", ""))
    return {
        "header": header,
        "lines": lines,
        "partner": {
            "found": partner is not None,
            "id": str(partner.id) if partner else None,
            "name": _partner_label(partner),
            "vkn": header.get("supplier_vkn"),
        },
        "candidates": candidates,
        "mak_lines": flat_mak,
        "suggestion": suggestion,
        "scenario": "reconcile" if candidates else "create",
        "already_processed": existing.status if existing else None,
    }


async def build_supplier_prefill(session: AsyncSession, parsed: dict[str, Any]) -> dict[str, Any]:
    """Gelen e-faturadan tedarikçi cari kartı ön-dolgusu üretir.

    Kullanıcı gelen faturayı işlemek istediğinde cari yoksa akış duruyordu
    ("önce tedarikçi carisi oluşturun"). Bu fonksiyon, faturanın UBL'indeki
    satıcı bilgilerinden doğrudan gönderilebilir bir `PartnerCreate` taslağı
    hazırlar; kullanıcı onay ekranında görüp düzeltir.

    PartnerCreate iş kurallarına uyar (schemas/partner.py):
      • ORGANIZATION → legal_name zorunlu, first/last_name GÖNDERİLEMEZ
      • PERSON       → first+last_name zorunlu, legal_name gönderilemez, TCKN 11 hane
      • TCKN (11) ile vergi dairesi BİRLİKTE gönderilemez
    Adres alanları UBL'de çoğu zaman eksiktir; zorunlu alanlar için makul
    varsayılan konur ve `missing` ile kullanıcıya işaretlenir.
    """
    sup = parsed.get("supplier") or {}
    header = parsed.get("header") or {}
    vkn = (sup.get("vkn") or header.get("supplier_vkn") or "").strip()

    existing = await resolve_supplier_partner(session, vkn)
    if existing is not None:
        return {
            "already_exists": True,
            "partner_id": str(existing.id),
            "partner_name": _partner_label(existing),
            "vkn": vkn,
            "suggested": None,
            "missing": [],
        }

    scheme = (sup.get("vkn_scheme") or "").upper()
    first_name = (sup.get("first_name") or "").strip()
    last_name = (sup.get("last_name") or "").strip()
    # 11 hane + şahıs adı varsa PERSON; aksi hâlde (tüzel kişi / şahıs şirketi) ORGANIZATION.
    is_person = (scheme == "TCKN" or len(vkn) == 11) and bool(first_name and last_name)

    name = (sup.get("name") or header.get("supplier_name") or "").strip()
    tax_office = (sup.get("tax_office") or "").strip()
    # TCKN ile vergi dairesi birlikte reddedilir → temizle.
    if len(vkn) == 11:
        tax_office = ""

    country_name = (sup.get("country") or "").strip().lower()
    country = "TR" if (not country_name or country_name.startswith("tür") or country_name.startswith("tur")) else "TR"

    group_code = "YIGD"  # Yurtiçi Grup Dışı — yeni cari formunun da varsayılanı
    preview = await PartnerCodeSettingService(session).preview_next_code(group_code)

    city = (sup.get("city") or "").strip()
    district = (sup.get("district") or "").strip()
    street_parts = [p for p in [(sup.get("street") or "").strip(), (sup.get("building_number") or "").strip()] if p]
    line1 = " ".join(street_parts)

    missing: list[str] = []
    if not city:
        missing.append("city")
    if not district:
        missing.append("district")
    if not line1:
        missing.append("line1")

    suggested: dict[str, Any] = {
        "code": preview.next_partner_code,
        "group_code": group_code,
        "partner_type": "PERSON" if is_person else "ORGANIZATION",
        "country": country,
        "tax_id": vkn,
        "tax_office": tax_office,
        "search_name": name[:128],
        "phone1": (sup.get("phone") or "").strip(),
        "email1": (sup.get("email") or "").strip(),
        "website": (sup.get("website") or "").strip(),
        "roles": {"is_customer": False, "is_supplier": True, "is_personnel": False},
        "address": {
            "label": "Merkez",
            "type": "INVOICE",
            "country": country,
            "city": city,
            "district": district,
            "line1": line1,
            "postal_code": (sup.get("postal_zone") or "").strip(),
            "is_default_invoice": True,
        },
    }
    if is_person:
        suggested["first_name"] = first_name
        suggested["last_name"] = last_name
    else:
        suggested["legal_name"] = name

    return {
        "already_exists": False,
        "partner_id": None,
        "partner_name": None,
        "vkn": vkn,
        "suggested": suggested,
        "missing": missing,
    }


async def find_candidate_receipts(session: AsyncSession, partner_id: uuidlib.UUID) -> list[dict[str, Any]]:
    """Tedarikçinin POSTED + henüz faturalanmamış STANDARD mal kabulleri (kalemleriyle)."""
    stmt = (
        select(PurchaseReceiptHeader)
        .where(
            PurchaseReceiptHeader.partner_id == partner_id,
            PurchaseReceiptHeader.status == "posted",
            PurchaseReceiptHeader.kind == "STANDARD",
            PurchaseReceiptHeader.supplier_purchase_invoice_no.is_(None),
        )
        .options(selectinload(PurchaseReceiptHeader.lines))
        .order_by(PurchaseReceiptHeader.receipt_date.desc())
        .limit(50)
    )
    headers = list((await session.execute(stmt)).scalars().all())
    mat_ids = {ln.material_id for h in headers for ln in h.lines if ln.material_id}
    names: dict[uuidlib.UUID, tuple[str, str]] = {}
    if mat_ids:
        rows = (await session.execute(select(MaterialMaster).where(MaterialMaster.id.in_(mat_ids)))).scalars().all()
        names = {m.id: (m.name, m.material_number) for m in rows}
    out: list[dict[str, Any]] = []
    for h in headers:
        lines = []
        for ln in sorted(h.lines, key=lambda x: x.line_no):
            nm, code = names.get(ln.material_id, ("", ""))
            lines.append({
                "receipt_line_id": str(ln.id),
                "line_no": ln.line_no,
                "material_id": str(ln.material_id) if ln.material_id else None,
                "material_name": nm,
                "material_code": code,
                "quantity": str(ln.quantity),
                "unit_price": str(ln.unit_price),
                "line_amount": str(ln.line_amount),
                "vat_rate_percent": str(ln.vat_rate_percent),
            })
        out.append({
            "receipt_id": str(h.id),
            "document_no": h.document_no,
            "receipt_date": h.receipt_date.isoformat() if h.receipt_date else None,
            "currency": h.currency_code,
            "lines": lines,
        })
    return out


# ───────────────────────── Senaryo B: e-faturadan MAK + SAF oluştur ─────────────────────────


def _parse_date(s: str | None) -> date_cls | None:
    if not s:
        return None
    try:
        return datetime.strptime(s[:10], "%Y-%m-%d").date()
    except (ValueError, TypeError):
        return None


def _guard_withholding(parsed: dict[str, Any]) -> None:
    """KDV tevkifatlı gelen e-faturayı YAZMA yollarında engeller.

    Neden: satınalma/SAF katmanında tevkifat gösterimi YOKTUR (`core/withholding_codes.py`
    yalnızca satış tarafında kullanılır). Tevkifatlı fatura otomatik işlenirse cariye
    BRÜT KDV ile borç yazılır; oysa tedarikçiye ödenecek tutar `PayableAmount`tır
    (tevkifat düşülmüş, kalanı vergi dairesine ödenir).

    Somut örnek (XHF2026000007208): matrah 2.000 + KDV 400 = 2.400; tevkifat 360 (9/10,
    kod 612) → ödenecek 2.040. Guard olmadan cariye 360 ₺ FAZLA borç yazılıyordu.

    Sessizce yanlış tutar yazmaktansa işlemi durdurup kullanıcıyı uyarmak doğrudur.
    Önizleme (read-only) engellenmez; yalnızca stok/cari yazan yollar engellenir.
    """
    h = parsed.get("header") or {}
    if not h.get("has_withholding"):
        return
    raise ERPException(
        status_code=409,
        detail=(
            f"Bu e-fatura KDV TEVKİFATLI ({h.get('withholding_name') or 'KDV Tevkifatı'}, "
            f"kod {h.get('withholding_code') or '—'}, tevkifat tutarı {h.get('withholding_amount') or '?'}). "
            f"Satınalma tarafında tevkifat desteği henüz yok; otomatik işlenseydi cariye tevkifat "
            f"dahil FAZLA borç yazılacaktı (tedarikçiye ödenecek: {h.get('payable_amount') or '?'}). "
            f"Bu faturayı şimdilik elle kaydedin."
        ),
    )


async def apply_create_from_einvoice(
    session: AsyncSession,
    receipt_svc: Any,
    *,
    parsed: dict[str, Any],
    partner_id: uuidlib.UUID | None,
    line_inputs: list[dict[str, Any]],
    user_id: uuidlib.UUID | None,
) -> dict[str, Any]:
    """e-Fatura kalemlerinden mal kabul (stok girişi) + tedarikçi faturası (cari) oluşturur.

    Her satır mode="stock" veya mode="hizmet" olabilir:
    - stock: MAK satırı + SAF satırı (stok hareketi 101)
    - hizmet: sadece SAF cari matrah (stok hareketi yok)

    Tüm satırlar hizmet ise MAK oluşturulmaz, sadece cari fişi (doğrudan kabul) yazılır.
    quantity_override / unit_price_override varsa e-fatura değeri yerine o kullanılır.
    """
    _guard_withholding(parsed)
    header = parsed.get("header", {})
    lines = parsed.get("lines", [])
    inc_uuid = header.get("uuid")
    if not inc_uuid:
        raise ERPException(status_code=400, detail="e-Fatura ETTN bulunamadı.")
    if await get_match(session, inc_uuid) is not None:
        raise ERPException(status_code=409, detail="Bu e-fatura zaten işlenmiş.")

    if partner_id is None:
        partner = await resolve_supplier_partner(session, header.get("supplier_vkn"))
        if partner is None:
            raise ERPException(
                status_code=409,
                detail="Tedarikçi VKN için cari kartı bulunamadı; lütfen önce cari oluşturun veya seçin.",
            )
        partner_id = partner.id

    stock_inputs = [li for li in line_inputs if li.get("mode", "stock") == "stock"]
    hizmet_inputs = [li for li in line_inputs if li.get("mode") == "hizmet"]

    # Tüm satırlar hizmetse → MAK yok, sadece cari fişi (doğrudan kabul)
    if not stock_inputs:
        return await apply_direct_accept(
            session, parsed=parsed, partner_id=partner_id, note="Tümü hizmet — otomatik cari fişi", user_id=user_id,
        )

    # Malzeme → UOM çözümle (sadece stok satırlar için)
    mat_ids = [li["material_id"] for li in stock_inputs if li.get("material_id")]
    mats = {
        m.id: m
        for m in (await session.execute(select(MaterialMaster).where(MaterialMaster.id.in_(mat_ids)))).scalars().all()
    }

    issue = _parse_date(header.get("issue_date")) or date_cls.today()
    currency = (header.get("currency") or "TRY").upper()

    def _resolve_qty_price(li: dict[str, Any], inc: dict[str, Any]) -> tuple[Decimal, Decimal, Decimal]:
        qty = _num(li.get("quantity_override")) if li.get("quantity_override") is not None else (_num(inc.get("quantity")) or Decimal("1"))
        price = _num(li.get("unit_price_override")) if li.get("unit_price_override") is not None else _num(inc.get("unit_price"))
        amount = qty * price
        return qty, price, amount

    rc_lines: list[PurchaseReceiptLineCreate] = []
    line_map: list[dict[str, Any]] = []
    for li in stock_inputs:
        idx = li["incoming_index"]
        if idx < 0 or idx >= len(lines):
            raise ERPException(status_code=400, detail="Geçersiz kalem indeksi.")
        inc = lines[idx]
        mat = mats.get(li["material_id"])
        if mat is None:
            raise ERPException(status_code=400, detail="Stok satırı için malzeme seçilmeli.")
        if not li.get("warehouse_id"):
            raise ERPException(status_code=400, detail="Stok satırı için depo seçilmeli.")
        uom = mat.purchase_unit_of_measure_id or mat.base_unit_of_measure_id
        qty, price, amount = _resolve_qty_price(li, inc)
        rc_lines.append(
            PurchaseReceiptLineCreate(
                material_id=mat.id,
                unit_of_measure_id=uom,
                quantity=qty,
                unit_price=price,
                line_amount=amount,
                vat_rate_percent=_num(inc.get("vat_percent")),
                warehouse_id=li["warehouse_id"],
            )
        )
        line_map.append({"incoming_index": idx, "material_id": str(mat.id), "mode": "stock"})

    create = PurchaseReceiptCreate(
        partner_id=partner_id,
        receipt_date=issue,
        reference_no=(header.get("invoice_no") or None),
        currency_code=currency,
        lines=rc_lines,
    )
    mak = await receipt_svc.create_and_post(create, user_id=user_id)

    mak_full = await receipt_svc.get(mak.id)
    sorted_lines = sorted(mak_full.lines, key=lambda x: x.line_no)
    reg_lines: list[RegisterSupplierPurchaseInvoiceLine] = []
    for rcl, li in zip(sorted_lines, stock_inputs):
        inc = lines[li["incoming_index"]]
        qty, price, amount = _resolve_qty_price(li, inc)
        if amount <= 0:
            amount = (qty * price) if (qty * price) > 0 else Decimal("0.01")
        reg_lines.append(
            RegisterSupplierPurchaseInvoiceLine(
                receipt_line_id=rcl.id,
                unit_price=price,
                line_amount=amount,
                vat_rate_percent=_num(inc.get("vat_percent")),
            )
        )

    # Hizmet satırları → stoksuz cari matrah
    for li in hizmet_inputs:
        idx = li["incoming_index"]
        if idx < 0 or idx >= len(lines):
            raise ERPException(status_code=400, detail="Geçersiz kalem indeksi.")
        inc = lines[idx]
        qty, price, amount = _resolve_qty_price(li, inc)
        if amount <= 0:
            continue
        reg_lines.append(
            RegisterSupplierPurchaseInvoiceLine(
                receipt_line_id=None,
                unit_price=price,
                line_amount=amount,
                vat_rate_percent=_num(inc.get("vat_percent")),
            )
        )
        line_map.append({"incoming_index": idx, "mode": "hizmet"})

    body = RegisterSupplierPurchaseInvoice(
        supplier_purchase_invoice_no=(header.get("invoice_no") or inc_uuid[:16]),
        invoice_date=issue,
        supplier_invoice_doc_kind="E_INVOICE",
        lines=reg_lines,
    )
    await receipt_svc.register_supplier_purchase_invoice(mak.id, body, user_id=user_id, allow_orderless=True)

    match = EBelgeIncomingMatch(
        incoming_uuid=inc_uuid,
        invoice_no=header.get("invoice_no"),
        supplier_vkn=header.get("supplier_vkn"),
        supplier_name=header.get("supplier_name"),
        issue_date=issue,
        currency=currency,
        payable_amount=_num(header.get("payable_amount")) or None,
        status=MATCH_STATUS_CREATED,
        partner_id=partner_id,
        primary_receipt_id=mak.id,
        line_map=line_map,
        created_by=user_id,
    )
    session.add(match)
    await session.flush()
    return {"ok": True, "scenario": "create", "receipt_id": str(mak.id), "document_no": mak.document_no}


# ───────────────────────── Senaryo A: mevcut MAK'ı e-faturaya göre faturala ─────────────────────────


async def apply_reconcile_from_einvoice(
    session: AsyncSession,
    receipt_svc: Any,
    *,
    parsed: dict[str, Any],
    receipt_id: uuidlib.UUID,
    matches: list[dict[str, Any]],
    extra_lines: list[dict[str, Any]] | None = None,
    user_id: uuidlib.UUID | None,
) -> dict[str, Any]:
    """Faturalanmamış mal kabulü gelen e-fatura değerleriyle SAF olarak kaydeder.

    Kısmi eşleşmeye izin verir:
    - Eşleşen satırlar → e-fatura birim fiyat/KDV ile SAF kaydı
    - Eşleşmeyen MAK satırları → otomatik ters kayıt (stok 122 + cari ters SAFI)
    - Extra e-fatura satırları → satır bazında stok (ek MAK+SAF) veya hizmet (cari matrah)
    """
    _guard_withholding(parsed)
    header = parsed.get("header", {})
    lines = parsed.get("lines", [])
    inc_uuid = header.get("uuid")
    if not inc_uuid:
        raise ERPException(status_code=400, detail="e-Fatura ETTN bulunamadı.")
    if await get_match(session, inc_uuid) is not None:
        raise ERPException(status_code=409, detail="Bu e-fatura zaten işlenmiş.")

    mak = await receipt_svc.get(receipt_id)
    if mak is None:
        raise ERPException(status_code=404, detail="Mal kabul bulunamadı.")
    if (mak.supplier_purchase_invoice_no or "").strip():
        raise ERPException(status_code=409, detail="Bu mal kabul zaten faturalanmış.")

    mak_line_ids = {ln.id for ln in mak.lines}
    matched_ids = {m["receipt_line_id"] for m in matches}
    if not matched_ids.issubset(mak_line_ids):
        raise ERPException(status_code=400, detail="Eşleşen satırlardan biri bu mal kabule ait değil.")
    if not matches:
        raise ERPException(status_code=400, detail="En az bir eşleşme gereklidir.")

    issue = _parse_date(header.get("issue_date")) or date_cls.today()
    currency = (header.get("currency") or "TRY").upper()
    extra_lines = extra_lines or []
    line_map: list[dict[str, Any]] = []
    result: dict[str, Any] = {"ok": True, "scenario": "reconcile", "receipt_id": str(receipt_id)}

    # ── 1. Eşleşmeyen MAK satırları → ters kayıt (iade) ──
    unmatched_mak = [ln for ln in mak.lines if ln.id not in matched_ids]
    if unmatched_mak:
        base_no = (header.get("invoice_no") or inc_uuid)[:54]
        ret_body = PurchaseReturnCreate(
            source_purchase_receipt_id=receipt_id,
            receipt_date=date_cls.today(),
            invoice_date=issue,
            supplier_purchase_invoice_no=f"MTB-{base_no}"[:64],
            supplier_invoice_doc_kind="INVOICE_RETURN",
            lines=[
                PurchaseReturnLineCreate(source_purchase_receipt_line_id=ln.id, quantity=ln.quantity)
                for ln in unmatched_mak
            ],
        )
        ret = await receipt_svc.create_and_post_return(ret_body, user_id=user_id)
        result["return_receipt_id"] = str(ret.id)
        result["reversed_line_count"] = len(unmatched_mak)
        for ln in unmatched_mak:
            line_map.append({"receipt_line_id": str(ln.id), "action": "reversed"})

    # ── 2. Eşleşen satırlar → SAF kaydı (e-fatura fiyat/KDV ile) ──
    by_receipt_line = {m["receipt_line_id"]: m["incoming_index"] for m in matches}
    reg_lines: list[RegisterSupplierPurchaseInvoiceLine] = []
    for ln in sorted(mak.lines, key=lambda x: x.line_no):
        idx = by_receipt_line.get(ln.id)
        if idx is None:
            continue
        inc = lines[idx] if 0 <= idx < len(lines) else None
        if inc is None:
            raise ERPException(status_code=400, detail="Eşleşme tutarsız.")
        qty = _num(inc.get("quantity")) or Decimal("1")
        price = _num(inc.get("unit_price"))
        amount = _num(inc.get("line_amount")) or (qty * price)
        if amount <= 0:
            amount = (qty * price) if (qty * price) > 0 else Decimal("0.01")
        reg_lines.append(
            RegisterSupplierPurchaseInvoiceLine(
                receipt_line_id=ln.id,
                unit_price=price,
                line_amount=amount,
                vat_rate_percent=_num(inc.get("vat_percent")),
            )
        )
        line_map.append({"incoming_index": idx, "receipt_line_id": str(ln.id), "action": "matched"})

    # ── 3. Extra e-fatura satırları → stok veya hizmet ──
    matched_incoming = {m["incoming_index"] for m in matches}
    extra_by_idx = {int(el["incoming_index"]): el for el in extra_lines}
    extra_stock: list[tuple[int, dict[str, Any]]] = []
    extra_hizmet: list[int] = []

    for i, inc in enumerate(lines):
        if i in matched_incoming:
            continue
        el = extra_by_idx.get(i, {})
        mode = el.get("mode", "hizmet")
        if mode == "stock":
            extra_stock.append((i, el))
        else:
            extra_hizmet.append(i)

    # 3a. Stok extra → ek MAK oluştur + SAF'a dahil et
    if extra_stock:
        stock_mat_ids = [str(el.get("material_id")) for _, el in extra_stock if el.get("material_id")]
        if len(stock_mat_ids) != len(extra_stock):
            raise ERPException(status_code=400, detail="Stok modundaki extra kalem için malzeme ve depo zorunlu.")
        mats = {
            str(m.id): m
            for m in (
                await session.execute(select(MaterialMaster).where(MaterialMaster.id.in_(stock_mat_ids)))
            ).scalars().all()
        }
        rc_lines: list[PurchaseReceiptLineCreate] = []
        for i, el in extra_stock:
            inc = lines[i]
            mat = mats.get(str(el.get("material_id")))
            if mat is None or not el.get("warehouse_id"):
                raise ERPException(status_code=400, detail="Stok modundaki extra kalem için malzeme ve depo zorunlu.")
            uom = mat.purchase_unit_of_measure_id or mat.base_unit_of_measure_id
            qty = _num(inc.get("quantity")) or Decimal("1")
            price = _num(inc.get("unit_price"))
            amount = _num(inc.get("line_amount")) or (qty * price)
            rc_lines.append(
                PurchaseReceiptLineCreate(
                    material_id=mat.id,
                    unit_of_measure_id=uom,
                    quantity=qty,
                    unit_price=price,
                    line_amount=amount,
                    vat_rate_percent=_num(inc.get("vat_percent")),
                    warehouse_id=el["warehouse_id"],
                )
            )
        supp_create = PurchaseReceiptCreate(
            partner_id=mak.partner_id,
            receipt_date=issue,
            reference_no=(header.get("invoice_no") or None),
            currency_code=currency,
            lines=rc_lines,
        )
        supp_mak = await receipt_svc.create_and_post(supp_create, user_id=user_id)
        supp_full = await receipt_svc.get(supp_mak.id)
        sorted_supp = sorted(supp_full.lines, key=lambda x: x.line_no)
        supp_reg: list[RegisterSupplierPurchaseInvoiceLine] = []
        for rcl, (i, _el) in zip(sorted_supp, extra_stock):
            inc = lines[i]
            qty = _num(inc.get("quantity")) or Decimal("1")
            price = _num(inc.get("unit_price"))
            amount = _num(inc.get("line_amount")) or (qty * price)
            if amount <= 0:
                amount = (qty * price) if (qty * price) > 0 else Decimal("0.01")
            supp_reg.append(
                RegisterSupplierPurchaseInvoiceLine(
                    receipt_line_id=rcl.id,
                    unit_price=price,
                    line_amount=amount,
                    vat_rate_percent=_num(inc.get("vat_percent")),
                )
            )
        # Hizmet satırları da ek MAK'ın SAF'ına cari matrah olarak eklenir
        for i in extra_hizmet:
            inc = lines[i]
            qty = _num(inc.get("quantity")) or Decimal("1")
            price = _num(inc.get("unit_price"))
            amount = _num(inc.get("line_amount")) or (qty * price)
            if amount <= 0:
                continue
            supp_reg.append(
                RegisterSupplierPurchaseInvoiceLine(
                    receipt_line_id=None,
                    unit_price=price,
                    line_amount=amount,
                    vat_rate_percent=_num(inc.get("vat_percent")),
                )
            )
        ek_no = f"{(header.get('invoice_no') or inc_uuid)[:60]}-EK"[:64]
        ek_body = RegisterSupplierPurchaseInvoice(
            supplier_purchase_invoice_no=ek_no,
            invoice_date=issue,
            supplier_invoice_doc_kind="E_INVOICE",
            lines=supp_reg,
        )
        await receipt_svc.register_supplier_purchase_invoice(supp_mak.id, ek_body, user_id=user_id, allow_orderless=True)
        result["supplement_receipt_id"] = str(supp_mak.id)
        for i, _el in extra_stock:
            line_map.append({"incoming_index": i, "action": "extra_stock"})
        for i in extra_hizmet:
            line_map.append({"incoming_index": i, "action": "extra_hizmet"})
    else:
        # Stok extra yok → hizmet satırlarını ana SAF'a cari matrah olarak ekle
        for i in extra_hizmet:
            inc = lines[i]
            qty = _num(inc.get("quantity")) or Decimal("1")
            price = _num(inc.get("unit_price"))
            amount = _num(inc.get("line_amount")) or (qty * price)
            if amount <= 0:
                continue
            reg_lines.append(
                RegisterSupplierPurchaseInvoiceLine(
                    receipt_line_id=None,
                    unit_price=price,
                    line_amount=amount,
                    vat_rate_percent=_num(inc.get("vat_percent")),
                )
            )
            line_map.append({"incoming_index": i, "receipt_line_id": None, "action": "extra_hizmet"})

    # ── 4. Ana MAK'ı faturala (SAF) ──
    body = RegisterSupplierPurchaseInvoice(
        supplier_purchase_invoice_no=(header.get("invoice_no") or inc_uuid[:16]),
        invoice_date=issue,
        supplier_invoice_doc_kind="E_INVOICE",
        lines=reg_lines,
    )
    await receipt_svc.register_supplier_purchase_invoice(receipt_id, body, user_id=user_id, allow_orderless=True)

    match = EBelgeIncomingMatch(
        incoming_uuid=inc_uuid,
        invoice_no=header.get("invoice_no"),
        supplier_vkn=header.get("supplier_vkn"),
        supplier_name=header.get("supplier_name"),
        issue_date=issue,
        currency=currency,
        payable_amount=_num(header.get("payable_amount")) or None,
        status=MATCH_STATUS_MATCHED,
        partner_id=mak.partner_id,
        primary_receipt_id=receipt_id,
        line_map=line_map,
        created_by=user_id,
    )
    session.add(match)
    await session.flush()
    result["document_no"] = mak.document_no
    result["matched_line_count"] = len(matches)
    result["extra_stock_count"] = len(extra_stock)
    result["extra_hizmet_count"] = len(extra_hizmet)
    return result


# ───────────────────────── İade köprüsü: iade MAK → giden IADE e-faturası prefill ─────────────────────────


async def build_return_einvoice_prefill(
    session: AsyncSession,
    return_receipt_id: uuidlib.UUID,
) -> dict[str, Any]:
    """İade mal kabulünden (RETURN_INV) tedarikçiye kesilecek giden IADE e-faturası için prefill.

    Mal tedarikçiye geri gönderildiğinde alıcı (biz) tedarikçiye IADE faturası keser:
    - customer = tedarikçi partner (vkn=tax_id, ünvan, vergi dairesi, ilk adres)
    - lines = iade satırları (malzeme adı + miktar/birim fiyat/KDV)
    - invoice_type_code = IADE
    - return_refs = iade edilen kaynak SAF(lar)ın tedarikçi fatura no + tarihi
    """
    header = (
        await session.execute(
            select(PurchaseReceiptHeader)
            .where(PurchaseReceiptHeader.id == return_receipt_id)
            .options(selectinload(PurchaseReceiptHeader.lines))
        )
    ).scalar_one_or_none()
    if header is None:
        raise ERPException(status_code=404, detail="İade belgesi bulunamadı.")
    if (header.kind or "STANDARD").upper() not in PURCHASE_HEADER_RETURN_KINDS:
        raise ERPException(
            status_code=400,
            detail="Bu uç yalnızca satınalma iade belgeleri (RETURN / RETURN_INV) için kullanılır.",
        )

    partner = await session.get(Partner, header.partner_id) if header.partner_id else None
    addr = _first_address(partner)

    mat_ids = {ln.material_id for ln in header.lines if ln.material_id}
    mat_names: dict[uuidlib.UUID, str] = {}
    if mat_ids:
        rows = (
            await session.execute(select(MaterialMaster).where(MaterialMaster.id.in_(mat_ids)))
        ).scalars().all()
        mat_names = {m.id: (m.name or m.material_number or "") for m in rows}

    uom_ids = {ln.unit_of_measure_id for ln in header.lines if ln.unit_of_measure_id}
    uom_codes: dict[uuidlib.UUID, str] = {}
    if uom_ids:
        urows = (
            await session.execute(select(UnitOfMeasure).where(UnitOfMeasure.id.in_(uom_ids)))
        ).scalars().all()
        uom_codes = {u.id: (u.international_code or u.code or "") for u in urows}

    lines_out: list[dict[str, Any]] = []
    for ln in sorted(header.lines, key=lambda x: x.line_no):
        qty = abs(Decimal(str(ln.quantity or 0)))
        price = ln.supplier_invoice_unit_price if ln.supplier_invoice_unit_price is not None else ln.unit_price
        vat = (
            ln.supplier_invoice_vat_rate_percent
            if ln.supplier_invoice_vat_rate_percent is not None
            else ln.vat_rate_percent
        )
        lines_out.append(
            {
                "name": mat_names.get(ln.material_id) or "Kalem",
                "quantity": str(qty),
                "unit_code": uom_codes.get(ln.unit_of_measure_id) or "C62",
                "unit_price": str(price if price is not None else Decimal("0")),
                "vat_rate": str(vat if vat is not None else Decimal("0")),
                "discount_rate": "0",
                "note": None,
            }
        )

    # return_refs: iade satırlarının kaynak SAF başlıkları (+ başlık seviyesindeki kaynak SAF)
    src_line_ids = {
        ln.source_purchase_receipt_line_id for ln in header.lines if ln.source_purchase_receipt_line_id
    }
    src_header_ids: set[uuidlib.UUID] = set()
    if src_line_ids:
        src_lines = (
            await session.execute(
                select(PurchaseReceiptLine).where(PurchaseReceiptLine.id.in_(src_line_ids))
            )
        ).scalars().all()
        src_header_ids = {sl.header_id for sl in src_lines}
    if header.source_purchase_receipt_id:
        src_header_ids.add(header.source_purchase_receipt_id)

    return_refs: list[dict[str, Any]] = []
    seen_refs: set[str] = set()
    if src_header_ids:
        src_headers = (
            await session.execute(
                select(PurchaseReceiptHeader).where(PurchaseReceiptHeader.id.in_(src_header_ids))
            )
        ).scalars().all()
        for sh in src_headers:
            inv_no = (sh.supplier_purchase_invoice_no or "").strip()
            if not inv_no or inv_no in seen_refs:
                continue
            seen_refs.add(inv_no)
            ref_date = sh.supplier_invoice_date or sh.receipt_date
            return_refs.append(
                {"invoice_id": inv_no, "issue_date": ref_date.isoformat() if ref_date else None}
            )

    return {
        "invoice_type_code": "IADE",
        "currency": header.currency_code or "TRY",
        "customer_vkn": (partner.tax_id if partner else None) or "",
        "customer_name": partner_display_name(partner) if partner else "",
        "customer_tax_office": (partner.tax_office if partner else None) or "",
        "customer_city": addr.get("city", ""),
        "customer_district": addr.get("district", ""),
        "customer_street": addr.get("street", ""),
        "customer_building_number": addr.get("building_number", ""),
        "customer_postal_zone": addr.get("postal_zone", ""),
        "customer_phone": (partner.phone1 if partner else None) or "",
        "customer_email": (partner.email1 if partner else None) or "",
        "return_refs": return_refs,
        "lines": lines_out,
        "source_return_receipt_id": str(header.id),
        "source_return_document_no": header.purchase_invoice_document_no or header.document_no,
    }


# ───────── Senaryo A2: faturalanmış MAK+SAF ↔ gelen e-fatura mutabakat (önizleme) ─────────

_RECONCILE_PRICE_TOL = Decimal("0.01")  # %1 fiyat farkı toleransı


def _line_gross(net: Decimal, vat_pct: Decimal) -> Decimal:
    return net + net * vat_pct / Decimal("100")


async def build_reconcile_preview(
    session: AsyncSession,
    *,
    parsed: dict[str, Any],
    receipt_id: uuidlib.UUID,
    matches: list[dict[str, Any]],
    missing_modes: dict[int, str] | None = None,
) -> dict[str, Any]:
    """Faturalanmış MAK+SAF ile gelen e-fatura mutabakatının ÖNİZLEMESİ (DB'ye YAZMAZ).

    Kalemler 3 kategoriye ayrılır:
      - matched: eşleşen kalemler (fiyat/miktar farkı bayraklı)
      - excess:  bizde olup e-faturada olmayan MAK satırı → geri alınacak (stok 122 + cari ters)
      - missing: e-faturada olup bizde olmayan satır → eklenecek (stok / cari)
    """
    missing_modes = missing_modes or {}
    header = (
        await session.execute(
            select(PurchaseReceiptHeader)
            .where(PurchaseReceiptHeader.id == receipt_id)
            .options(selectinload(PurchaseReceiptHeader.lines))
        )
    ).scalar_one_or_none()
    if header is None:
        raise ERPException(status_code=404, detail="Mal kabul bulunamadı.")
    if (header.kind or "STANDARD").upper() != "STANDARD":
        raise ERPException(status_code=400, detail="Yalnız standart mal kabul (SAF) için mutabakat yapılır.")
    if not (header.supplier_purchase_invoice_no or "").strip():
        raise ERPException(
            status_code=400,
            detail=(
                "Bu mutabakat faturalanmış mal kabul içindir. Faturalanmamış MAK için "
                "'Mutabakat (SAF oluştur)' akışını kullanın."
            ),
        )

    e_lines = parsed.get("lines", [])

    mat_ids = {ln.material_id for ln in header.lines if ln.material_id}
    mat_names: dict[Any, tuple[str, str]] = {}
    if mat_ids:
        rows = (
            await session.execute(select(MaterialMaster).where(MaterialMaster.id.in_(mat_ids)))
        ).scalars().all()
        mat_names = {m.id: (m.name or "", m.material_number or "") for m in rows}

    # matches verilmediyse otomatik eşle (auto_match_lines ile) — ekran tarafını kolaylaştırır.
    if not matches:
        mak_for_match: list[dict[str, Any]] = []
        for ln in header.lines:
            nm, code = mat_names.get(ln.material_id, ("", ""))
            our_p = ln.supplier_invoice_unit_price if ln.supplier_invoice_unit_price is not None else ln.unit_price
            mak_for_match.append({
                "receipt_line_id": str(ln.id),
                "material_name": nm,
                "material_code": code,
                "quantity": str(ln.quantity),
                "unit_price": str(our_p if our_p is not None else 0),
            })
        suggestion = auto_match_lines(e_lines, mak_for_match)
        matches = [
            {"incoming_index": s["incoming_index"], "receipt_line_id": s["receipt_line_id"]}
            for s in suggestion
            if s.get("matched") and s.get("receipt_line_id")
        ]

    by_line_id = {str(m["receipt_line_id"]): int(m["incoming_index"]) for m in matches}
    matched_incoming = set(by_line_id.values())

    matched_out: list[dict[str, Any]] = []
    excess_out: list[dict[str, Any]] = []
    reverse_amount = Decimal("0")

    for ln in sorted(header.lines, key=lambda x: x.line_no):
        lid = str(ln.id)
        our_price = _num(
            ln.supplier_invoice_unit_price if ln.supplier_invoice_unit_price is not None else ln.unit_price
        )
        our_vat = _num(
            ln.supplier_invoice_vat_rate_percent
            if ln.supplier_invoice_vat_rate_percent is not None
            else ln.vat_rate_percent
        )
        qty = _num(ln.quantity)
        name = (mat_names.get(ln.material_id) or ("", ""))[0] or "Kalem"
        if lid in by_line_id:
            idx = by_line_id[lid]
            inc = e_lines[idx] if 0 <= idx < len(e_lines) else {}
            e_price = _num(inc.get("unit_price"))
            e_qty = _num(inc.get("quantity"))
            flagged = our_price > 0 and abs(e_price - our_price) / our_price > _RECONCILE_PRICE_TOL
            matched_out.append({
                "receipt_line_id": lid,
                "incoming_index": idx,
                "name": name,
                "our_qty": str(qty),
                "e_qty": str(e_qty),
                "our_price": str(our_price),
                "e_price": str(e_price),
                "price_diff_pct": round(float(abs(e_price - our_price) / our_price * 100), 2) if our_price > 0 else 0.0,
                "qty_match": qty == e_qty,
                "price_flagged": flagged,
            })
        else:
            amt = _line_gross(qty * our_price, our_vat)
            reverse_amount += amt
            excess_out.append({
                "receipt_line_id": lid,
                "name": name,
                "qty": str(qty),
                "unit_price": str(our_price),
                "amount": str(amt.quantize(Decimal("0.01"))),
            })

    missing_out: list[dict[str, Any]] = []
    add_amount = Decimal("0")
    for i, inc in enumerate(e_lines):
        if i in matched_incoming:
            continue
        qty = _num(inc.get("quantity")) or Decimal("1")
        price = _num(inc.get("unit_price"))
        vat = _num(inc.get("vat_percent"))
        amt = _num(inc.get("line_amount"))
        gross = _line_gross(amt if amt > 0 else qty * price, vat)
        add_amount += gross
        missing_out.append({
            "incoming_index": i,
            "name": inc.get("name") or "Kalem",
            "qty": str(qty),
            "unit_price": str(price),
            "vat_percent": str(vat),
            "amount": str(gross.quantize(Decimal("0.01"))),
            "mode": missing_modes.get(i, "cari"),
        })

    inc_header = parsed.get("header") or {}
    return {
        "receipt_id": str(header.id),
        "document_no": header.purchase_invoice_document_no or header.document_no,
        "supplier_invoice_no": header.supplier_purchase_invoice_no,
        "currency": header.currency_code or "TRY",
        # Önizleme read-only olduğu için engellenmez; ekran uyarabilsin diye taşınır.
        # Uygulama (adjust) aşamasında `_guard_withholding` bloklar.
        "withholding": {
            "has": bool(inc_header.get("has_withholding")),
            "amount": inc_header.get("withholding_amount") or "",
            "code": inc_header.get("withholding_code") or "",
            "name": inc_header.get("withholding_name") or "",
            "payable_amount": inc_header.get("payable_amount") or "",
        },
        "matches": [
            {"incoming_index": int(m["incoming_index"]), "receipt_line_id": str(m["receipt_line_id"])}
            for m in matches
        ],
        "matched": matched_out,
        "excess": excess_out,
        "missing": missing_out,
        "summary": {
            "matched_count": len(matched_out),
            "price_flagged_count": sum(1 for m in matched_out if m["price_flagged"]),
            "excess_count": len(excess_out),
            "excess_amount": str(reverse_amount.quantize(Decimal("0.01"))),
            "missing_count": len(missing_out),
            "missing_amount": str(add_amount.quantize(Decimal("0.01"))),
        },
    }


async def apply_reconcile_with_adjustments(
    session: AsyncSession,
    receipt_svc: Any,
    *,
    parsed: dict[str, Any],
    receipt_id: uuidlib.UUID,
    matches: list[dict[str, Any]],
    missing_lines: list[dict[str, Any]] | None = None,
    user_id: uuidlib.UUID | None = None,
) -> dict[str, Any]:
    """Senaryo A2 uygula: faturalanmış MAK+SAF ile gelen e-fatura mutabakatı.

    v1 kapsam: eşleşmeyen (fazla) MAK satırlarını iade/ters-işlem motoruyla geri alır
    (stok 122 + cari ters → SAFI) ve e-faturayı 'eşleştirildi' kaydeder. Eksik kalem
    ekleme (stok/cari) sonraki adımda eklenecektir.
    """
    _guard_withholding(parsed)
    header_obj = parsed.get("header", {})
    inc_uuid = header_obj.get("uuid")
    if not inc_uuid:
        raise ERPException(status_code=400, detail="e-Fatura ETTN bulunamadı.")
    if await get_match(session, inc_uuid) is not None:
        raise ERPException(status_code=409, detail="Bu e-fatura zaten işlenmiş.")

    header = (
        await session.execute(
            select(PurchaseReceiptHeader)
            .where(PurchaseReceiptHeader.id == receipt_id)
            .options(selectinload(PurchaseReceiptHeader.lines))
        )
    ).scalar_one_or_none()
    if header is None:
        raise ERPException(status_code=404, detail="Mal kabul bulunamadı.")
    if (header.kind or "STANDARD").upper() != "STANDARD":
        raise ERPException(status_code=400, detail="Yalnız standart mal kabul için mutabakat uygulanır.")
    if not (header.supplier_purchase_invoice_no or "").strip():
        raise ERPException(status_code=400, detail="Bu mutabakat faturalanmış mal kabul içindir.")

    # matches verilmediyse otomatik eşle (preview ile aynı) — yanlışlıkla tüm satırları fazla saymayı önler.
    if not matches:
        e_lines0 = parsed.get("lines", [])
        mat_ids0 = {ln.material_id for ln in header.lines if ln.material_id}
        names0: dict[Any, tuple[str, str]] = {}
        if mat_ids0:
            rows0 = (
                await session.execute(select(MaterialMaster).where(MaterialMaster.id.in_(mat_ids0)))
            ).scalars().all()
            names0 = {m.id: (m.name or "", m.material_number or "") for m in rows0}
        mak0: list[dict[str, Any]] = []
        for ln in header.lines:
            nm, code = names0.get(ln.material_id, ("", ""))
            our_p = ln.supplier_invoice_unit_price if ln.supplier_invoice_unit_price is not None else ln.unit_price
            mak0.append({
                "receipt_line_id": str(ln.id),
                "material_name": nm,
                "material_code": code,
                "quantity": str(ln.quantity),
                "unit_price": str(our_p if our_p is not None else 0),
            })
        matches = [
            {"incoming_index": s["incoming_index"], "receipt_line_id": s["receipt_line_id"]}
            for s in auto_match_lines(e_lines0, mak0)
            if s.get("matched") and s.get("receipt_line_id")
        ]

    matched_line_ids = {str(m["receipt_line_id"]) for m in matches}
    excess = [ln for ln in header.lines if str(ln.id) not in matched_line_ids]

    result: dict[str, Any] = {"ok": True, "scenario": "reconcile_adjust", "receipt_id": str(header.id)}

    if excess:
        issue = _parse_date(header_obj.get("issue_date")) or date_cls.today()
        base_no = (header_obj.get("invoice_no") or inc_uuid)[:54]
        ret_body = PurchaseReturnCreate(
            source_purchase_receipt_id=header.id,
            receipt_date=date_cls.today(),
            invoice_date=issue,
            supplier_purchase_invoice_no=f"MTB-{base_no}"[:64],
            supplier_invoice_doc_kind="INVOICE_RETURN",
            lines=[
                PurchaseReturnLineCreate(source_purchase_receipt_line_id=ln.id, quantity=ln.quantity)
                for ln in excess
            ],
        )
        ret = await receipt_svc.create_and_post_return(ret_body, user_id=user_id)
        result["return_receipt_id"] = str(ret.id)
        result["reversed_line_ids"] = [str(ln.id) for ln in excess]

    # ── Eksik kalemler (e-faturada var, bizde yok) → ek MAK+SAF (stok) + cari ek matrah (cari) ──
    missing_lines = missing_lines or []
    e_lines = parsed.get("lines", [])
    matched_incoming = {int(m["incoming_index"]) for m in matches}
    missing_idx = [i for i in range(len(e_lines)) if i not in matched_incoming]
    added_stock = added_cari = 0
    if missing_idx:
        dec = {int(d["incoming_index"]): d for d in missing_lines}
        stock_idx = [i for i in missing_idx if (dec.get(i, {}).get("mode") or "cari") == "stock"]
        cari_idx = [i for i in missing_idx if (dec.get(i, {}).get("mode") or "cari") == "cari"]
        if not stock_idx:
            raise ERPException(
                status_code=400,
                detail=(
                    "Eksik kalemlerin tümü 'cari' modda. Cari ek matrah için en az bir 'stok' kalemi "
                    "gerekir; ya da bu farkı manuel cari fişiyle girin."
                ),
            )
        stock_mat_ids = [str(dec[i].get("material_id")) for i in stock_idx if dec[i].get("material_id")]
        if len(stock_mat_ids) != len(stock_idx):
            raise ERPException(status_code=400, detail="Stok modundaki eksik kalem için malzeme zorunlu.")
        mats = {
            str(m.id): m
            for m in (
                await session.execute(select(MaterialMaster).where(MaterialMaster.id.in_(stock_mat_ids)))
            ).scalars().all()
        }
        issue = _parse_date(header_obj.get("issue_date")) or date_cls.today()
        currency = (header_obj.get("currency") or "TRY").upper()
        rc_lines: list[PurchaseReceiptLineCreate] = []
        for i in stock_idx:
            d = dec[i]
            inc = e_lines[i]
            mat = mats.get(str(d.get("material_id")))
            if mat is None or not d.get("warehouse_id"):
                raise ERPException(status_code=400, detail="Stok modundaki eksik kalem için malzeme ve depo zorunlu.")
            uom = mat.purchase_unit_of_measure_id or mat.base_unit_of_measure_id
            qty = _num(inc.get("quantity")) or Decimal("1")
            price = _num(inc.get("unit_price"))
            amount = _num(inc.get("line_amount")) or (qty * price)
            rc_lines.append(
                PurchaseReceiptLineCreate(
                    material_id=mat.id,
                    unit_of_measure_id=uom,
                    quantity=qty,
                    unit_price=price,
                    line_amount=amount,
                    vat_rate_percent=_num(inc.get("vat_percent")),
                    warehouse_id=d["warehouse_id"],
                )
            )
        supp_create = PurchaseReceiptCreate(
            partner_id=header.partner_id,
            receipt_date=issue,
            reference_no=(header_obj.get("invoice_no") or None),
            currency_code=currency,
            lines=rc_lines,
        )
        supp_mak = await receipt_svc.create_and_post(supp_create, user_id=user_id)
        supp_full = await receipt_svc.get(supp_mak.id)
        sorted_lines = sorted(supp_full.lines, key=lambda x: x.line_no)
        reg_lines: list[RegisterSupplierPurchaseInvoiceLine] = []
        for rcl, i in zip(sorted_lines, stock_idx):
            inc = e_lines[i]
            qty = _num(inc.get("quantity")) or Decimal("1")
            price = _num(inc.get("unit_price"))
            amount = _num(inc.get("line_amount")) or (qty * price)
            if amount <= 0:
                amount = (qty * price) if (qty * price) > 0 else Decimal("0.01")
            reg_lines.append(
                RegisterSupplierPurchaseInvoiceLine(
                    receipt_line_id=rcl.id,
                    unit_price=price,
                    line_amount=amount,
                    vat_rate_percent=_num(inc.get("vat_percent")),
                )
            )
        for i in cari_idx:
            inc = e_lines[i]
            qty = _num(inc.get("quantity")) or Decimal("1")
            price = _num(inc.get("unit_price"))
            amount = _num(inc.get("line_amount")) or (qty * price)
            if amount <= 0:
                continue
            reg_lines.append(
                RegisterSupplierPurchaseInvoiceLine(
                    receipt_line_id=None,
                    unit_price=price,
                    line_amount=amount,
                    vat_rate_percent=_num(inc.get("vat_percent")),
                )
            )
        ek_no = f"{(header_obj.get('invoice_no') or inc_uuid)[:60]}-EK"[:64]
        reg_body = RegisterSupplierPurchaseInvoice(
            supplier_purchase_invoice_no=ek_no,
            invoice_date=issue,
            supplier_invoice_doc_kind="E_INVOICE",
            lines=reg_lines,
        )
        await receipt_svc.register_supplier_purchase_invoice(supp_mak.id, reg_body, user_id=user_id, allow_orderless=True)
        added_stock = len(stock_idx)
        added_cari = len(cari_idx)
        result["supplement_receipt_id"] = str(supp_mak.id)

    line_map: list[dict[str, Any]] = [
        {"incoming_index": int(m["incoming_index"]), "receipt_line_id": str(m["receipt_line_id"]), "action": "matched"}
        for m in matches
    ]
    for ln in excess:
        line_map.append({"receipt_line_id": str(ln.id), "action": "reversed"})

    match = EBelgeIncomingMatch(
        incoming_uuid=inc_uuid,
        invoice_no=header_obj.get("invoice_no"),
        supplier_vkn=header_obj.get("supplier_vkn"),
        supplier_name=header_obj.get("supplier_name"),
        issue_date=_parse_date(header_obj.get("issue_date")),
        currency=(header_obj.get("currency") or "TRY").upper(),
        payable_amount=_num(header_obj.get("payable_amount")) or None,
        status=MATCH_STATUS_MATCHED,
        partner_id=header.partner_id,
        primary_receipt_id=header.id,
        line_map=line_map,
        created_by=user_id,
    )
    session.add(match)
    await session.flush()
    result["matched_line_count"] = len(matches)
    result["excess_reversed_count"] = len(excess)
    result["added_stock_count"] = added_stock
    result["added_cari_count"] = added_cari
    return result


# ───────────────── Doğrudan kabul: MAK olmadan cariye borç ─────────────────


async def apply_direct_accept(
    session: AsyncSession,
    *,
    parsed: dict[str, Any],
    partner_id: uuidlib.UUID | None,
    note: str | None = None,
    user_id: uuidlib.UUID | None,
) -> dict[str, Any]:
    """Gelen e-faturayı stok hareketi olmadan doğrudan cariye borç olarak kaydeder.

    Mal kabul (MAK) OLUŞTURULMAZ. Yalnızca SUPPLIER_PURCHASE_INVOICE tipinde
    fiş yazılır — hizmet faturaları, danışmanlık, kira vb. için uygundur.
    """
    _guard_withholding(parsed)
    header = parsed.get("header", {})
    lines = parsed.get("lines", [])
    inc_uuid = header.get("uuid")
    if not inc_uuid:
        raise ERPException(status_code=400, detail="e-Fatura ETTN bulunamadı.")
    if await get_match(session, inc_uuid) is not None:
        raise ERPException(status_code=409, detail="Bu e-fatura zaten işlenmiş.")

    if partner_id is None:
        partner = await resolve_supplier_partner(session, header.get("supplier_vkn"))
        if partner is None:
            raise ERPException(
                status_code=409,
                detail="Tedarikçi VKN için cari kartı bulunamadı; lütfen önce cari oluşturun veya seçin.",
            )
        partner_id = partner.id

    issue = _parse_date(header.get("issue_date")) or date_cls.today()
    currency = (header.get("currency") or "TRY").upper()

    payable = _num(header.get("payable_amount"))
    if payable <= 0:
        payable = sum(
            (_num(ln.get("line_amount")) or Decimal("0"))
            * (Decimal("1") + _num(ln.get("vat_percent")) / Decimal("100"))
            for ln in lines
        )
    if payable <= 0:
        raise ERPException(status_code=400, detail="Fatura tutarı sıfır veya negatif.")

    taxable = sum((_num(ln.get("line_amount")) or Decimal("0")) for ln in lines)
    total_vat = sum(
        (_num(ln.get("line_amount")) or Decimal("0")) * _num(ln.get("vat_percent")) / Decimal("100")
        for ln in lines
    )
    vat_rate = (total_vat / taxable * Decimal("100")).quantize(Decimal("0.01")) if taxable > 0 else None

    from app.services.accounting_setup_service import AccountingSetupService
    from app.services.voucher_entry_service import VoucherEntryService
    from app.schemas.voucher_entry import TotalMoneyIn, VoucherEntryCreate

    default_branch = await AccountingSetupService(session).get_default_branch()
    if not default_branch:
        raise ERPException(status_code=400, detail="Varsayılan şube bulunamadı.")

    inv_no = (header.get("invoice_no") or inc_uuid[:16])
    marker = f"DIRECT_ACCEPT:{inc_uuid}"

    fx_rate = Decimal("1")
    if currency != "TRY":
        fx_rate_from_ubl = _num(header.get("exchange_rate") or header.get("fx_rate"))
        if fx_rate_from_ubl > 0:
            fx_rate = fx_rate_from_ubl
        else:
            raise ERPException(
                status_code=400,
                detail=f"Dövizli fatura ({currency}) için kur bilgisi bulunamadı. "
                       f"Lütfen faturayı elle kaydedin veya kur bilgisini girin.",
            )

    voucher_body = VoucherEntryCreate(
        branch_id=default_branch.id,
        voucher_type="SUPPLIER_PURCHASE_INVOICE",
        series_code="PI",
        fiscal_year=issue.year,
        document_date=issue,
        total_money=TotalMoneyIn(currency_code=currency, fx_rate=fx_rate, amount_local=payable),
        partner_id=partner_id,
        header_text=marker,
        supplier_invoice_no=inv_no,
        supplier_invoice_date=issue,
        supplier_invoice_doc_kind="E_INVOICE",
        taxable_amount=taxable.quantize(Decimal("0.01")) if taxable > 0 else None,
        vat_rate=vat_rate,
        gross_amount=payable,
        linked_purchase_receipt_id=None,
    )
    try:
        await VoucherEntryService(session).create_posted(voucher_body, user_id=user_id)
    except ValueError as exc:
        raise ERPException(status_code=400, detail=f"Cari fişi oluşturulamadı: {exc}") from exc

    match_rec = EBelgeIncomingMatch(
        incoming_uuid=inc_uuid,
        invoice_no=header.get("invoice_no"),
        supplier_vkn=header.get("supplier_vkn"),
        supplier_name=header.get("supplier_name"),
        issue_date=issue,
        currency=currency,
        payable_amount=payable,
        status=MATCH_STATUS_DIRECT_ACCEPTED,
        partner_id=partner_id,
        primary_receipt_id=None,
        line_map=[{"incoming_index": i, "action": "direct_accept"} for i in range(len(lines))],
        note=note,
        created_by=user_id,
    )
    session.add(match_rec)
    await session.flush()
    return {"ok": True, "scenario": "direct_accept", "invoice_no": inv_no}


# ──────────────────────── Görmezden gelme (ignore) ────────────────────────


async def apply_ignore(
    session: AsyncSession,
    *,
    incoming_uuid: str,
    note: str | None = None,
    user_id: uuidlib.UUID | None,
) -> dict[str, Any]:
    """Gelen e-faturayı bilinçli olarak görmezden gel — eşleştirme listesinden çıkar."""
    existing = await get_match(session, incoming_uuid)
    if existing is not None:
        raise ERPException(status_code=409, detail="Bu e-fatura zaten işlenmiş.")
    match_rec = EBelgeIncomingMatch(
        incoming_uuid=incoming_uuid,
        status=MATCH_STATUS_IGNORED,
        note=note,
        created_by=user_id,
    )
    session.add(match_rec)
    await session.flush()
    return {"ok": True, "scenario": "ignored"}


async def undo_ignore(
    session: AsyncSession,
    *,
    incoming_uuid: str,
) -> dict[str, Any]:
    """Görmezden gelme işlemini geri al — faturayı tekrar eşleşmemiş duruma döndür."""
    match_rec = await get_match(session, incoming_uuid)
    if match_rec is None:
        raise ERPException(status_code=404, detail="Bu e-fatura için işlem kaydı bulunamadı.")
    if match_rec.status != MATCH_STATUS_IGNORED:
        raise ERPException(
            status_code=409,
            detail=f"Yalnızca 'ignored' durumundaki kayıtlar geri alınabilir (mevcut: {match_rec.status}).",
        )
    await session.delete(match_rec)
    await session.flush()
    return {"ok": True}


# ───────────────── Mal kabul → eşleştirme kaydı sorgulama ─────────────────


async def get_match_by_receipt_id(
    session: AsyncSession, receipt_id: uuidlib.UUID
) -> EBelgeIncomingMatch | None:
    return (
        await session.execute(
            select(EBelgeIncomingMatch).where(
                EBelgeIncomingMatch.primary_receipt_id == receipt_id
            )
        )
    ).scalar_one_or_none()
