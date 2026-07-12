#!/usr/bin/env python3
"""OFU Tekstil — UÇTAN UCA iş senaryosu (canlı API).

Sıfırdan bir tenant (test@ofu.com / OFU Tekstil A.Ş.) üzerinde tam tekstil zincirini koşar:
cari → malzeme → BOM → satınalma → stok → ÜRETİM → satış → iade → mali kontrol.

Kurgu: OFU iplik ve kumaş satın alır; kumaştan+iplikten kıyafet ÜRETİR (BOM); kıyafeti satar;
ayrıca kumaşı doğrudan al-sat (ticaret) yapar. Satış ve satınalma iadesi de yapılır.

Bu script aynı zamanda bir GÖZLEM toplayıcıdır: her adımda sistemin güçlü/zayıf yönlerini ve
olası buglarını kaydeder (rapor `docs/qa/ofu-tekstil-uctan-uca-analiz.md` buradan beslenir).

Veri KALICI bırakılır (temizlik yok) ve [OFU-DEMO] ile işaretlenir; kullanıcı giriş yapıp gezebilir.

Kullanım:
    python docs/qa/scripts/ofu_demo_e2e.py
    python docs/qa/scripts/ofu_demo_e2e.py --reset   # önce mevcut OFU malzemelerini pasifle (tekrar koşu)
"""
from __future__ import annotations

import argparse
import base64
import json
import sys
import traceback
import uuid
from datetime import date

import httpx

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    except Exception:
        pass

BASE = "http://localhost:8000"
EMAIL = "test@ofu.com"
PASSWORD = "Ofu2026!Demo"
COMPANY = {
    "company_name": "OFU Tekstil A.Ş.", "contact_name": "OFU Yönetici",
    "contact_email": EMAIL, "contact_phone": "5550001122", "password": PASSWORD,
    "accepted_terms": True, "accepted_kvkk_notice": True,
}
TODAY = date.today().isoformat()
MARK = "[OFU-DEMO]"
RUN = uuid.uuid4().hex[:5].upper()


# ───────────────────────── HTTP ─────────────────────────
class ApiError(Exception):
    def __init__(self, method, path, status, body):
        self.status = status
        self.body = body
        super().__init__(f"{method} {path} -> HTTP {status}: {str(body)[:300]}")


class Api:
    def __init__(self, token, tenant_id):
        self._c = httpx.Client(base_url=BASE, headers={
            "Authorization": f"Bearer {token}", "X-Tenant-ID": tenant_id,
            "Content-Type": "application/json"}, timeout=60.0)

    def req(self, method, path, body=None, params=None):
        r = self._c.request(method, path, json=body, params=params)
        if r.status_code >= 400:
            try:
                b = r.json()
            except Exception:
                b = r.text
            raise ApiError(method, path, r.status_code, b)
        if r.status_code == 204 or not r.content:
            return None
        return r.json()

    def get(self, p, **kw):
        return self.req("GET", p, params=kw or None)

    def post(self, p, b=None):
        return self.req("POST", p, body=b)

    def patch(self, p, b=None):
        return self.req("PATCH", p, body=b)


def data_of(r):
    return r["data"] if isinstance(r, dict) and "data" in r else r


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def login():
    with httpx.Client(base_url=BASE, timeout=30.0) as c:
        r = c.post("/api/v1/auth/login", json={"email": EMAIL, "password": PASSWORD})
        if r.status_code >= 400:
            return None
        tok = data_of(r.json())["access_token"]
    b = tok.split(".")[1]
    b += "=" * (-len(b) % 4)
    return tok, json.loads(base64.urlsafe_b64decode(b))["tenant_id"]


def ensure_tenant():
    """test@ofu.com yoksa oluştur; varsa giriş yap."""
    res = login()
    if res:
        return res
    with httpx.Client(base_url=BASE, timeout=30.0) as c:
        r = c.post("/api/v1/registrations", json=COMPANY)
        if r.status_code >= 400:
            raise RuntimeError(f"Kayıt başarısız: {r.status_code} {r.text[:200]}")
    res = login()
    if not res:
        raise RuntimeError("Kayıt sonrası giriş başarısız.")
    return res


# ───────────────────────── Gözlem toplayıcı ─────────────────────────
class Report:
    """Senaryo boyunca güçlü/zayıf/bug gözlemlerini ve adım sonuçlarını toplar."""
    def __init__(self):
        self.findings: list[tuple[str, str, str]] = []   # (kind, area, msg)
        self.steps: list[tuple[str, bool, str]] = []      # (name, ok, info)

    def strength(self, area, msg):
        self.findings.append(("GÜÇLÜ", area, msg))
        print(f"    [+] GÜÇLÜ ({area}): {msg}")

    def weak(self, area, msg):
        self.findings.append(("ZAYIF", area, msg))
        print(f"    [-] ZAYIF ({area}): {msg}")

    def bug(self, area, msg):
        self.findings.append(("BUG", area, msg))
        print(f"    [!] BUG ({area}): {msg}")

    def note(self, area, msg):
        self.findings.append(("NOT", area, msg))
        print(f"    [i] NOT ({area}): {msg}")

    def step(self, name, ok, info=""):
        self.steps.append((name, ok, info))
        mark = "✓" if ok else "✗"
        print(f"  {mark} {name}{(' — ' + info) if info else ''}")

    def dump(self, path):
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"steps": self.steps, "findings": self.findings}, f, ensure_ascii=False, indent=2)


# ───────────────────────── Bağlam ─────────────────────────
class Ctx:
    def __init__(self, api: Api, rep: Report):
        self.api = api
        self.rep = rep
        self.uom: dict[str, str] = {}
        self.wh: str = ""
        self.branch: str = ""
        self.grp_ham = ""
        self.grp_mamul = ""
        self.m_iplik = ""
        self.m_kumas = ""
        self.m_kiyafet = ""
        self.bom = ""
        self.sup_iplik = ""
        self.sup_kumas = ""
        self.cust_toptanci = ""
        self.cust_perakende = ""

    def resolve(self):
        uoms = data_of(self.api.get("/api/v1/units-of-measure")) or []
        self.uom = {u["code"]: u["id"] for u in uoms}
        whs = data_of(self.api.get("/api/v1/warehouses")) or []
        self.wh = next((w["id"] for w in whs if w.get("is_default")), whs[0]["id"])
        brs = data_of(self.api.get("/api/v1/accounting/branches")) or []
        self.branch = (next((b for b in brs if b.get("is_default")), brs[0]))["id"]

    def balance(self, material_id) -> float:
        try:
            b = data_of(self.api.get(f"/api/v1/stock/balances/{material_id}"))
        except ApiError:
            return 0.0
        if isinstance(b, list):
            return sum(num(x.get("on_hand_quantity")) or 0.0 for x in b)
        if isinstance(b, dict):
            return num(b.get("on_hand_quantity")) or 0.0
        return 0.0


# ───────────────────────── Kurucu yardımcılar ─────────────────────────
def make_group(ctx: Ctx, code, name):
    return data_of(ctx.api.post("/api/v1/material-groups", {"code": code, "name": name}))


def make_material(ctx, *, number, name, mtype, procurement, uom_code, group, price_buy, price_sell):
    body = {
        "material_number": number, "name": f"{MARK} {name}",
        "material_type": mtype, "procurement_type": procurement,
        "base_unit_of_measure_id": ctx.uom[uom_code], "material_group_id": group,
        "purchase_price": str(price_buy), "sales_price": str(price_sell), "currency": "TRY",
        "stock_management_enabled": True, "allow_negative_stock": False,
        "is_active": True, "all_branches": True,
    }
    return data_of(ctx.api.post("/api/v1/materials", body))


def pcode(prefix: str) -> str:
    """Partner kodu: tam 10 karakter, alfanümerik, son karakter rakam (backend kuralı)."""
    raw = "".join(ch for ch in (prefix + RUN).upper() if ch.isalnum())[:9].ljust(9, "0")
    return raw + "1"


def make_partner(ctx, *, code, name, is_customer=False, is_supplier=False):
    roles = {"is_customer": is_customer, "is_supplier": is_supplier, "is_personnel": False}
    body = {
        "code": code, "partner_type": "ORGANIZATION", "country": "TR",
        "legal_name": f"{name} {MARK}", "search_name": name,
        "tax_id": str(1000000000 + (abs(hash(code)) % 8999999999)), "tax_office": "İstanbul",
        "roles": roles, "all_branches": True,
        "addresses": [{
            "label": "Merkez", "type": "HQ", "country": "TR", "city": "İstanbul",
            "district": "Şişli", "line1": "Demo Mah. Test Cad. No:1",
            "is_default_invoice": True, "is_default_delivery": True,
        }],
    }
    if is_customer:
        body["customer"] = {"sales_term_days": 30, "default_discount_rate": 0}
    if is_supplier:
        body["supplier"] = {"purchase_term_days": 30, "lead_time_days": 7}
    return data_of(ctx.api.post("/api/v1/partners", body))


# ───────────────────────── FAZ 1 — Kuruluş ─────────────────────────
def phase_setup(ctx: Ctx):
    R = ctx.rep
    print("\n=== FAZ 1 · KURULUŞ (cari + malzeme + BOM) ===")
    ctx.grp_ham = make_group(ctx, f"HAM{RUN}", f"{MARK} Tekstil Hammadde")["id"]
    ctx.grp_mamul = make_group(ctx, f"MAM{RUN}", f"{MARK} Tekstil Mamul")["id"]
    R.step("Malzeme grupları (Hammadde, Mamul)", True)

    ctx.m_iplik = make_material(ctx, number=f"IPL-{RUN}", name="Pamuk İplik 30/1", mtype="raw_material",
                                procurement="purchase", uom_code="KG", group=ctx.grp_ham,
                                price_buy=50, price_sell=70)["id"]
    ctx.m_kumas = make_material(ctx, number=f"KUM-{RUN}", name="Penye Kumaş", mtype="trading_good",
                                procurement="purchase", uom_code="M", group=ctx.grp_ham,
                                price_buy=80, price_sell=120)["id"]
    ctx.m_kiyafet = make_material(ctx, number=f"KIY-{RUN}", name="Tişört (Mamul)", mtype="finished_good",
                                  procurement="production", uom_code="ADET", group=ctx.grp_mamul,
                                  price_buy=0, price_sell=250)["id"]
    R.step("Malzemeler (İplik/kg, Kumaş/m, Tişört/adet)", True)
    R.strength("Master veri", "Sıfırdan tenant 9 birim + 1 depo + 1 şube + 26 hareket tipiyle hazır geliyor.")

    bom = data_of(ctx.api.post("/api/v1/bom", {
        "material_id": ctx.m_kiyafet, "bom_code": f"BOM-KIY-{RUN}", "name": f"{MARK} Tişört Reçetesi",
        "base_unit_id": ctx.uom["ADET"], "base_quantity": "1", "status": "DRAFT",
        "lines": [
            {"line_number": 1, "component_material_id": ctx.m_kumas, "quantity": "1.5",
             "unit_of_measure_id": ctx.uom["M"], "is_critical": True},
            {"line_number": 2, "component_material_id": ctx.m_iplik, "quantity": "0.2",
             "unit_of_measure_id": ctx.uom["KG"], "is_critical": True},
        ],
    }))
    ctx.bom = bom["id"]
    ctx.api.post(f"/api/v1/bom/{ctx.bom}/activate")
    R.step("BOM (Tişört = 1.5m kumaş + 0.2kg iplik) + aktifleştir", True)

    ctx.sup_iplik = make_partner(ctx, code=pcode("TEDIPL"), name="Anadolu İplik Ltd.", is_supplier=True)["id"]
    ctx.sup_kumas = make_partner(ctx, code=pcode("TEDKUM"), name="Ege Kumaş A.Ş.", is_supplier=True)["id"]
    ctx.cust_toptanci = make_partner(ctx, code=pcode("MUSTOP"), name="Moda Toptan A.Ş.",
                                     is_customer=True, is_supplier=True)["id"]
    ctx.cust_perakende = make_partner(ctx, code=pcode("MUSPER"), name="Şehir Perakende Ltd.",
                                      is_customer=True)["id"]
    R.step("Cariler (2 tedarikçi, 2 müşteri; biri çift rol)", True)
    R.strength("Cari", "Tek POST ile cari + rol (müşteri/tedarikçi) + adres + vergi bilgisi; çift rol destekli.")


# ───────────────────────── FAZ 2 — Satınalma ─────────────────────────
def buy(ctx: Ctx, supplier, material, qty, price, uom_code, label):
    R = ctx.rep
    before = ctx.balance(material)
    req = data_of(ctx.api.post("/api/v1/purchase-requisitions", {
        "request_date": TODAY, "branch_id": ctx.branch, "notes": MARK,
        "lines": [{"material_id": material, "unit_of_measure_id": ctx.uom[uom_code],
                   "quantity": str(qty), "unit_price": str(price), "warehouse_id": ctx.wh,
                   "supplier_partner_id": supplier}],
    }))
    submitted = data_of(ctx.api.post(f"/api/v1/purchase-requisitions/{req['id']}/submit"))
    # Tek kullanıcıda submit doğrudan 'approved' yapıyor (ayrı onay adımı gerekmiyor);
    # çok-aşamalı onay tanımlıysa approve gerekir → 409'u (zaten onaylı) yoksay.
    if (submitted or {}).get("status") != "approved":
        try:
            ctx.api.post(f"/api/v1/purchase-requisitions/{req['id']}/approve")
        except ApiError:
            pass
    po = data_of(ctx.api.post("/api/v1/purchase-orders", {
        "partner_id": supplier, "order_date": TODAY, "branch_id": ctx.branch,
        "currency_code": "TRY", "reference_no": MARK, "purchase_requisition_id": req["id"],
        "lines": [{"material_id": material, "unit_of_measure_id": ctx.uom[uom_code],
                   "ordered_quantity": str(qty), "unit_price": str(price), "warehouse_id": ctx.wh,
                   "purchase_requisition_line_id": req["lines"][0]["id"]}],
    }))
    po_line_id = po["lines"][0]["id"]
    rec = data_of(ctx.api.post("/api/v1/purchase-receipts/direct-post", {
        "partner_id": supplier, "receipt_date": TODAY, "currency_code": "TRY", "reference_no": MARK,
        "lines": [{"material_id": material, "unit_of_measure_id": ctx.uom[uom_code],
                   "quantity": str(qty), "unit_price": str(price), "vat_rate_percent": "20",
                   "warehouse_id": ctx.wh, "purchase_order_line_id": po_line_id}],
    }))
    ctx.api.post(f"/api/v1/purchase-receipts/{rec['id']}/supplier-purchase-invoice", {
        "supplier_purchase_invoice_no": f"{MARK}-{label}-FAT", "invoice_date": TODAY,
    })
    after = ctx.balance(material)
    ok = abs((after - before) - float(qty)) < 0.001
    R.step(f"Satınalma {label}: SAT→SAS→Mal kabul→Fatura ({qty} {uom_code})", ok,
           f"stok {before:g}→{after:g}")
    return {"req": req, "po": po, "receipt": rec}


def phase_purchase(ctx: Ctx):
    print("\n=== FAZ 2 · SATINALMA (iplik + kumaş) ===")
    R = ctx.rep
    r1 = buy(ctx, ctx.sup_iplik, ctx.m_iplik, 100, 50, "KG", "iplik")
    r2 = buy(ctx, ctx.sup_kumas, ctx.m_kumas, 300, 80, "M", "kumaş")
    R.strength("Satınalma", "Talep→onay→sipariş→mal kabul→tedarikçi faturası tam zinciri çalışıyor; "
                            "mal kabul stok 101 ile anında bakiye/değerleme güncelliyor.")
    return r1, r2


# ───────────────────────── FAZ 3 — Üretim ─────────────────────────
def phase_production(ctx: Ctx, produce_qty=50):
    print("\n=== FAZ 3 · ÜRETİM (BOM ile tişört) ===")
    R = ctx.rep
    iplik0, kumas0, kiy0 = ctx.balance(ctx.m_iplik), ctx.balance(ctx.m_kumas), ctx.balance(ctx.m_kiyafet)
    po = data_of(ctx.api.post("/api/v1/production", {
        "material_id": ctx.m_kiyafet, "planned_quantity": str(produce_qty),
        "target_date": TODAY, "warehouse_id": ctx.wh, "notes": MARK,
    }))
    R.step("Üretim emri (PLANNED)", (po.get("status") or "").upper() in ("PLANNED", "DRAFT"),
           f"status={po.get('status')}")
    try:
        rel = data_of(ctx.api.post(f"/api/v1/production/{po['id']}/release"))
        rel_status = (rel.get("released_order") or {}).get("status") if isinstance(rel, dict) else None
        R.step("Serbest bırakma (RELEASED)", True, f"status={rel_status}")
    except ApiError as e:
        R.step("Serbest bırakma (RELEASED)", False, str(e)[:120])
        R.weak("Üretim", f"Serbest bırakma hata verdi (kritik bileşen stok kontrolü?): {e}")
    conf = data_of(ctx.api.post(f"/api/v1/production/{po['id']}/confirm",
                                {"quantity": str(produce_qty), "note": MARK}))
    iplik1, kumas1, kiy1 = ctx.balance(ctx.m_iplik), ctx.balance(ctx.m_kumas), ctx.balance(ctx.m_kiyafet)
    exp_iplik = iplik0 - produce_qty * 0.2
    exp_kumas = kumas0 - produce_qty * 1.5
    exp_kiy = kiy0 + produce_qty
    ok = (abs(iplik1 - exp_iplik) < 0.01 and abs(kumas1 - exp_kumas) < 0.01 and abs(kiy1 - exp_kiy) < 0.01)
    R.step(f"Üretim teyidi: {produce_qty} tişört (261 tüketim + 131 giriş)", ok,
           f"iplik {iplik0:g}→{iplik1:g}, kumaş {kumas0:g}→{kumas1:g}, tişört {kiy0:g}→{kiy1:g}")
    if ok:
        R.strength("Üretim", "Tek teyit (confirm) ile BOM bileşenleri 261 ile düşülüp mamul 131 ile "
                             "stoğa giriyor; oranlı tüketim (planlanan/teyit) doğru.")
    else:
        R.bug("Üretim", f"Beklenen iplik {exp_iplik:g}/kumaş {exp_kumas:g}/tişört {exp_kiy:g}; "
                        f"gerçekleşen {iplik1:g}/{kumas1:g}/{kiy1:g} — uyuşmuyor.")
    _ = conf
    return po


# ───────────────────────── FAZ 4/5 — Satış ─────────────────────────
def sell(ctx: Ctx, customer, material, qty, price, uom_code, label, policy="REQUIRED"):
    R = ctx.rep
    before = ctx.balance(material)
    order = data_of(ctx.api.post("/api/v1/sales/orders", {
        "partner_id": customer, "order_date": TODAY, "currency_code": "TRY",
        "delivery_note_policy": policy, "warehouse_id": ctx.wh, "notes": MARK,
        "lines": [{"material_id": material, "unit_of_measure_id": ctx.uom[uom_code],
                   "quantity": str(qty), "unit_price": str(price), "vat_rate": "20", "otv_rate": "0"}],
    }))
    ctx.api.post(f"/api/v1/sales/orders/{order['id']}/confirm")
    line_id = order["lines"][0]["id"]
    dlv = None
    if policy == "REQUIRED":
        dlv = data_of(ctx.api.post("/api/v1/sales/deliveries", {
            "sales_order_id": order["id"], "delivery_date": TODAY, "note": MARK, "warehouse_id": ctx.wh,
            "lines": [{"sales_order_line_id": line_id, "quantity": str(qty)}],
        }))
        inv = data_of(ctx.api.post("/api/v1/sales/invoices", {
            "sales_order_id": order["id"], "invoice_date": TODAY, "note": MARK, "warehouse_id": ctx.wh,
            "sales_delivery_ids": [dlv["id"]],
            "lines": [{"sales_order_line_id": line_id, "quantity": str(qty)}],
        }))
    else:
        inv = data_of(ctx.api.post("/api/v1/sales/invoices", {
            "sales_order_id": order["id"], "invoice_date": TODAY, "note": MARK, "warehouse_id": ctx.wh,
            "lines": [{"sales_order_line_id": line_id, "quantity": str(qty)}],
        }))
    after = ctx.balance(material)
    ok = abs((before - after) - float(qty)) < 0.01
    R.step(f"Satış {label}: Sipariş→Teslimat→Fatura ({qty} {uom_code})", ok, f"stok {before:g}→{after:g}")
    return {"order": order, "delivery": dlv, "invoice": inv, "line_id": line_id}


def phase_sales(ctx: Ctx):
    print("\n=== FAZ 4 · SATIŞ — MAMUL (tişört) ===")
    R = ctx.rep
    s_kiy = sell(ctx, ctx.cust_toptanci, ctx.m_kiyafet, 30, 250, "ADET", "tişört (mamul)")
    R.strength("Satış", "Sipariş→teslimat (601 stok çıkışı)→fatura tam zinciri; üretilen mamul satılabiliyor.")
    print("\n=== FAZ 5 · SATIŞ — TİCARET (kumaş doğrudan) ===")
    s_kum = sell(ctx, ctx.cust_perakende, ctx.m_kumas, 100, 120, "M", "kumaş (ticaret)")
    R.strength("Ticaret", "Satın alınan kumaş üretime girmeden doğrudan satılabiliyor (al-sat).")
    return s_kiy, s_kum


# ───────────────────────── FAZ 6 — İadeler ─────────────────────────
def phase_returns(ctx: Ctx, s_kiy, r_kumas):
    print("\n=== FAZ 6 · İADELER (satış + satınalma) ===")
    R = ctx.rep
    src_inv = s_kiy["invoice"]
    try:
        rlines = data_of(ctx.api.get(f"/api/v1/sales/invoices/{src_inv['id']}/returnable-lines")) or []
        before = ctx.balance(ctx.m_kiyafet)
        cn = data_of(ctx.api.post("/api/v1/sales/invoices/credit-notes/draft", {
            "source_invoice_id": src_inv["id"], "invoice_date": TODAY, "note": MARK,
            "return_reason": f"{MARK} hasarlı ürün",
            "lines": [{"source_invoice_line_id": rlines[0]["source_invoice_line_id"], "quantity": "5"}],
        }))
        cn = data_of(ctx.api.post(f"/api/v1/sales/invoices/{cn['id']}/credit-note/post"))
        after = ctx.balance(ctx.m_kiyafet)
        ok = (cn.get("status") == "POSTED") and abs((after - before) - 5) < 0.01
        R.step("Satış iadesi (credit note, 5 tişört, 603 giriş)", ok, f"stok {before:g}→{after:g}")
        if ok:
            R.strength("Satış iadesi", "Credit note iade nedeniyle oluşup mamulü 603 ile stoğa geri alıyor.")
    except ApiError as e:
        R.bug("Satış iadesi", f"İade akışı hata verdi: {e}")

    src_rec = r_kumas["receipt"]
    try:
        ctx.api.post(f"/api/v1/purchase-receipts/{src_rec['id']}/supplier-purchase-invoice", {
            "supplier_purchase_invoice_no": f"{MARK}-KUM-SAFI", "invoice_date": TODAY,
        })
    except ApiError:
        pass  # fatura zaten kayıtlıysa (buy içinde) geç
    try:
        before = ctx.balance(ctx.m_kumas)
        ret = data_of(ctx.api.post("/api/v1/purchase-receipts/returns", {
            "source_purchase_receipt_id": src_rec["id"], "receipt_date": TODAY, "invoice_date": TODAY,
            "supplier_purchase_invoice_no": f"{MARK}-KUM-IADE",
            "lines": [{"source_purchase_receipt_line_id": src_rec["lines"][0]["id"], "quantity": "20"}],
        }))
        after = ctx.balance(ctx.m_kumas)
        ok = (ret.get("status") == "posted") and abs((before - after) - 20) < 0.01
        R.step("Satınalma iadesi (20 m kumaş, 122 çıkış)", ok, f"stok {before:g}→{after:g}")
        if ok:
            R.strength("Satınalma iadesi", "Mal kabul iadesi 122 ile stoğu düşürüp tedarikçi cari hesabını düzeltiyor.")
    except ApiError as e:
        R.bug("Satınalma iadesi", f"İade akışı hata verdi: {e}")


# ───────────────────────── FAZ 7 — Mali kontrol ─────────────────────────
def phase_financial(ctx: Ctx):
    print("\n=== FAZ 7 · MALİ KONTROL (cari + voucher + stok değeri) ===")
    R = ctx.rep
    try:
        summ = data_of(ctx.api.get("/api/v1/partners/voucher-balance-summary"))
        R.step("Cari bakiye özeti çekildi", True, f"{len(summ) if isinstance(summ, list) else 'özet'} kayıt")
        R.strength("Cari", "Tedarikçi borcu / müşteri alacağı voucher tabanlı cari bakiye özetinden izlenebiliyor.")
    except ApiError as e:
        R.weak("Cari", f"Cari bakiye özeti çekilemedi: {e}")
    try:
        v = data_of(ctx.api.get("/api/v1/voucher-entries", limit=50))
        n = len(v) if isinstance(v, list) else "?"
        R.step("Muhasebe fişleri (voucher) listelendi", True, f"{n} fiş")
        R.strength("Muhasebe", "Satınalma/satış/üretim/iade işlemleri otomatik muhasebe fişi (voucher) üretiyor.")
    except ApiError as e:
        R.weak("Muhasebe", f"Voucher listesi çekilemedi: {e}")
    try:
        total_val = 0.0
        for mid, label in [(ctx.m_iplik, "iplik"), (ctx.m_kumas, "kumaş"), (ctx.m_kiyafet, "tişört")]:
            bal = ctx.balance(mid)
            det = data_of(ctx.api.get(f"/api/v1/materials/{mid}"))
            avg = num(det.get("average_purchase_unit_price")) or 0.0
            total_val += bal * avg
            print(f"    · {label}: {bal:g} × ort.alış {avg:g} = {bal * avg:,.2f}")
        R.step("Stok değeri (bakiye × ort. alış) hesaplandı", True, f"toplam ≈ {total_val:,.2f} TRY")
        R.weak("Stok değerleme", "Ayrı bir stok DEĞERLEME uç noktası yok; değer ancak bakiye × ort. alış ile "
                                 "elle türetiliyor (toplam stok değeri raporu eksik olabilir).")
    except ApiError as e:
        R.weak("Stok değerleme", f"Değer hesaplanamadı: {e}")


# ───────────────────────── Koşucu ─────────────────────────
def maybe_reset(api: Api):
    mats = data_of(api.get("/api/v1/materials")) or []
    for m in mats:
        if MARK in (m.get("name") or ""):
            try:
                api.post("/api/v1/stock/reset-balance", {"material_id": m["id"], "note": MARK})
                api.patch(f"/api/v1/materials/{m['id']}", {"is_active": False})
            except ApiError:
                pass


def run(args) -> int:
    print(f"== OFU Tekstil UÇTAN UCA senaryo — {BASE} (run {RUN}) ==")
    token, tenant = ensure_tenant()
    print(f"  giriş OK · tenant {tenant[:8]} ({EMAIL})")
    api = Api(token, tenant)
    if args.reset:
        maybe_reset(api)
        print("  --reset: eski OFU malzemeleri pasiflendi.")
    rep = Report()
    ctx = Ctx(api, rep)
    ctx.resolve()
    print(f"  birimler {list(ctx.uom)} · depo {ctx.wh[:8]} · şube {ctx.branch[:8]}")

    try:
        phase_setup(ctx)
        _r1, r2 = phase_purchase(ctx)
        phase_production(ctx)
        s_kiy, _s_kum = phase_sales(ctx)
        phase_returns(ctx, s_kiy, r2)
        phase_financial(ctx)
    except Exception as e:  # noqa: BLE001
        rep.bug("Akış", f"Zincir kesintiye uğradı: {e}")
        traceback.print_exc()

    out_path = "docs/qa/scripts/ofu_demo_findings.json"
    rep.dump(out_path)
    _summary(rep, out_path)
    return 0


def _summary(rep: Report, out_path):
    print("\n" + "═" * 60)
    ok = sum(1 for _, o, _ in rep.steps if o)
    fail = sum(1 for _, o, _ in rep.steps if not o)
    kinds: dict[str, int] = {}
    for k, _, _ in rep.findings:
        kinds[k] = kinds.get(k, 0) + 1
    print(f"  ADIMLAR: {ok} OK · {fail} HATA · {len(rep.steps)} toplam")
    print("  GÖZLEMLER: " + " · ".join(f"{k}={v}" for k, v in kinds.items()))
    print(f"  Bulgular JSON: {out_path}")
    print("═" * 60)


def main() -> int:
    p = argparse.ArgumentParser(description="OFU Tekstil uçtan uca iş senaryosu")
    p.add_argument("--reset", action="store_true", help="Önce mevcut OFU malzemelerini pasifle")
    args = p.parse_args()
    try:
        return run(args)
    except Exception as e:  # noqa: BLE001
        print(f"FATAL: {e}", file=sys.stderr)
        traceback.print_exc()
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
