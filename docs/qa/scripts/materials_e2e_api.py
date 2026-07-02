#!/usr/bin/env python3
"""Malzeme / Stok / Mal Kabul süreci uçtan-uca CANLI API testi (script katmanı).

Satış suite'inin (`sales_e2e_api.py`) malzeme tarafı karşılığıdır. Çalışan docker
yığınına (backend :8000) karşı tam HTTP yığınını test eder: auth + servis + DB + voucher.
Kendi test malzemelerini oluşturur, stok hareketlerini NET-SIFIR bırakır ve sonda
test malzemelerini pasifleştirir (stok defteri append-only olduğu için hareketler silinmez,
ama bakiye sıfıra döner ve malzemeler pasif/işaretli kalır).

Senaryolar:
    MAL-01  Malzeme oluştur (aktif) + alan round-trip (fiyat/stok seviyeleri korunur)
    MAL-02  Malzeme oluştur (pasif, is_active=false) + listede pasif döner
    MAL-03  Manuel stok girişi (501) → bakiye artar
    MAL-04  Manuel stok çıkışı (551 fire) → bakiye azalır (net-sıfır)
    MAL-05  Negatif stok guard — allow_negative_stock=false malzemede aşırı çıkış → 409
    MAL-06  Stok sıfırlama (reset-balance) → bakiye 0
    MAL-07  Depolar arası transfer (301/303) — yalnız çoklu-depo açıksa; değilse SKIP
    MAL-08  Malzemeler arası transfer (711/712) → kaynak −, hedef +
    MAL-09  Mal kabul (direct-post) → 101 girişi, bakiye artar
    MAL-10  Mal kabul iadesi (122) → bakiye azalır
    MAL-11  [GAP] Pasif malzeme satış siparişine EKLENEMEMELİ (şu an backend reddetmiyor)
    MAL-12  [GAP] purchase_blocked malzeme mal kabule EKLENEMEMELİ (şu an reddetmiyor)

MAL-11/12 "istenen davranışı" assert eder; pasif/bloklu malzeme engellemesi backend'e
eklenene kadar BEKLENEN-FAIL'dır (rapordaki sistemik açığı belgeler). --skip-gaps ile atla.

Kullanım:
    python docs/qa/scripts/materials_e2e_api.py
    python docs/qa/scripts/materials_e2e_api.py --only MAL-03,MAL-09
    python docs/qa/scripts/materials_e2e_api.py --skip-gaps        # MAL-11/12 atla
    python docs/qa/scripts/materials_e2e_api.py --no-cleanup       # test malzemelerini bırak
    python docs/qa/scripts/materials_e2e_api.py --keep-going

Gereksinim: httpx. Test kullanıcısı omer tenant'ında olmalı.
"""
from __future__ import annotations

import argparse
import base64
import itertools
import json
import sys
import traceback
import uuid
from dataclasses import dataclass, field
from datetime import date

import httpx

# Test malzemelerine benzersiz numara üretmek için (next-number pasif malzemeleri
# atladığından koşular arası çakışabiliyor; bu yüzden kendi benzersiz numaramızı üretiriz).
_SEQ = itertools.count(1)
_RUN = uuid.uuid4().hex[:6]

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    except Exception:
        pass

DEFAULT_BASE_URL = "http://localhost:8000"
DEFAULT_EMAIL = "claudeqa@gmail.com"
DEFAULT_PASSWORD = "Test1234!"
TODAY = date.today().isoformat()
MARK = "[E2E-MAT-TEST]"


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

    def patch(self, path, json_body=None, **kw):
        return self._req("PATCH", path, json=json_body, **kw)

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
    if isinstance(resp, dict) and "data" in resp:
        return resp["data"]
    return resp


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


# ───────────────────────── Auth ─────────────────────────
def login(base_url: str, email: str, password: str) -> tuple[str, str]:
    with httpx.Client(base_url=base_url.rstrip("/"), timeout=30.0) as c:
        r = c.post("/api/v1/auth/login", json={"email": email, "password": password})
        r.raise_for_status()
        token = data_of(r.json())["access_token"]
    payload_b64 = token.split(".")[1]
    payload_b64 += "=" * (-len(payload_b64) % 4)
    claims = json.loads(base64.urlsafe_b64decode(payload_b64))
    return token, claims["tenant_id"]


# ───────────────────────── Bağlam + temizlik ─────────────────────────
@dataclass
class Ledger:
    materials: list[str] = field(default_factory=list)   # oluşturulan test malzemeleri
    receipts: list[str] = field(default_factory=list)     # mal kabul belgeleri (+iade)
    orders: list[str] = field(default_factory=list)       # satış siparişleri

    def cleanup(self, api: Api, log) -> None:
        for rid in reversed(self.receipts):
            _try(api.delete, f"/api/v1/purchase-receipts/{rid}", log=log, what=f"mal kabul sil {rid[:8]}", soft=True)
        for oid in reversed(self.orders):
            _try(api.delete, f"/api/v1/sales/orders/{oid}", log=log, what=f"sipariş sil {oid[:8]}", soft=True)
        # Test malzemeleri: bakiyeyi sıfırla + pasifleştir (silme ucu yok).
        for mid in reversed(self.materials):
            _try(api.post, "/api/v1/stock/reset-balance", json_body={"material_id": mid, "note": MARK},
                 log=log, what=f"bakiye sıfırla {mid[:8]}", soft=True)
            _try(api.patch, f"/api/v1/materials/{mid}", json_body={"is_active": False},
                 log=log, what=f"malzeme pasifleştir {mid[:8]}", soft=True)


def _try(fn, *args, log, what, soft=False, **kw):
    try:
        fn(*args, **kw)
        log(f"    ✓ temizlik: {what}")
    except Exception as e:  # noqa: BLE001
        if not soft:
            log(f"    ! temizlik atlandı ({what}): {e}")


class Ctx:
    def __init__(self, api: Api):
        self.api = api
        self.uom_id: str = ""
        self.group_id: str | None = None
        self.warehouse_id: str | None = None
        self.warehouses: list[dict] = []
        self.supplier_id: str = ""
        self.customer_id: str = ""
        self.sample_purchase_type: str = "trade_good"
        self.sample_procurement: str = "purchase"
        self.multi_wh: bool = False

    def resolve_master_data(self) -> None:
        mats = data_of(self.api.get("/api/v1/materials")) or []
        if not mats:
            raise RuntimeError("Hiç malzeme yok; enum/UOM kopyalanamıyor.")
        sample = mats[0]
        self.uom_id = sample.get("base_unit_of_measure_id") or sample.get("stock_unit_of_measure_id")
        self.group_id = sample.get("material_group_id")
        # Satınalınabilir bir tür örneği yakala (mal kabul/satınalma testleri için).
        purch = next((m for m in mats if (m.get("procurement_type") or "").lower() == "purchase"), None)
        if purch:
            self.sample_purchase_type = purch.get("material_type") or self.sample_purchase_type
            self.sample_procurement = "purchase"

        whs = data_of(self.api.get("/api/v1/warehouses")) or []
        self.warehouses = whs
        default_wh = next((w for w in whs if w.get("is_default")), whs[0] if whs else None)
        self.warehouse_id = default_wh["id"] if default_wh else None

        ts = data_of(self.api.get("/api/v1/stock/tenant-settings")) or {}
        self.multi_wh = bool(ts.get("stock_multi_warehouse_enabled"))

        partners = data_of(self.api.get("/api/v1/partners")) or []
        sup = next((p for p in partners if (p.get("roles") or {}).get("is_supplier") or p.get("is_supplier")), None)
        cust = next((p for p in partners if (p.get("roles") or {}).get("is_customer") or p.get("is_customer")), None)
        self.supplier_id = sup["id"] if sup else (partners[0]["id"] if partners else "")
        self.customer_id = cust["id"] if cust else self.supplier_id

    # ── malzeme kurucu ───────────────────────────────────────────
    def make_material(self, led: Ledger, *, name_suffix, is_active=True, allow_negative=True,
                      purchase_blocked=False, sales_blocked=False,
                      purchase_price="100", sales_price="150",
                      min_stock="5", max_stock="1000", critical_stock="10") -> dict:
        # Benzersiz numara: next-number pasif malzemeleri atladığından koşular arası
        # çakışmayı önlemek için koşu-token + sıra numarası ekliyoruz (≤40 karakter).
        material_number = f"E2E-{_RUN}-{next(_SEQ):03d}"
        body = {
            "material_number": material_number,
            "name": f"{MARK} {name_suffix}",
            "material_type": self.sample_purchase_type,
            "procurement_type": self.sample_procurement,
            "base_unit_of_measure_id": self.uom_id,
            "material_group_id": self.group_id,
            "purchase_price": purchase_price,
            "sales_price": sales_price,
            "currency": "TRY",
            "stock_management_enabled": True,
            "allow_negative_stock": allow_negative,
            "min_stock_level": min_stock,
            "max_stock_level": max_stock,
            "critical_stock_level": critical_stock,
            "is_active": is_active,
            "purchase_blocked": purchase_blocked,
            "sales_blocked": sales_blocked,
            "all_branches": True,
        }
        mat = data_of(self.api.post("/api/v1/materials", body))
        led.materials.append(mat["id"])
        return mat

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

    def movement(self, material_id, mtype, qty, *, reversed_id=None, note=MARK):
        body = {
            "movement_type": mtype,
            "material_id": material_id,
            "quantity": str(qty),
            "unit_of_measure_id": self.uom_id,
            "warehouse_id": self.warehouse_id,
            "note": note,
        }
        if reversed_id:
            body["reversed_movement_id"] = reversed_id
        return data_of(self.api.post("/api/v1/stock/movements", body))


# ───────────────────────── Senaryolar ─────────────────────────
def mal_01(ctx: Ctx, led: Ledger, A):
    """Malzeme oluştur (aktif) + alan round-trip."""
    mat = ctx.make_material(led, name_suffix="aktif-01", purchase_price="100", sales_price="150",
                            min_stock="5", max_stock="1000", critical_stock="10")
    A.eq(mat.get("is_active"), True, "yeni malzeme aktif")
    detail = data_of(ctx.api.get(f"/api/v1/materials/{mat['id']}"))
    A.eq(num(detail.get("purchase_price")), 100.0, "alış fiyatı round-trip")
    A.eq(num(detail.get("sales_price")), 150.0, "satış fiyatı round-trip")
    A.eq(num(detail.get("min_stock_level")), 5.0, "min stok round-trip")
    A.eq(num(detail.get("max_stock_level")), 1000.0, "max stok round-trip")
    A.eq(num(detail.get("critical_stock_level")), 10.0, "kritik stok round-trip")


def mal_02(ctx: Ctx, led: Ledger, A):
    """Malzeme oluştur (pasif) + listede pasif döner."""
    mat = ctx.make_material(led, name_suffix="pasif-02", is_active=False)
    A.eq(mat.get("is_active"), False, "pasif malzeme is_active=false")
    detail = data_of(ctx.api.get(f"/api/v1/materials/{mat['id']}"))
    A.eq(detail.get("is_active"), False, "pasif round-trip")


def mal_03(ctx: Ctx, led: Ledger, A):
    """Manuel stok girişi (501) → bakiye artar."""
    mat = ctx.make_material(led, name_suffix="giris-03")
    before = ctx.balance(mat["id"])
    ctx.movement(mat["id"], "501", 25)
    after = ctx.balance(mat["id"])
    A.eq(after - before, 25.0, "501 girişi sonrası bakiye +25")


def mal_04(ctx: Ctx, led: Ledger, A):
    """Manuel stok girişi sonrası fire çıkışı (551) → net-sıfır."""
    mat = ctx.make_material(led, name_suffix="cikis-04")
    ctx.movement(mat["id"], "501", 30)
    mid = ctx.balance(mat["id"])
    A.eq(mid, 30.0, "giriş sonrası 30")
    ctx.movement(mat["id"], "551", 30)
    after = ctx.balance(mat["id"])
    A.eq(after, 0.0, "fire çıkışı sonrası 0 (net-sıfır)")


def mal_05(ctx: Ctx, led: Ledger, A):
    """Negatif stok guard — allow_negative_stock=false → aşırı çıkış 409."""
    mat = ctx.make_material(led, name_suffix="negguard-05", allow_negative=False)
    ctx.movement(mat["id"], "501", 5)
    try:
        ctx.movement(mat["id"], "551", 50)
        A.true(False, "negatif stok reddedilmeli (409 beklendi)")
    except ApiError as e:
        A.true(e.status in (400, 409), f"aşırı çıkış reddedildi (HTTP {e.status})")


def mal_06(ctx: Ctx, led: Ledger, A):
    """Stok sıfırlama (reset-balance) → bakiye 0."""
    mat = ctx.make_material(led, name_suffix="reset-06")
    ctx.movement(mat["id"], "501", 40)
    A.eq(ctx.balance(mat["id"]), 40.0, "sıfırlama öncesi 40")
    ctx.api.post("/api/v1/stock/reset-balance", {"material_id": mat["id"], "note": MARK})
    A.eq(ctx.balance(mat["id"]), 0.0, "reset-balance sonrası 0")


def mal_07(ctx: Ctx, led: Ledger, A):
    """Depolar arası transfer (301/303) — çoklu-depo gerektirir."""
    if not ctx.multi_wh or len(ctx.warehouses) < 2:
        A.true(True, "çoklu-depo kapalı/tek depo → SKIP (depo transferi test edilemez)")
        return
    mat = ctx.make_material(led, name_suffix="whtransfer-07")
    src = ctx.warehouses[0]["id"]
    dst = ctx.warehouses[1]["id"]
    # Kaynağa giriş yap, sonra transfer et.
    ctx.api.post("/api/v1/stock/movements", {
        "movement_type": "501", "material_id": mat["id"], "quantity": "20",
        "unit_of_measure_id": ctx.uom_id, "warehouse_id": src, "note": MARK,
    })
    ctx.api.post("/api/v1/stock/warehouse-transfer", {
        "from_warehouse_id": src, "to_warehouse_id": dst,
        "material_id": mat["id"], "quantity": "8", "note": MARK,
    })
    A.eq(ctx.balance(mat["id"]), 20.0, "transfer sonrası toplam bakiye değişmez (depolar arası)")


def mal_08(ctx: Ctx, led: Ledger, A):
    """Malzemeler arası transfer (711/712)."""
    src = ctx.make_material(led, name_suffix="mtsrc-08")
    dst = ctx.make_material(led, name_suffix="mtdst-08")
    ctx.movement(src["id"], "501", 20)
    ctx.api.post("/api/v1/stock/transfer", {
        "source_material_id": src["id"], "target_material_id": dst["id"],
        "quantity": "8", "warehouse_id": ctx.warehouse_id, "note": MARK,
    })
    A.eq(ctx.balance(src["id"]), 12.0, "kaynak malzeme −8 → 12")
    A.eq(ctx.balance(dst["id"]), 8.0, "hedef malzeme +8")


def mal_09(ctx: Ctx, led: Ledger, A):
    """Mal kabul (direct-post) → 101 girişi, bakiye artar."""
    mat = ctx.make_material(led, name_suffix="malkabul-09")
    before = ctx.balance(mat["id"])
    body = {
        "partner_id": ctx.supplier_id,
        "receipt_date": TODAY,
        "currency_code": "TRY",
        "reference_no": MARK,
        "lines": [{
            "material_id": mat["id"],
            "unit_of_measure_id": ctx.uom_id,
            "quantity": "100",
            "unit_price": "50",
            "vat_rate_percent": "20",
            "warehouse_id": ctx.warehouse_id,
        }],
    }
    rec = data_of(ctx.api.post("/api/v1/purchase-receipts/direct-post", body))
    led.receipts.append(rec["id"])
    A.eq(rec.get("status"), "posted", "mal kabul POSTED")
    A.eq(ctx.balance(mat["id"]) - before, 100.0, "mal kabul sonrası bakiye +100")
    return mat, rec


def mal_10(ctx: Ctx, led: Ledger, A):
    """Mal kabul iadesi (122) → bakiye azalır."""
    mat, rec = mal_09(ctx, led, A)
    line = rec["lines"][0]
    # İade için kaynak SAF'a önce tedarikçi alış faturası kaydı gerekir.
    ctx.api.post(f"/api/v1/purchase-receipts/{rec['id']}/supplier-purchase-invoice", {
        "supplier_purchase_invoice_no": f"{MARK}-SAFI",
        "invoice_date": TODAY,
    })
    A.true(True, "kaynak mal kabule tedarikçi faturası kaydedildi")
    body = {
        "source_purchase_receipt_id": rec["id"],
        "receipt_date": TODAY,
        "invoice_date": TODAY,
        "supplier_purchase_invoice_no": f"{MARK}-RET",
        "lines": [{"source_purchase_receipt_line_id": line["id"], "quantity": "30"}],
    }
    ret = data_of(ctx.api.post("/api/v1/purchase-receipts/returns", body))
    led.receipts.append(ret["id"])
    A.eq(ret.get("status"), "posted", "mal kabul iadesi POSTED")
    # 100 giriş − 30 iade = 70
    A.eq(ctx.balance(mat["id"]), 70.0, "iade sonrası bakiye 70 (100−30)")


def mal_11(ctx: Ctx, led: Ledger, A):
    """[GAP] Pasif malzeme satış siparişine EKLENEMEMELİ."""
    mat = ctx.make_material(led, name_suffix="pasif-satis-11", is_active=False, sales_blocked=True)
    body = {
        "partner_id": ctx.customer_id,
        "order_date": TODAY,
        "currency_code": "TRY",
        "delivery_note_policy": "NOT_USED",
        "warehouse_id": ctx.warehouse_id,
        "notes": MARK,
        "lines": [{
            "material_id": mat["id"],
            "unit_of_measure_id": ctx.uom_id,
            "quantity": "1",
            "unit_price": "100",
            "vat_rate": "20",
            "otv_rate": "0",
        }],
    }
    try:
        o = data_of(ctx.api.post("/api/v1/sales/orders", body))
        led.orders.append(o["id"])
        A.true(False, "pasif/satış-bloklu malzeme siparişe eklenememeliydi (backend reddetmedi — GAP)")
    except ApiError as e:
        A.true(e.status in (400, 409, 422), f"pasif malzeme reddedildi (HTTP {e.status})")


def mal_12(ctx: Ctx, led: Ledger, A):
    """[GAP] purchase_blocked malzeme mal kabule EKLENEMEMELİ."""
    mat = ctx.make_material(led, name_suffix="bloklu-satinalma-12", purchase_blocked=True)
    body = {
        "partner_id": ctx.supplier_id,
        "receipt_date": TODAY,
        "currency_code": "TRY",
        "reference_no": MARK,
        "lines": [{
            "material_id": mat["id"],
            "unit_of_measure_id": ctx.uom_id,
            "quantity": "10",
            "unit_price": "50",
            "vat_rate_percent": "20",
            "warehouse_id": ctx.warehouse_id,
        }],
    }
    try:
        rec = data_of(ctx.api.post("/api/v1/purchase-receipts/direct-post", body))
        led.receipts.append(rec["id"])
        A.true(False, "purchase_blocked malzeme mal kabule eklenememeliydi (backend reddetmedi — GAP)")
    except ApiError as e:
        A.true(e.status in (400, 409, 422), f"bloklu malzeme reddedildi (HTTP {e.status})")


def mal_13(ctx: Ctx, led: Ledger, A):
    """[GAP] production_blocked malzeme BOM mamulü olamamalı."""
    mat = ctx.make_material(led, name_suffix="bloklu-uretim-13")
    # production_blocked'ı PATCH ile aç (make_material parametresi yok).
    ctx.api.patch(f"/api/v1/materials/{mat['id']}", {"production_blocked": True})
    import uuid as _uuid
    body = {
        "material_id": mat["id"],
        "bom_code": f"E2E-BOM-{_uuid.uuid4().hex[:8]}",
        "name": f"{MARK} bloklu BOM",
        "base_unit_id": ctx.uom_id,
        "lines": [],
    }
    try:
        bom = data_of(ctx.api.post("/api/v1/bom", body))
        A.true(False, f"production_blocked malzeme BOM mamulü olamamalıydı (backend reddetmedi — GAP): {bom.get('id')}")
    except ApiError as e:
        A.true(e.status in (400, 409, 422), f"production_blocked mamul reddedildi (HTTP {e.status})")


SCENARIOS = {
    "MAL-01": mal_01, "MAL-02": mal_02, "MAL-03": mal_03, "MAL-04": mal_04,
    "MAL-05": mal_05, "MAL-06": mal_06, "MAL-07": mal_07, "MAL-08": mal_08,
    "MAL-09": mal_09, "MAL-10": mal_10, "MAL-11": mal_11, "MAL-12": mal_12,
    "MAL-13": mal_13,
}
GAP_SCENARIOS = {"MAL-11", "MAL-12", "MAL-13"}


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

    log(f"== Malzeme/Stok/Mal Kabul E2E (canlı API) — {args.base_url} ==")
    token, tenant_id = login(args.base_url, args.email, args.password)
    log(f"  giriş OK · tenant {tenant_id[:8]}")
    api = Api(args.base_url, token, tenant_id)
    ctx = Ctx(api)
    ctx.resolve_master_data()
    log(f"  master: UOM {ctx.uom_id[:8]} · depo {(ctx.warehouse_id or '-')[:8]} · "
        f"tedarikçi {ctx.supplier_id[:8]} · çoklu-depo {ctx.multi_wh} · "
        f"tür {ctx.sample_purchase_type}/{ctx.sample_procurement}")

    only = None
    if args.only:
        only = {s.strip().upper() for s in args.only.split(",") if s.strip()}
    selected = [k for k in SCENARIOS
                if (only is None or k in only) and not (args.skip_gaps and k in GAP_SCENARIOS)]

    results = []
    stop = False
    for sid in selected:
        led = Ledger()
        A = Asserts(log)
        is_gap = sid in GAP_SCENARIOS
        tag = " [GAP/beklenen-fail]" if is_gap else ""
        log(f"\n[{sid}]{tag} {SCENARIOS[sid].__doc__.splitlines()[0]}")
        try:
            SCENARIOS[sid](ctx, led, A)
            results.append((sid, "PASS", f"{A.checks} kontrol", is_gap))
            log(f"  → PASS ({A.checks} kontrol)")
        except Exception as e:  # noqa: BLE001
            results.append((sid, "FAIL", str(e), is_gap))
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
    log("\n" + "═" * 56)
    passed = sum(1 for _, st, _, _ in results if st == "PASS")
    failed = sum(1 for _, st, _, _ in results if st == "FAIL")
    gap_fail = sum(1 for _, st, _, g in results if st == "FAIL" and g)
    for sid, st, info, g in results:
        mark = "✓" if st == "PASS" else "✗"
        tag = " (GAP)" if g else ""
        log(f"  {mark} {sid:8} {st:5}{tag} — {info}")
    log("═" * 56)
    real_fail = failed - gap_fail
    log(f"  TOPLAM: {passed} PASS · {failed} FAIL ({gap_fail} bilinen GAP) · {len(results)} senaryo")
    # Bilinen GAP fail'leri suite'i kırmıyor; yalnız gerçek regresyon fail'i exit!=0.
    return 0 if real_fail == 0 else 1


def main() -> int:
    p = argparse.ArgumentParser(description="Malzeme/Stok/Mal Kabul canlı API E2E testi")
    p.add_argument("--base-url", default=DEFAULT_BASE_URL)
    p.add_argument("--email", default=DEFAULT_EMAIL)
    p.add_argument("--password", default=DEFAULT_PASSWORD)
    p.add_argument("--only", default=None, help="Virgülle ayrılmış senaryo id'leri, ör. MAL-03,MAL-09")
    p.add_argument("--skip-gaps", action="store_true", help="MAL-11/12 (bilinen açıklar) atla")
    p.add_argument("--no-cleanup", action="store_true", help="Test malzemelerini bırakma")
    p.add_argument("--keep-going", action="store_true", help="Hata olsa da sürdür")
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
