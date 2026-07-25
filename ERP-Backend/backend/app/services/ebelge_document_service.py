"""NES giden e-Belge listesini çekip frontend OutgoingDoc şekline map'ler.

Kimlik = API anahtarı (Bearer). NES `GET /einvoice/v1/outgoing/invoices` sayfalı döner.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

import httpx

_TIMEOUT = httpx.Timeout(25.0)
_DEFAULT_BASE = "https://apitest.nes.com.tr"
_LIST_PATH = "/einvoice/v1/outgoing/invoices"
_DRAFTS_PATH = "/einvoice/v1/outgoing/invoices/drafts"


def _fmt_date(s: str | None) -> str:
    if not s:
        return ""
    d = s[:10]
    parts = d.split("-")
    if len(parts) == 3:
        return f"{parts[2]}.{parts[1]}.{parts[0]}"
    return s


def _fmt_datetime(s: str | None) -> str:
    if not s:
        return ""
    date_part = _fmt_date(s)
    time_part = s[11:19] if len(s) >= 19 else ""
    return f"{date_part} {time_part}".strip()


def _fmt_amount(amount: float | int | None, currency: str | None) -> str:
    if amount is None:
        return "—"
    sym = "₺" if (currency or "TRY") == "TRY" else (currency or "")
    return f"{amount:,.2f} {sym}".replace(",", "X").replace(".", ",").replace("X", ".")


def _short_uuid(u: str | None) -> str:
    if not u:
        return "—"
    return f"{u[:4]}…{u[-4:]}" if len(u) > 8 else u


def _doc_type(profile_id: str | None) -> tuple[str, str]:
    """(görünen tip, pill varyantı)"""
    p = (profile_id or "").upper()
    if "EARSIV" in p:
        return "e-Arşiv", "info"
    return "e-Fatura", "primary"


def _map_status(out_status: str | None, rec_status: str | None, answer: str | None) -> dict[str, Any]:
    o = out_status or ""
    r = rec_status or ""
    a = (answer or "").lower()

    if r == "Error" or "Error" in o:
        return {
            "steps": ["done", "done", "done", "err"],
            "pipelineLabel": "HATA",
            "pipelineError": True,
            "rejected": True,
            "response": {"variant": "danger", "label": "HATA"},
        }
    if r == "Waiting" or "WaitingToBeSended" in o or "IsWaiting" in o:
        return {
            "steps": ["done", "done", "now", ""],
            "pipelineLabel": "GÖNDERİLİYOR",
            "pipelineError": False,
            "rejected": False,
            "response": {"variant": "info", "label": "BEKLİYOR"},
        }
    # İletildi / başarıyla gönderildi
    if "TransferredToReceiverSuccessfully" in o or r == "Succeed":
        if a == "accepted":
            resp = {"variant": "success", "label": "KABUL"}
        elif a == "rejected":
            resp = {"variant": "danger", "label": "RED"}
        elif a == "waiting":
            resp = {"variant": "warning", "label": "YANIT BEKLİYOR"}
        else:
            resp = None
        return {
            "steps": ["done", "done", "done", "done"],
            "pipelineLabel": "GÖNDERİLDİ",
            "pipelineError": False,
            "rejected": False,
            "response": resp,
        }
    return {
        "steps": ["done", "", "", ""],
        "pipelineLabel": (r or o or "—").upper()[:14],
        "pipelineError": False,
        "rejected": False,
        "response": None,
    }


def _map_item(it: dict[str, Any]) -> dict[str, Any]:
    cp = it.get("accountingCustomerParty") or {}
    env = it.get("outgoingEnvelope") or {}
    uuid_full = it.get("id") or ""
    dtype, type_pill = _doc_type(it.get("profileId"))
    status = _map_status(it.get("outgoingStatus"), it.get("recordStatus"), it.get("documentAnswer"))
    return {
        "id": uuid_full,
        "no": it.get("documentNumber") or "—",
        "date": _fmt_date(it.get("issueDate") or it.get("createdAt")),
        "type": dtype,
        "typePill": type_pill,
        "customer": cp.get("partyName") or "—",
        "customerCode": cp.get("alias") or "",
        "vkn": cp.get("partyIdentification") or "—",
        "amount": _fmt_amount(it.get("payableAmount"), it.get("documentCurrencyCode")),
        "amountRaw": float(it.get("payableAmount") or 0),
        "uuid": _short_uuid(uuid_full),
        "uuidFull": uuid_full,
        "envNo": env.get("instanceIdentifier") or env.get("code") or "—",
        "errorDescription": it.get("errorDescription"),
        **status,
    }


"""NES'in GERÇEKTEN uyguladığı sıralama seçenekleri (probe ile doğrulandı).

Beyaz liste şart: NES tanımadığı `sort` değerinde hata vermez, sessizce yok sayar —
kullanıcı "tarihe göre sırala" der, liste değişmez, kimse fark etmez.
"""
EBELGE_SORTS: dict[str, str] = {
    "date_desc": "createdAt desc",
    "date_asc": "createdAt asc",
    "issue_desc": "issueDate desc",
    "no_asc": "documentNumber asc",
}


def _list_params(
    *,
    page: int,
    page_size: int,
    sort: str | None,
    search: str | None,
    document_number: str | None,
    start_date: str | None,
    end_date: str | None,
    invoice_status: str | None,
) -> dict[str, Any]:
    """NES liste sorgusu — parametre adları probe ile DOĞRULANDI (2026-07-17).

    Çalışanlar: `startDate`/`endDate`, `invoiceStatus`, `company`, `documentNumber`, `sort`.
    Yok sayılanlar (denendi, sessizce göz ardı edildi): issueDateStart/End, dateFrom/To,
    minIssueDate/maxIssueDate, createdAtStart/End, recordStatus, outgoingStatus.
    """
    params: dict[str, Any] = {
        "page": page,
        "pageSize": page_size,
        "sort": EBELGE_SORTS.get(sort or "date_desc", EBELGE_SORTS["date_desc"]),
    }
    if document_number:
        params["documentNumber"] = document_number
    if search:
        params["company"] = search
    if start_date:
        params["startDate"] = start_date
    if end_date:
        params["endDate"] = end_date
    if invoice_status:
        params["invoiceStatus"] = invoice_status
    return params


async def list_outgoing(
    *,
    base_url: str | None,
    api_key: str,
    page: int = 1,
    page_size: int = 25,
    search: str | None = None,
    document_number: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    invoice_status: str | None = None,
    sort: str | None = None,
) -> dict[str, Any]:
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    params = _list_params(
        page=page,
        page_size=page_size,
        sort=sort,
        search=search,
        document_number=document_number,
        start_date=start_date,
        end_date=end_date,
        invoice_status=invoice_status,
    )
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.get(f"{base}{_LIST_PATH}", params=params, headers=headers)
    resp.raise_for_status()
    payload = resp.json()
    rows = payload.get("data") or []
    return {
        "items": [_map_item(r) for r in rows],
        "total": payload.get("totalCount", len(rows)),
        "page": payload.get("page", page),
        "pageSize": payload.get("pageSize", page_size),
    }


def _map_draft_item(it: dict[str, Any]) -> dict[str, Any]:
    """Taslak satırı — GİB'e gitmemiş belge.

    Ana giden listesindeki durum eşlemesi taslaklar için yanıltıcı olur (NES
    taslakta da outgoingStatus/recordStatus='Waiting' döndürür → 'GÖNDERİLİYOR'
    görünürdü). Taslakta yalnız ilk adım tamam; zarf/yanıt yok.
    """
    item = _map_item(it)
    item.update(
        {
            "draft": True,
            "steps": ["done", "", "", ""],
            "pipelineLabel": "TASLAK",
            "pipelineError": False,
            "rejected": False,
            "response": None,
            "envNo": "—",
        }
    )
    return item


async def list_drafts(
    *,
    base_url: str | None,
    api_key: str,
    page: int = 1,
    page_size: int = 25,
    search: str | None = None,
    document_number: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    sort: str | None = None,
) -> dict[str, Any]:
    """NES taslak listesi — `/outgoing/invoices/drafts` (GİB'e henüz gönderilmemiş)."""
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    # Taslakta durum filtresi anlamsız (hepsi gönderilmemiş) → invoice_status geçilmez.
    params = _list_params(
        page=page,
        page_size=page_size,
        sort=sort,
        search=search,
        document_number=document_number,
        start_date=start_date,
        end_date=end_date,
        invoice_status=None,
    )
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.get(f"{base}{_DRAFTS_PATH}", params=params, headers=headers)
    resp.raise_for_status()
    payload = resp.json()
    rows = payload.get("data") or []
    return {
        "items": [_map_draft_item(r) for r in rows],
        "total": payload.get("totalCount", len(rows)),
        "page": payload.get("page", page),
        "pageSize": payload.get("pageSize", page_size),
    }


_HISTORY_DOT = {"Error": "err", "Warning": "warn", "Success": "success", "Info": "primary"}


def _detail_info(d: dict[str, Any]) -> list[dict[str, Any]]:
    env = d.get("outgoingEnvelope") or {}
    cur = d.get("documentCurrencyCode")
    return [
        {"k": "Belge no", "v": d.get("documentNumber") or "—", "mono": True},
        {"k": "UUID", "v": d.get("id") or "—", "mono": True},
        {"k": "Zarf no", "v": env.get("instanceIdentifier") or env.get("code") or "—", "mono": True},
        {"k": "Profil", "v": d.get("profileId") or "—"},
        {"k": "Fatura tipi", "v": d.get("invoiceTypeCode") or "—"},
        {"k": "Para birimi", "v": cur or "—", "mono": True},
        {"k": "Mal/Hizmet", "v": _fmt_amount(d.get("taxExclusiveAmount"), cur)},
        {"k": "KDV", "v": _fmt_amount(d.get("taxTotalAmount"), cur)},
        {"k": "Ödenecek", "v": _fmt_amount(d.get("payableAmount"), cur)},
        {"k": "Durum", "v": d.get("outgoingStatus") or d.get("recordStatus") or "—"},
    ]


async def get_outgoing_drawer(*, base_url: str | None, api_key: str, uuid: str) -> dict[str, Any]:
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        det_resp = await client.get(f"{base}{_LIST_PATH}/{uuid}", headers=headers)
        det_resp.raise_for_status()
        detail = det_resp.json()
        his_resp = await client.get(
            f"{base}{_LIST_PATH}/{uuid}/histories",
            params={"page": 1, "pageSize": 50, "sort": "createdAt desc"},
            headers=headers,
        )
        his_resp.raise_for_status()
        his = his_resp.json()

    events = [
        {
            "dot": _HISTORY_DOT.get(h.get("entryType"), "primary"),
            "title": h.get("message") or "",
            "time": _fmt_datetime(h.get("createdAt")),
        }
        for h in (his.get("data") or [])
    ]
    return {"info": _detail_info(detail), "timeline": events}


async def get_outgoing_html(*, base_url: str | None, api_key: str, uuid: str) -> str:
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "text/html"}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.get(f"{base}{_LIST_PATH}/{uuid}/html", headers=headers)
    resp.raise_for_status()
    return resp.text


# ─────────────────────────── Hata kuyruğu + Genel bakış ───────────────────────────

async def list_errors(*, base_url: str | None, api_key: str, page_size: int = 100) -> dict[str, Any]:
    """Giden belgelerden hatalı/red olanları hata kuyruğu satırına map'ler."""
    res = await list_outgoing(base_url=base_url, api_key=api_key, page=1, page_size=page_size)
    errors = []
    for it in res["items"]:
        if not it.get("rejected"):
            continue
        errors.append(
            {
                "id": it["id"],
                "no": it["no"],
                "type": it["type"],
                "typePill": it["typePill"],
                "customer": it["customer"],
                "code": "—",
                "description": it.get("errorDescription") or "Zarf alıcı tarafından hatalı bulundu / GİB reddi.",
                "firstAttempt": it["date"],
                "attempts": "—",
                "attemptVariant": "danger",
                "actionLabel": "İncele",
                "rejected": True,
            }
        )
    return {"items": errors, "total": len(errors)}


async def overview_metrics(*, base_url: str | None, api_key: str) -> dict[str, Any]:
    """Giden/gelen toplam + tip/durum dağılımı + son işlemler (gerçek veriden)."""
    out = await list_outgoing(base_url=base_url, api_key=api_key, page=1, page_size=100)
    inc = await list_incoming(base_url=base_url, api_key=api_key, page=1, page_size=1)
    items = out["items"]
    e_fatura = sum(1 for i in items if i["type"] == "e-Fatura")
    e_arsiv = sum(1 for i in items if i["type"] == "e-Arşiv")
    approved = sum(1 for i in items if i["pipelineLabel"] == "GÖNDERİLDİ")
    processing = sum(1 for i in items if i["pipelineLabel"] == "GÖNDERİLİYOR")
    errors = sum(1 for i in items if i.get("rejected"))
    recent = [
        {
            "no": i["no"],
            "customer": i["customer"],
            "amount": i["amount"],
            "label": i["pipelineLabel"],
            "type": i["type"],
            "rejected": bool(i.get("rejected")),
        }
        for i in items[:6]
    ]
    return {
        "outgoingTotal": out["total"],
        "incomingTotal": inc["total"],
        "eFatura": e_fatura,
        "eArsiv": e_arsiv,
        "approved": approved,
        "processing": processing,
        "errors": errors,
        "sampleSize": len(items),
        "recent": recent,
    }


# ─────────────────────────── Mükellef sorgu ───────────────────────────

_USERS_PATH = "/einvoice/v1/users"


async def query_taxpayer(*, base_url: str | None, api_key: str, identifier: str) -> dict[str, Any]:
    """VKN/TCKN ile GİB e-Fatura mükellef sorgusu. Mükellef değilse found=False."""
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.get(f"{base}{_USERS_PATH}/{identifier}/All", headers=headers)
    if resp.status_code == 404:
        return {"found": False, "identifier": identifier}
    resp.raise_for_status()
    d = resp.json()
    aliases = d.get("aliases") or []
    pk = [a for a in aliases if a.get("type") == "Pk"]
    gb = [a for a in aliases if a.get("type") == "Gb"]
    return {
        "found": True,
        "identifier": d.get("identifier") or identifier,
        "title": d.get("title") or "—",
        "type": d.get("type") or "—",
        "firstCreationTime": _fmt_date(d.get("firstCreationTime")),
        "isEInvoice": len(pk) > 0,
        "pkCount": len(pk),
        "gbCount": len(gb),
        "defaultPk": pk[0]["alias"] if pk else None,
        "defaultGb": gb[0]["alias"] if gb else None,
    }


# ─────────────────────────── Gelen (incoming) ───────────────────────────

_INCOMING_PATH = "/einvoice/v1/incoming/invoices"


def _incoming_remaining(created_at: str | None, scenario: str, answer: str | None) -> tuple[str, str]:
    """Ticari + yanıt bekleyen için GİB 8 günlük yanıt süresini (yaklaşık) hesaplar."""
    a = (answer or "").lower()
    if scenario != "TICARI" or a not in ("none", "waiting", ""):
        return ("— otomatik —" if scenario == "TEMEL" else "—", "muted")
    try:
        dt = datetime.fromisoformat((created_at or "").replace("Z", "")[:26])
    except (ValueError, TypeError):
        return ("—", "muted")
    delta = (dt + timedelta(days=8)) - datetime.now()
    if delta.total_seconds() <= 0:
        return ("— süre doldu —", "critical")
    days = delta.days
    hours = delta.seconds // 3600
    if days < 1:
        return (f"{hours} sa", "critical")
    if days < 3:
        return (f"{days} gün {hours} sa", "warning")
    return (f"{days} gün {hours} sa", "normal")


def _incoming_status(profile: str | None, answer: str | None) -> tuple[str, dict[str, str], bool]:
    scenario = "TICARI" if "TICARI" in (profile or "").upper() else "TEMEL"
    a = (answer or "").lower()
    if a == "accepted":
        return scenario, {"variant": "success", "label": "KABUL"}, False
    if a == "rejected":
        return scenario, {"variant": "danger", "label": "RED"}, False
    if scenario == "TICARI":
        return scenario, {"variant": "warning", "label": "YANIT BEKLİYOR"}, True
    return scenario, {"variant": "info", "label": "KAYDEDİLDİ"}, False


def _map_incoming(it: dict[str, Any]) -> dict[str, Any]:
    sp = it.get("accountingSupplierParty") or {}
    profile = it.get("profileId")
    answer = it.get("documentAnswer")
    scenario, status, actionable = _incoming_status(profile, answer)
    remaining, rvar = _incoming_remaining(it.get("createdAt"), scenario, answer)
    dtype, type_pill = _doc_type(profile)
    return {
        "id": it.get("id") or "",
        "no": it.get("documentNumber") or "—",
        "date": _fmt_datetime(it.get("createdAt")) or _fmt_date(it.get("issueDate")),
        "sender": sp.get("partyName") or "—",
        "senderCode": sp.get("alias") or "",
        "vkn": sp.get("partyIdentification") or "—",
        "type": dtype,
        "typePill": type_pill,
        "amount": _fmt_amount(it.get("payableAmount"), it.get("documentCurrencyCode")),
        "scenario": scenario,
        "remaining": remaining,
        "remainingVariant": rvar,
        "status": status,
        "actionable": actionable,
        "rowVariant": "warning" if rvar == "critical" else None,
        "uuidFull": it.get("id") or "",
    }


async def get_supplier_info(*, base_url: str | None, api_key: str, vkn: str) -> dict[str, Any]:
    """Gönderici (kendi) ünvan + varsayılan Gb etiketini NES'ten çeker (UBL supplier için)."""
    info = await query_taxpayer(base_url=base_url, api_key=api_key, identifier=vkn)
    return {"title": info.get("title") if info.get("found") else None, "gb_alias": info.get("defaultGb")}


async def create_document(
    *,
    base_url: str | None,
    api_key: str,
    xml: str,
    sender_alias: str,
    is_direct_send: bool,
    source_app: str = "RUN ERP",
) -> dict[str, Any]:
    """UBL-TR belgeyi NES'e yükler. is_direct_send=False → TASLAK (GİB'e gitmez)."""
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    files = {"File": ("invoice.xml", xml.encode("utf-8"), "application/xml")}
    data = {
        "SenderAlias": sender_alias or "",
        "IsDirectSend": "true" if is_direct_send else "false",
        "PreviewType": "None",
        "SourceApp": source_app,
        "AutoSaveCompany": "true",
    }
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.post(f"{base}/einvoice/v1/uploads/document", data=data, files=files, headers=headers)
    try:
        body = resp.json()
    except ValueError:
        body = {"raw": resp.text[:800]}
    uuid_val = None
    if isinstance(body, dict):
        uuid_val = body.get("uuid") or body.get("documentUUID") or body.get("id")
    return {"status": resp.status_code, "uuid": uuid_val, "body": body}


async def send_drafts(*, base_url: str | None, api_key: str, uuids: list[str]) -> dict[str, Any]:
    """Taslak belgeleri resmileştirip GİB'e gönderir."""
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.post(f"{base}/einvoice/v1/uploads/draft/send", json=uuids, headers=headers)
    try:
        body = resp.json()
    except ValueError:
        body = {"raw": resp.text[:800]}
    return {"status": resp.status_code, "body": body}


async def preview_document(*, base_url: str | None, api_key: str, xml: str) -> dict[str, Any]:
    """UBL-TR XML'i NES'e önizleme için yükler (kaydetmez/göndermez). Doğrulama amaçlı."""
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    files = {"File": ("invoice.xml", xml.encode("utf-8"), "application/xml")}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.post(f"{base}/einvoice/v1/uploads/document/preview", files=files, headers=headers)
    try:
        body = resp.json()
    except ValueError:
        body = {"raw": resp.text[:800]}
    return {"status": resp.status_code, "body": body}


def _incoming_detail_info(d: dict[str, Any]) -> list[dict[str, Any]]:
    sp = d.get("accountingSupplierParty") or {}
    env = d.get("incomingEnvelope") or {}
    cur = d.get("documentCurrencyCode")
    return [
        {"k": "Belge no", "v": d.get("documentNumber") or "—", "mono": True},
        {"k": "UUID", "v": d.get("id") or "—", "mono": True},
        {"k": "Gönderen", "v": sp.get("partyName") or "—"},
        {"k": "Gönderen VKN", "v": sp.get("partyIdentification") or "—", "mono": True},
        {"k": "Zarf no", "v": env.get("instanceIdentifier") or env.get("code") or "—", "mono": True},
        {"k": "Profil", "v": d.get("profileId") or "—"},
        {"k": "Para birimi", "v": cur or "—", "mono": True},
        {"k": "Mal/Hizmet", "v": _fmt_amount(d.get("taxExclusiveAmount"), cur)},
        {"k": "KDV", "v": _fmt_amount(d.get("taxTotalAmount"), cur)},
        {"k": "Ödenecek", "v": _fmt_amount(d.get("payableAmount"), cur)},
        {"k": "Yanıtımız", "v": d.get("documentAnswer") or "—"},
    ]


async def get_incoming_drawer(*, base_url: str | None, api_key: str, uuid: str) -> dict[str, Any]:
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        det = await client.get(f"{base}{_INCOMING_PATH}/{uuid}", headers=headers)
        det.raise_for_status()
        detail = det.json()
        his = await client.get(
            f"{base}{_INCOMING_PATH}/{uuid}/histories",
            params={"page": 1, "pageSize": 50, "sort": "createdAt desc"},
            headers=headers,
        )
        his.raise_for_status()
        hbody = his.json()
    events = [
        {
            "dot": _HISTORY_DOT.get(h.get("entryType"), "primary"),
            "title": h.get("message") or "",
            "time": _fmt_datetime(h.get("createdAt")),
        }
        for h in (hbody.get("data") or [])
    ]
    return {"info": _incoming_detail_info(detail), "timeline": events}


async def download_file(
    *, base_url: str | None, api_key: str, direction: str, uuid: str, kind: str,
) -> tuple[bytes, str]:
    """NES'ten belge dosyasını (pdf/xml/envelope) ham olarak çeker → (içerik, content-type)."""
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    path = f"/einvoice/v1/{direction}/invoices/{uuid}/{kind}"
    headers = {"Authorization": f"Bearer {api_key}"}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.get(f"{base}{path}", headers=headers)
    resp.raise_for_status()
    return resp.content, resp.headers.get("content-type", "application/octet-stream")


async def get_incoming_html(*, base_url: str | None, api_key: str, uuid: str) -> str:
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "text/html"}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.get(f"{base}{_INCOMING_PATH}/{uuid}/html", headers=headers)
    resp.raise_for_status()
    return resp.text


async def answer_incoming(
    *,
    base_url: str | None,
    api_key: str,
    uuid: str,
    decision: str,
    note: str | None = None,
) -> dict[str, Any]:
    """Gelen ticari faturaya GİB sistem yanıtı (KABUL/RED) gönderir."""
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    body = {"incomingInvoiceAnswerParameter": decision, "answerNote": note or ""}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.post(f"{base}{_INCOMING_PATH}/{uuid}/documentAnswer", json=body, headers=headers)
    resp.raise_for_status()
    return {"ok": True, "status": resp.status_code, "decision": decision}


async def list_incoming(
    *,
    base_url: str | None,
    api_key: str,
    page: int = 1,
    page_size: int = 25,
    search: str | None = None,
    document_number: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    sort: str | None = None,
) -> dict[str, Any]:
    base = (base_url or _DEFAULT_BASE).rstrip("/")
    params = _list_params(
        page=page,
        page_size=page_size,
        sort=sort,
        search=search,
        document_number=document_number,
        start_date=start_date,
        end_date=end_date,
        invoice_status=None,
    )
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.get(f"{base}{_INCOMING_PATH}", params=params, headers=headers)
    resp.raise_for_status()
    payload = resp.json()
    rows = payload.get("data") or []
    return {
        "items": [_map_incoming(r) for r in rows],
        "total": payload.get("totalCount", len(rows)),
        "page": payload.get("page", page),
        "pageSize": payload.get("pageSize", page_size),
    }
