#!/usr/bin/env python3
"""Satış süreci uçtan-uca CANLI API testi (script katmanı).

Senaryolar `docs/qa/satis-surec-test-senaryolari.md` ile aynıdır (SAT-01..SAT-12 + negatifler).
Çalışan docker yığınına (backend :8000) karşı tam HTTP yığınını test eder: auth + middleware +
servis + DB + voucher. Kendi belgelerini oluşturur ve sonda temizler (stok/cari geri alınır).

Kullanım:
    python docs/qa/scripts/sales_e2e_api.py                 # tüm senaryolar
    python docs/qa/scripts/sales_e2e_api.py --only SAT-01,SAT-08
    python docs/qa/scripts/sales_e2e_api.py --no-cleanup    # belgeleri bırak (hata ayıklama)
    python docs/qa/scripts/sales_e2e_api.py --base-url http://localhost:8000 \
        --email claudeqa@gmail.com --password 'Test1234!'

Gereksinim: httpx (host'ta mevcut). Test kullanıcısı omer tenant'ında olmalı.
"""
from __future__ import annotations

import argparse
import base64
import json
import sys
import traceback
import uuid
from dataclasses import dataclass, field
from datetime import date

import httpx

# Windows konsolu (cp1254) unicode (→ ✓ ═) basamaz; UTF-8'e çevir.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    except Exception:
        pass

DEFAULT_BASE_URL = "http://localhost:8000"
DEFAULT_EMAIL = "claudeqa@gmail.com"
DEFAULT_PASSWORD = "Test1234!"
TODAY = date.today().isoformat()

# Test belgelerini işaretlemek için (temizlikte tanımak / gerçek veriden ayırmak):
MARK = "[E2E-SALES-TEST]"


# ───────────────────────── HTTP istemci ─────────────────────────
class Api:
    def __init__(self, base_url: str, token: str, tenant_id: str) -> None:
        self._c = httpx.Client(
            base_url=base_url.rstrip("/"),
            headers={
                "Authorization": f"Bearer {token}",
                "X-Tenant-ID": tenant_id,
                "Content-Type": "application/json",
            },
            timeout=60.0,
        )

    def _req(self, method: str, path: str, **kw):
        r = self._c.request(method, path, **kw)
        if r.status_code >= 400:
            try:
                body = r.json()
            except Exception:
                body = r.text
            raise ApiError(method, path, r.status_code, body)
        if r.status_code == 204 or not r.content:
            return None
        return r.json()

    def get(self, path, **kw):
        return self._req("GET", path, **kw)

    def post(self, path, json_body=None, **kw):
        return self._req("POST", path, json=json_body, **kw)

    def put(self, path, json_body=None, **kw):
        return self._req("PUT", path, json=json_body, **kw)

    def delete(self, path, **kw):
        return self._req("DELETE", path, **kw)

    def close(self):
        self._c.close()


class ApiError(Exception):
    def __init__(self, method, path, status, body):
        self.status = status
        self.body = body
        super().__init__(f"{method} {path} -> HTTP {status}: {body}")


def data_of(resp):
    """APIResponse zarfından `data` alanını çıkar."""
    if isinstance(resp, dict) and "data" in resp:
        return resp["data"]
    return resp


def num(x):
    """Decimal/str/sayı alanları float'a çevir (miktar karşılaştırmaları için)."""
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


# ───────────────────────── Auth ─────────────────────────
def login(base_url: str, email: str, password: str) -> tuple[str, str]:
    """Login → (access_token, tenant_id). tenant_id JWT payload'dan çözülür."""
    with httpx.Client(base_url=base_url.rstrip("/"), timeout=30.0) as c:
        r = c.post("/api/v1/auth/login", json={"email": email, "password": password})
        r.raise_for_status()
        token = data_of(r.json())["access_token"]
    payload_b64 = token.split(".")[1]
    payload_b64 += "=" * (-len(payload_b64) % 4)
    claims = json.loads(base64.urlsafe_b64decode(payload_b64))
    return token, claims["tenant_id"]


# ───────────────────────── Temizlik defteri ─────────────────────────
@dataclass
class Ledger:
    """Oluşturulan belgeler — bağımlılık sırasının TERSİNE silinir."""
    invoices: list[str] = field(default_factory=list)   # standart + serbest + credit note
    deliveries: list[str] = field(default_factory=list)  # normal + iade teslimatı
    orders: list[str] = field(default_factory=list)      # normal + iade siparişi

    def cleanup(self, api: Api, log) -> None:
        # Önce faturalar (stok/voucher geri alır), sonra teslimatlar, sonra siparişler.
        for inv in reversed(self.invoices):
            _try(api.delete, f"/api/v1/sales/invoices/{inv}", log=log, what=f"fatura sil {inv[:8]}")
        for dlv in reversed(self.deliveries):
            _try(api.delete, f"/api/v1/sales/deliveries/{dlv}", log=log, what=f"teslimat sil {dlv[:8]}")
        for o in reversed(self.orders):
            # Onaylı sipariş silmeden önce iptal gerekebilir; DELETE zaten taslak-dışıysa
            # kuralı kendi uygular. Önce cancel deneyip sonra sil.
            _try(api.post, f"/api/v1/sales/orders/{o}/cancel", log=log, what=f"sipariş iptal {o[:8]}", soft=True)
            _try(api.delete, f"/api/v1/sales/orders/{o}", log=log, what=f"sipariş sil {o[:8]}")


def _try(fn, *args, log, what, soft=False, **kw):
    try:
        fn(*args, **kw)
        log(f"    ✓ temizlik: {what}")
    except Exception as e:  # noqa: BLE001
        if not soft:
            log(f"    ! temizlik atlandı ({what}): {e}")


# ───────────────────────── Yardımcılar ─────────────────────────
class Ctx:
    """Senaryolar arasında paylaşılan master veri + temizlik defteri."""
    def __init__(self, api: Api):
        self.api = api
        self.partner_id: str = ""
        self.partner_b_id: str = ""  # ikinci müşteri (gerekirse aynı olabilir)
        self.material_id: str = ""
        self.material_b_id: str = ""
        self.uom_id: str = ""
        self.uom_b_id: str = ""
        self.warehouse_id: str | None = None

    def resolve_master_data(self) -> None:
        partners = data_of(self.api.get("/api/v1/partners")) or []
        customers = [p for p in partners if (p.get("roles") or {}).get("is_customer") or p.get("is_customer")]
        if not customers:
            raise RuntimeError("Müşteri cari bulunamadı (is_customer).")
        self.partner_id = customers[0]["id"]
        self.partner_b_id = customers[0]["id"]  # çoklu-sipariş aynı müşteri ister

        mats = data_of(self.api.get("/api/v1/materials")) or []
        # Yalnız AKTİF + satışı bloklu olmayan malzemeler (pasif/blok guard'ı belgeye eklemeyi
        # reddeder; liste ucu is_active filtrelemediği için pasif malzemeler de dönebiliyor).
        mats = [m for m in mats if m.get("is_active") is not False and not m.get("sales_blocked")]
        # allow_negative_stock + stok yönetimli malzemeler (stok engeline takılmadan akış).
        neg = [m for m in mats if m.get("allow_negative_stock") and m.get("stock_management_enabled")]
        pick = neg or [m for m in mats if m.get("stock_management_enabled")] or mats
        if not pick:
            raise RuntimeError("Uygun malzeme bulunamadı.")
        self.material_id = pick[0]["id"]
        self.uom_id = pick[0].get("sales_unit_of_measure_id") or pick[0].get("base_unit_of_measure_id")
        second = pick[1] if len(pick) > 1 else pick[0]
        self.material_b_id = second["id"]
        self.uom_b_id = second.get("sales_unit_of_measure_id") or second.get("base_unit_of_measure_id")

        whs = data_of(self.api.get("/api/v1/warehouses")) or []
        default_wh = next((w for w in whs if w.get("is_default")), whs[0] if whs else None)
        self.warehouse_id = default_wh["id"] if default_wh else None


# ── sipariş kurucuları ───────────────────────────────────────────
def make_order(ctx: Ctx, led: Ledger, qty, policy, *, price="100", from_quote=False, material=None, uom=None):
    line = {
        "material_id": material or ctx.material_id,
        "unit_of_measure_id": uom or ctx.uom_id,
        "quantity": str(qty),
        "unit_price": price,
        "vat_rate": "20",
        "otv_rate": "0",
    }
    body = {
        "partner_id": ctx.partner_id,
        "order_date": TODAY,
        "currency_code": "TRY",
        "delivery_note_policy": policy,
        "warehouse_id": ctx.warehouse_id,
        "notes": MARK,
        "lines": [line],
    }
    if from_quote:
        body["quote_reference"] = f"{MARK}-Q"
        body["quote_date"] = TODAY
        order = data_of(ctx.api.post("/api/v1/sales/orders/from-quote", body))
    else:
        order = data_of(ctx.api.post("/api/v1/sales/orders", body))
    led.orders.append(order["id"])
    return order


def confirm_order(ctx: Ctx, order_id):
    return data_of(ctx.api.post(f"/api/v1/sales/orders/{order_id}/confirm"))


def get_order(ctx: Ctx, order_id):
    return data_of(ctx.api.get(f"/api/v1/sales/orders/{order_id}"))


def order_line_id(order, idx=0):
    return order["lines"][idx]["id"]


def make_delivery(ctx: Ctx, led: Ledger, order, qty, *, line_idx=0):
    body = {
        "sales_order_id": order["id"],
        "delivery_date": TODAY,
        "note": MARK,
        "warehouse_id": ctx.warehouse_id,
        "lines": [{"sales_order_line_id": order_line_id(order, line_idx), "quantity": str(qty)}],
    }
    dlv = data_of(ctx.api.post("/api/v1/sales/deliveries", body))
    led.deliveries.append(dlv["id"])
    return dlv


def make_invoice(ctx: Ctx, led: Ledger, order, qty, *, delivery_ids=None, order_ids=None, line_idx=0,
                 extra_lines=None):
    lines = [{"sales_order_line_id": order_line_id(order, line_idx), "quantity": str(qty)}]
    if extra_lines:
        lines.extend(extra_lines)
    body = {
        "sales_order_id": order["id"],
        "invoice_date": TODAY,
        "note": MARK,
        "warehouse_id": ctx.warehouse_id,
        "lines": lines,
    }
    if delivery_ids:
        body["sales_delivery_ids"] = delivery_ids
    if order_ids:
        body["sales_order_ids"] = order_ids
    inv = data_of(ctx.api.post("/api/v1/sales/invoices", body))
    led.invoices.append(inv["id"])
    return inv


# ───────────────────────── Senaryolar ─────────────────────────
def sat_01(ctx, led, A):
    """Teklif → Sipariş → Tam Teslimat → Tam Fatura (REQUIRED)."""
    o = make_order(ctx, led, 10, "REQUIRED", from_quote=True)
    A.eq(o["status"], "DRAFT", "yeni sipariş DRAFT")
    o = confirm_order(ctx, o["id"]); A.eq(o["status"], "CONFIRMED", "onay sonrası CONFIRMED")
    make_delivery(ctx, led, o, 10)
    o = get_order(ctx, o["id"]); A.eq(o["status"], "DELIVERED", "tam teslim sonrası DELIVERED")
    inv = make_invoice(ctx, led, o, 10, delivery_ids=[led.deliveries[-1]])
    A.eq(inv["status"], "POSTED", "fatura POSTED")
    o = get_order(ctx, o["id"]); A.eq(o["status"], "INVOICED", "tam fatura sonrası INVOICED")


def sat_02(ctx, led, A):
    """Kısmi teslimatlar → Tam Fatura (REQUIRED)."""
    o = make_order(ctx, led, 10, "REQUIRED", from_quote=True)
    o = confirm_order(ctx, o["id"])
    d1 = make_delivery(ctx, led, o, 4)
    o = get_order(ctx, o["id"]); A.eq(o["status"], "PARTIALLY_DELIVERED", "kısmi teslim → PARTIALLY_DELIVERED")
    d2 = make_delivery(ctx, led, o, 6)
    o = get_order(ctx, o["id"]); A.eq(o["status"], "DELIVERED", "kalan teslim → DELIVERED")
    inv = make_invoice(ctx, led, o, 10, delivery_ids=[d1["id"], d2["id"]])
    A.eq(inv["status"], "POSTED", "tek fatura iki teslimat POSTED")
    o = get_order(ctx, o["id"]); A.eq(o["status"], "INVOICED", "tam fatura → INVOICED")


def sat_03(ctx, led, A):
    """Kısmi teslimatlar → Kısmi Fatura (REQUIRED)."""
    o = make_order(ctx, led, 10, "REQUIRED", from_quote=True)
    o = confirm_order(ctx, o["id"])
    d1 = make_delivery(ctx, led, o, 4)
    d2 = make_delivery(ctx, led, o, 6)
    o = get_order(ctx, o["id"])
    make_invoice(ctx, led, o, 4, delivery_ids=[d1["id"]])
    o = get_order(ctx, o["id"]); A.eq(o["status"], "PARTIALLY_INVOICED", "kısmi fatura → PARTIALLY_INVOICED")
    make_invoice(ctx, led, o, 6, delivery_ids=[d2["id"]])
    o = get_order(ctx, o["id"]); A.eq(o["status"], "INVOICED", "kalan fatura → INVOICED")


def sat_04(ctx, led, A):
    """Direkt fatura (NOT_USED, teslimatsız)."""
    o = make_order(ctx, led, 5, "NOT_USED", from_quote=True)
    o = confirm_order(ctx, o["id"])
    inv = make_invoice(ctx, led, o, 5)
    A.eq(inv["status"], "POSTED", "direkt fatura POSTED")
    o = get_order(ctx, o["id"]); A.eq(o["status"], "INVOICED", "direkt fatura → INVOICED")


def sat_05(ctx, led, A):
    """Kısmi birden fazla fatura (NOT_USED)."""
    o = make_order(ctx, led, 10, "NOT_USED", from_quote=True)
    o = confirm_order(ctx, o["id"])
    make_invoice(ctx, led, o, 4)
    o = get_order(ctx, o["id"]); A.eq(o["status"], "PARTIALLY_INVOICED", "ilk kısmi fatura → PARTIALLY_INVOICED")
    make_invoice(ctx, led, o, 6)
    o = get_order(ctx, o["id"]); A.eq(o["status"], "INVOICED", "ikinci fatura → INVOICED")


def sat_06(ctx, led, A):
    """Birden fazla sipariş → Tek fatura (NOT_USED)."""
    oa = make_order(ctx, led, 3, "NOT_USED", from_quote=True)
    oa = confirm_order(ctx, oa["id"])
    ob = make_order(ctx, led, 7, "NOT_USED", from_quote=True)
    ob = confirm_order(ctx, ob["id"])
    extra = [{"sales_order_line_id": order_line_id(ob, 0), "quantity": "7"}]
    inv = make_invoice(ctx, led, oa, 3, order_ids=[oa["id"], ob["id"]], extra_lines=extra)
    A.eq(inv["status"], "POSTED", "çoklu-sipariş fatura POSTED")
    oa = get_order(ctx, oa["id"]); A.eq(oa["status"], "INVOICED", "A sipariş → INVOICED")
    ob = get_order(ctx, ob["id"]); A.eq(ob["status"], "INVOICED", "B sipariş → INVOICED")


def sat_07(ctx, led, A):
    """Direkt sipariş üzerinden (teklifsiz): bir REQUIRED + bir NOT_USED varyant."""
    # REQUIRED varyant
    o = make_order(ctx, led, 5, "REQUIRED", from_quote=False)
    o = confirm_order(ctx, o["id"])
    A.eq(o.get("quote_reference") or "", "", "teklifsiz: quote_reference boş")
    make_delivery(ctx, led, o, 5)
    o = get_order(ctx, o["id"])
    inv = make_invoice(ctx, led, o, 5, delivery_ids=[led.deliveries[-1]])
    A.eq(inv["status"], "POSTED", "teklifsiz REQUIRED fatura POSTED")
    # NOT_USED varyant
    o2 = make_order(ctx, led, 5, "NOT_USED", from_quote=False)
    o2 = confirm_order(ctx, o2["id"])
    inv2 = make_invoice(ctx, led, o2, 5)
    A.eq(inv2["status"], "POSTED", "teklifsiz NOT_USED fatura POSTED")


def sat_08(ctx, led, A):
    """Serbest fatura."""
    body = {
        "partner_id": ctx.partner_id,
        "invoice_date": TODAY,
        "currency_code": "TRY",
        "note": MARK,
        "warehouse_id": ctx.warehouse_id,
        "lines": [{
            "line_no": 1,
            "material_id": ctx.material_id,
            "unit_of_measure_id": ctx.uom_id,
            "quantity": "2",
            "unit_price": "100",
            "vat_rate": "20",
            "otv_rate": "0",
        }],
    }
    draft = data_of(ctx.api.post("/api/v1/sales/invoices/standalone", body))
    led.invoices.append(draft["id"])
    A.eq(draft["status"], "DRAFT", "serbest taslak DRAFT")
    posted = data_of(ctx.api.post(f"/api/v1/sales/invoices/{draft['id']}/post"))
    A.eq(posted["status"], "POSTED", "serbest fatura POSTED")


# ── iade yardımcıları ─────────────────────────────────────────────
def make_source_invoice(ctx, led, qty, policy):
    """İadeler için POSTED kaynak fatura üretir; (order, invoice) döner."""
    o = make_order(ctx, led, qty, policy, from_quote=False)
    o = confirm_order(ctx, o["id"])
    if policy == "REQUIRED":
        make_delivery(ctx, led, o, qty)
        o = get_order(ctx, o["id"])
        inv = make_invoice(ctx, led, o, qty, delivery_ids=[led.deliveries[-1]])
    else:
        inv = make_invoice(ctx, led, o, qty)
    return o, inv


def returnable_lines(ctx, invoice_id):
    return data_of(ctx.api.get(f"/api/v1/sales/invoices/{invoice_id}/returnable-lines")) or []


def make_return_order(ctx, led, source_invoice_id):
    ro = data_of(ctx.api.post("/api/v1/sales/orders/return-draft",
                              {"source_invoice_id": source_invoice_id}))
    led.orders.append(ro["id"])
    return ro


def make_credit_note(ctx, led, source_invoice_id, lines, *, return_order_id=None, return_reason=None):
    body = {
        "source_invoice_id": source_invoice_id,
        "invoice_date": TODAY,
        "note": MARK,
        "lines": lines,
    }
    if return_order_id:
        body["return_order_id"] = return_order_id
    if return_reason:
        body["return_reason"] = return_reason
    cn = data_of(ctx.api.post("/api/v1/sales/invoices/credit-notes/draft", body))
    led.invoices.append(cn["id"])
    cn = data_of(ctx.api.post(f"/api/v1/sales/invoices/{cn['id']}/credit-note/post"))
    return cn


def sat_09(ctx, led, A):
    """İade siparişi → teslimat → (tam) iade faturası (REQUIRED)."""
    _, src = make_source_invoice(ctx, led, 10, "REQUIRED")
    A.eq(src["status"], "POSTED", "kaynak fatura POSTED")
    ro = make_return_order(ctx, led, src["id"])
    A.eq((ro.get("order_kind") or "").upper(), "RETURN", "iade siparişi RETURN")
    ro = confirm_order(ctx, ro["id"])
    make_delivery(ctx, led, ro, 10)  # RETURN siparişte 603 girişi
    rlines = returnable_lines(ctx, src["id"])
    A.true(len(rlines) >= 1, "iade edilebilir satır var")
    cn_lines = [{"source_invoice_line_id": rlines[0]["source_invoice_line_id"], "quantity": "10"}]
    cn = make_credit_note(ctx, led, src["id"], cn_lines, return_order_id=ro["id"])
    A.eq(cn["status"], "POSTED", "iade faturası POSTED")
    A.eq((cn.get("invoice_kind") or "").upper(), "CREDIT_NOTE", "iade faturası CREDIT_NOTE")


def sat_10(ctx, led, A):
    """İade siparişi → tam teslimat → kısmi iade faturası (REQUIRED)."""
    _, src = make_source_invoice(ctx, led, 10, "REQUIRED")
    ro = make_return_order(ctx, led, src["id"])
    ro = confirm_order(ctx, ro["id"])
    make_delivery(ctx, led, ro, 10)
    rlines = returnable_lines(ctx, src["id"])
    cn_lines = [{"source_invoice_line_id": rlines[0]["source_invoice_line_id"], "quantity": "4"}]
    cn = make_credit_note(ctx, led, src["id"], cn_lines, return_order_id=ro["id"])
    A.eq(cn["status"], "POSTED", "kısmi iade faturası POSTED")


def sat_11(ctx, led, A):
    """İade siparişi → kısmi teslimat → kısmi iade faturası (REQUIRED)."""
    _, src = make_source_invoice(ctx, led, 10, "REQUIRED")
    ro = make_return_order(ctx, led, src["id"])
    ro = confirm_order(ctx, ro["id"])
    make_delivery(ctx, led, ro, 4)  # kısmi iade teslimatı
    rlines = returnable_lines(ctx, src["id"])
    cn_lines = [{"source_invoice_line_id": rlines[0]["source_invoice_line_id"], "quantity": "4"}]
    cn = make_credit_note(ctx, led, src["id"], cn_lines, return_order_id=ro["id"])
    A.eq(cn["status"], "POSTED", "kısmi teslim+kısmi iade faturası POSTED")


def sat_12(ctx, led, A):
    """İade faturası (direkt, return order yok) — NOT_USED kaynak."""
    _, src = make_source_invoice(ctx, led, 6, "NOT_USED")
    rlines = returnable_lines(ctx, src["id"])
    A.true(len(rlines) >= 1, "iade edilebilir satır var")
    cn_lines = [{"source_invoice_line_id": rlines[0]["source_invoice_line_id"], "quantity": "6"}]
    cn = make_credit_note(ctx, led, src["id"], cn_lines)  # return_order_id YOK → direkt
    A.eq(cn["status"], "POSTED", "direkt iade faturası POSTED")


# ── mockup uyarlaması geliştirmeleri (SAT-13..17) ──────────────────
def sat_13(ctx, led, A):
    """Teslimat taşıma/lojistik + tahmini varış alanları (round-trip)."""
    o = make_order(ctx, led, 6, "REQUIRED", from_quote=False)
    o = confirm_order(ctx, o["id"])
    body = {
        "sales_order_id": o["id"],
        "delivery_date": TODAY,
        "note": MARK,
        "warehouse_id": ctx.warehouse_id,
        "reference_no": "E2E-REF-13",
        "transport_method": "OWN_VEHICLE",
        "driver_name": "E2E Sürücü",
        "driver_phone": "5550001122",
        "vehicle_plate": "34E2E13",
        "vehicle_type": "Kamyon",
        "package_count": 3,
        "gross_weight_kg": "125.50",
        "volume_m3": "2.40",
        "estimated_arrival_at": f"{TODAY}T15:30:00+00:00",
        "lines": [{"sales_order_line_id": order_line_id(o, 0), "quantity": "6"}],
    }
    dlv = data_of(ctx.api.post("/api/v1/sales/deliveries", body))
    led.deliveries.append(dlv["id"])
    A.eq(dlv.get("transport_method"), "OWN_VEHICLE", "transport_method create yanıtında")
    A.eq(dlv.get("vehicle_plate"), "34E2E13", "vehicle_plate create yanıtında")
    A.eq(dlv.get("driver_name"), "E2E Sürücü", "driver_name create yanıtında")
    A.true((dlv.get("estimated_arrival_at") or "") != "", "estimated_arrival_at create yanıtında")
    # GET ile yeniden oku (DB round-trip)
    detail = data_of(ctx.api.get(f"/api/v1/sales/deliveries/{dlv['id']}"))
    A.eq(num(detail.get("package_count")), 3.0, "package_count round-trip")
    A.eq(num(detail.get("gross_weight_kg")), 125.5, "gross_weight_kg round-trip")
    A.eq(detail.get("vehicle_type"), "Kamyon", "vehicle_type round-trip")
    A.true((detail.get("estimated_arrival_at") or "") != "", "estimated_arrival_at round-trip")


def sat_14(ctx, led, A):
    """Sipariş akış özeti (kokpit/liste): türetilen miktarlar + adımlar + filtre."""
    o = make_order(ctx, led, 10, "NOT_USED", from_quote=False)
    o = confirm_order(ctx, o["id"])
    make_invoice(ctx, led, o, 4)  # kısmi fatura
    rows = data_of(ctx.api.get(
        "/api/v1/sales/orders/flow-summary",
        params={"limit": 300, "order_kind": "NORMAL"},
    ))
    item = next((r for r in rows if r["id"] == o["id"]), None)
    A.true(item is not None, "sipariş akış özetinde görünür")
    A.eq((item.get("delivery_note_policy") or "").upper(), "NOT_USED", "akış özeti delivery_note_policy=NOT_USED")
    A.eq(item.get("teslimat_step"), "not_applicable", "NOT_USED → teslimat adımı not_applicable")
    A.eq(item.get("fatura_step"), "partial", "kısmi fatura → fatura adımı partial")
    A.eq(num(item.get("order_total_qty")), 10.0, "order_total_qty=10")
    A.eq(num(item.get("invoiced_total_qty")), 4.0, "invoiced_total_qty=4")
    A.eq(num(item.get("open_total_qty")), 6.0, "open_total_qty=6")
    # Yeni delivery_note_policy filtresi: REQUIRED süzgeci bu NOT_USED siparişi hariç tutar.
    req_rows = data_of(ctx.api.get(
        "/api/v1/sales/orders/flow-summary",
        params={"limit": 300, "delivery_note_policy": "REQUIRED"},
    ))
    A.true(all(r["id"] != o["id"] for r in req_rows), "REQUIRED filtresi NOT_USED siparişi hariç tutar")


def sat_15(ctx, led, A):
    """Hub KPI özeti uç noktası — şekil + ters tarih guard'ı."""
    kpi = data_of(ctx.api.get(
        "/api/v1/sales/hub/kpi-summary",
        params={"date_from": "2000-01-01", "date_to": TODAY},
    ))
    for key in ("period", "open_orders", "invoices", "returns"):
        A.true(isinstance(kpi, dict) and key in kpi, f"KPI özetinde '{key}' bölümü var")
    A.true("count" in kpi["open_orders"], "open_orders.count alanı var")
    A.true("posted_total_try" in kpi["invoices"], "invoices.posted_total_try alanı var")
    # date_to < date_from → 400
    try:
        ctx.api.get("/api/v1/sales/hub/kpi-summary", params={"date_from": TODAY, "date_to": "2000-01-01"})
        A.true(False, "ters tarih aralığı reddedilmeli")
    except ApiError as e:
        A.eq(e.status, 400, "ters tarih aralığı → 400")


def sat_16(ctx, led, A):
    """Sipariş ihtiyaç planı uç noktası — onay sonrası plan şekli."""
    o = make_order(ctx, led, 8, "NOT_USED", from_quote=False)
    o = confirm_order(ctx, o["id"])  # confirm ihtiyaç planını otomatik onaylar
    plan = data_of(ctx.api.get(f"/api/v1/sales/orders/{o['id']}/requirement-plan"))
    A.true(isinstance(plan, dict), "plan yanıtı sözlük")
    A.true("status" in plan, "plan status alanı var")
    A.true(isinstance(plan.get("lines_purchase"), list), "lines_purchase liste")
    A.true(isinstance(plan.get("lines_production"), list), "lines_production liste")
    A.true(str(plan.get("sales_order_id")) == str(o["id"]), "plan sales_order_id eşleşir")


def sat_17(ctx, led, A):
    """İade faturası liste alanları: kaynak fatura belge no + iade nedeni."""
    _, src = make_source_invoice(ctx, led, 5, "NOT_USED")
    rlines = returnable_lines(ctx, src["id"])
    A.true(len(rlines) >= 1, "iade edilebilir satır var")
    reason = f"{MARK} hasarlı ürün"
    cn = make_credit_note(
        ctx, led, src["id"],
        [{"source_invoice_line_id": rlines[0]["source_invoice_line_id"], "quantity": "5"}],
        return_reason=reason,
    )
    A.eq(cn["status"], "POSTED", "iade faturası POSTED")
    rows = data_of(ctx.api.get(
        "/api/v1/sales/invoices",
        params={"invoice_kind": "CREDIT_NOTE", "limit": 300},
    ))
    item = next((r for r in rows if r["id"] == cn["id"]), None)
    A.true(item is not None, "iade faturası listede görünür")
    A.true((item.get("source_invoice_document_no") or "").strip() != "",
           "listede kaynak fatura belge no dolu")
    A.eq(item.get("return_reason"), reason, "listede iade nedeni doğru döner")


SCENARIOS = {
    "SAT-01": sat_01, "SAT-02": sat_02, "SAT-03": sat_03, "SAT-04": sat_04,
    "SAT-05": sat_05, "SAT-06": sat_06, "SAT-07": sat_07, "SAT-08": sat_08,
    "SAT-09": sat_09, "SAT-10": sat_10, "SAT-11": sat_11, "SAT-12": sat_12,
    "SAT-13": sat_13, "SAT-14": sat_14, "SAT-15": sat_15, "SAT-16": sat_16,
    "SAT-17": sat_17,
}


# ───────────────────────── Assert toplayıcı ─────────────────────────
class Asserts:
    def __init__(self, log):
        self.checks = 0
        self.log = log

    def eq(self, got, want, msg):
        self.checks += 1
        if got != want:
            raise AssertionError(f"{msg}: beklenen={want!r} alınan={got!r}")
        self.log(f"    ✓ {msg} ({got})")

    def true(self, cond, msg):
        self.checks += 1
        if not cond:
            raise AssertionError(f"{msg}: koşul yanlış")
        self.log(f"    ✓ {msg}")


# ───────────────────────── Koşucu ─────────────────────────
def run(args) -> int:
    def log(s=""):
        print(s, flush=True)

    log(f"== Satış E2E (canlı API) — {args.base_url} ==")
    token, tenant_id = login(args.base_url, args.email, args.password)
    log(f"  giriş OK · tenant {tenant_id[:8]}")
    api = Api(args.base_url, token, tenant_id)
    ctx = Ctx(api)
    ctx.resolve_master_data()
    log(f"  master: cari {ctx.partner_id[:8]} · malzeme {ctx.material_id[:8]} · depo "
        f"{(ctx.warehouse_id or '-')[:8]}")

    only = None
    if args.only:
        only = {s.strip().upper() for s in args.only.split(",") if s.strip()}
    selected = [k for k in SCENARIOS if (only is None or k in only)]

    results = []
    stop = False
    for sid in selected:
        led = Ledger()
        A = Asserts(log)
        log(f"\n[{sid}] {SCENARIOS[sid].__doc__.splitlines()[0]}")
        try:
            SCENARIOS[sid](ctx, led, A)
            results.append((sid, "PASS", f"{A.checks} kontrol"))
            log(f"  → PASS ({A.checks} kontrol)")
        except Exception as e:  # noqa: BLE001
            results.append((sid, "FAIL", str(e)))
            log(f"  → FAIL: {e}")
            if args.verbose:
                traceback.print_exc()
            if not args.keep_going:
                stop = True
        finally:
            if not args.no_cleanup:
                led.cleanup(api, log)
        if stop:
            break

    api.close()
    return _summary(results, log)


def _summary(results, log) -> int:
    log("\n" + "═" * 50)
    passed = sum(1 for _, st, _ in results if st == "PASS")
    failed = sum(1 for _, st, _ in results if st == "FAIL")
    for sid, st, info in results:
        mark = "✓" if st == "PASS" else "✗"
        log(f"  {mark} {sid:8} {st:5} — {info}")
    log("═" * 50)
    log(f"  TOPLAM: {passed} PASS · {failed} FAIL · {len(results)} senaryo")
    return 0 if failed == 0 else 1


def main() -> int:
    p = argparse.ArgumentParser(description="Satış süreci canlı API E2E testi")
    p.add_argument("--base-url", default=DEFAULT_BASE_URL)
    p.add_argument("--email", default=DEFAULT_EMAIL)
    p.add_argument("--password", default=DEFAULT_PASSWORD)
    p.add_argument("--only", default=None, help="Virgülle ayrılmış senaryo id'leri, ör. SAT-01,SAT-08")
    p.add_argument("--no-cleanup", action="store_true", help="Belgeleri silme (hata ayıklama)")
    p.add_argument("--keep-going", action="store_true", help="Hata olsa da sonraki senaryoya geç")
    p.add_argument("--verbose", action="store_true", help="Hata izini yazdır")
    args = p.parse_args()
    try:
        return run(args)
    except Exception as e:  # noqa: BLE001
        print(f"FATAL: {e}", file=sys.stderr)
        traceback.print_exc()
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
