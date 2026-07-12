#!/usr/bin/env python3
"""Malzeme / Stok / Mal Kabul — MONKEY (fuzz) testi.

E2E suite "doğru girdi doğru sonuç" doğrular; bu script TERSİNİ yapar: uçlara rastgele,
bozuk, sınır-değer, tip-uyumsuz ve enjeksiyon girdileri fırlatır ve sunucunun ÇÖKMEDEN
(5xx) zarifçe reddedip reddetmediğini (4xx) ölçer. Amaç: işlenmeyen istisnaları (500),
yanlışlıkla kabul edilen anlamsız değerleri ve locale parse tuzaklarını yakalamak.

Sınıflandırma:
  4xx  → ZARİF RED (beklenen, iyi)
  2xx  → KABUL (çoğu fuzz için ŞÜPHELİ; özellikle negatif/locale miktar kabulü)
  5xx  → SUNUCU ÇÖKMESİ / işlenmeyen istisna (GERÇEK BULGU)
  ağ/timeout → BAĞLANTI HATASI (GERÇEK BULGU)

Kullanım:
    python docs/qa/scripts/materials_monkey_test.py
    python docs/qa/scripts/materials_monkey_test.py --iterations 500 --seed 42
    python docs/qa/scripts/materials_monkey_test.py --no-cleanup

Tekrarlanabilirlik: --seed sabit tutulursa aynı dizi üretilir. Tek sacrificial (kurban)
test malzemesi üretir; başarılı yan etkileri (bakiye) sıfırlar, sonda pasifleştirir.
"""
from __future__ import annotations

import argparse
import base64
import json
import random
import sys
import traceback
import uuid
from collections import Counter
from dataclasses import dataclass, field
from datetime import date

import httpx

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    except Exception:
        pass

DEFAULT_BASE_URL = "http://localhost:8000"
DEFAULT_EMAIL = "claudeqa@gmail.com"
DEFAULT_PASSWORD = "Test1234!"
TODAY = date.today().isoformat()
MARK = "[E2E-MONKEY]"


# ───────────────────────── HTTP ─────────────────────────
class Api:
    def __init__(self, base_url, token, tenant_id):
        self._c = httpx.Client(
            base_url=base_url.rstrip("/"),
            headers={"Authorization": f"Bearer {token}", "X-Tenant-ID": tenant_id,
                     "Content-Type": "application/json"},
            timeout=30.0,
        )

    def raw(self, method, path, body):
        """Ham istek; (status, json|text|None, exc) döner — exception YAKALAR (çökme tespiti)."""
        try:
            r = self._c.request(method, path, json=body)
        except Exception as e:  # noqa: BLE001 — bağlantı/timeout = bulgu
            return None, None, e
        try:
            payload = r.json()
        except Exception:
            payload = r.text
        return r.status_code, payload, None

    def get(self, path):
        r = self._c.get(path)
        r.raise_for_status()
        return r.json()

    def post(self, path, body):
        r = self._c.post(path, json=body)
        r.raise_for_status()
        return r.json()

    def patch(self, path, body):
        self._c.patch(path, json=body)

    def close(self):
        self._c.close()


def data_of(resp):
    return resp["data"] if isinstance(resp, dict) and "data" in resp else resp


def login(base_url, email, password):
    with httpx.Client(base_url=base_url.rstrip("/"), timeout=30.0) as c:
        r = c.post("/api/v1/auth/login", json={"email": email, "password": password})
        r.raise_for_status()
        token = data_of(r.json())["access_token"]
    b = token.split(".")[1]
    b += "=" * (-len(b) % 4)
    return token, json.loads(base64.urlsafe_b64decode(b))["tenant_id"]


# ───────────────────────── Fuzz değer üreteçleri ─────────────────────────
INJECTION = [
    "'; DROP TABLE materials;--", "<script>alert(1)</script>", "{{7*7}}", "../../etc/passwd",
    "\x00\x01\x02", "%n%n%n", "Robert'); DROP TABLE--", "${jndi:ldap://x}", "‮gnp.exe",
]
WEIRD_NUMS = [
    "1.500,00", "1.500", "1500,50", "-1", "-0.001", "0", "1e309", "NaN", "Infinity", "-Infinity",
    "99999999999999999999999999999", "0x10", "1,2,3", " 5 ", "٥", "१२३", "1_000", "", ".",
]
WEIRD_STRS = [
    "", " ", "a" * 5000, "🐒" * 50, "\n\r\t", "null", "NULL", "true", "undefined",
    "DROP", "  trailing  ", "ünïçödé", "\\", "%20%20",
] + INJECTION
BAD_UUIDS = [
    "not-a-uuid", "00000000-0000-0000-0000-000000000000", "12345", "", None,
    "ffffffff-ffff-ffff-ffff-ffffffffffff", "' OR 1=1--", "../../x",
]
WRONG_TYPES = [[], {}, [1, 2, 3], {"x": 1}, True, 3.14159, None, 0]


def fuzz_scalar(rng):
    pool = rng.choice(["num", "str", "uuid", "type", "bignum"])
    if pool == "num":
        return rng.choice(WEIRD_NUMS)
    if pool == "str":
        return rng.choice(WEIRD_STRS)
    if pool == "uuid":
        return rng.choice(BAD_UUIDS)
    if pool == "bignum":
        return rng.choice([10 ** 30, -(10 ** 12), 1e308, -0.0])
    return rng.choice(WRONG_TYPES)


def mutate(rng, base: dict) -> dict:
    """Bir temel payload'ı al; rastgele alanları fuzz değerleriyle değiştir / düşür / ekle."""
    out = json.loads(json.dumps(base, default=str))
    keys = list(out.keys())
    n = rng.randint(1, max(1, len(keys)))
    for k in rng.sample(keys, min(n, len(keys))):
        roll = rng.random()
        if roll < 0.15:
            del out[k]                                  # zorunlu alanı düşür
        elif roll < 0.30 and isinstance(out[k], list) and out[k] and isinstance(out[k][0], dict):
            lk = list(out[k][0].keys())                 # satır içi alanı fuzz'la
            for kk in rng.sample(lk, rng.randint(1, len(lk))):
                out[k][0][kk] = fuzz_scalar(rng)
        else:
            out[k] = fuzz_scalar(rng)
    if rng.random() < 0.2:
        out[f"__extra_{rng.randint(0, 9)}"] = fuzz_scalar(rng)  # beklenmeyen ekstra alan
    return out


# ───────────────────────── Bağlam ─────────────────────────
@dataclass
class Mon:
    api: Api
    uom: str = ""
    wh: str | None = None
    supplier: str = ""
    customer: str = ""
    mat: str = ""               # kurban malzeme
    created_mats: list = field(default_factory=list)
    created_docs: list = field(default_factory=list)   # (kind, id)

    def setup(self):
        mats = data_of(self.api.get("/api/v1/materials")) or []
        active = [m for m in mats if m.get("is_active") is not False]
        sample = active[0] if active else mats[0]
        self.uom = sample.get("base_unit_of_measure_id") or sample.get("stock_unit_of_measure_id")
        grp = sample.get("material_group_id")
        whs = data_of(self.api.get("/api/v1/warehouses")) or []
        dw = next((w for w in whs if w.get("is_default")), whs[0] if whs else None)
        self.wh = dw["id"] if dw else None
        partners = data_of(self.api.get("/api/v1/partners")) or []
        self.supplier = next((p["id"] for p in partners
                              if (p.get("roles") or {}).get("is_supplier") or p.get("is_supplier")),
                             partners[0]["id"] if partners else "")
        self.customer = next((p["id"] for p in partners
                             if (p.get("roles") or {}).get("is_customer") or p.get("is_customer")),
                            self.supplier)
        # Kurban malzeme (allow_negative_stock → stok engeli fuzz'u maskelemesin)
        mat = data_of(self.api.post("/api/v1/materials", {
            "material_number": f"MONKEY-{uuid.uuid4().hex[:10]}",
            "name": f"{MARK} kurban", "material_type": sample.get("material_type") or "raw_material",
            "procurement_type": "purchase", "base_unit_of_measure_id": self.uom,
            "material_group_id": grp, "stock_management_enabled": True,
            "allow_negative_stock": True, "is_active": True, "all_branches": True,
        }))
        self.mat = mat["id"]
        self.created_mats.append(self.mat)

    def teardown(self, log):
        for kind, did in reversed(self.created_docs):
            try:
                self.api._c.delete(f"/api/v1/{kind}/{did}")
            except Exception:
                pass
        for mid in self.created_mats:
            try:
                self.api._c.post("/api/v1/stock/reset-balance", json={"material_id": mid, "note": MARK})
                self.api.patch(f"/api/v1/materials/{mid}", {"is_active": False})
            except Exception:
                pass
        log(f"  temizlik: {len(self.created_mats)} malzeme pasif, {len(self.created_docs)} belge denendi")

    # Temel (geçerli) payload'lar — mutate() bunları bozar
    def base_payloads(self):
        return {
            "POST /api/v1/materials": ("POST", "/api/v1/materials", {
                "material_number": f"MK-{uuid.uuid4().hex[:10]}", "name": f"{MARK} x",
                "material_type": "raw_material", "procurement_type": "purchase",
                "base_unit_of_measure_id": self.uom, "purchase_price": "10", "sales_price": "15",
                "is_active": True, "all_branches": True,
            }),
            "POST /api/v1/stock/movements": ("POST", "/api/v1/stock/movements", {
                "movement_type": "501", "material_id": self.mat, "quantity": "5",
                "unit_of_measure_id": self.uom, "warehouse_id": self.wh, "note": MARK,
            }),
            "POST /api/v1/stock/warehouse-transfer": ("POST", "/api/v1/stock/warehouse-transfer", {
                "from_warehouse_id": self.wh, "to_warehouse_id": self.wh,
                "material_id": self.mat, "quantity": "1", "note": MARK,
            }),
            "POST /api/v1/stock/reset-balance": ("POST", "/api/v1/stock/reset-balance", {
                "material_id": self.mat, "note": MARK,
            }),
            "POST /api/v1/stock/transfer": ("POST", "/api/v1/stock/transfer", {
                "source_material_id": self.mat, "target_material_id": self.mat,
                "quantity": "1", "warehouse_id": self.wh, "note": MARK,
            }),
            "POST /api/v1/purchase-receipts/direct-post": ("POST", "/api/v1/purchase-receipts/direct-post", {
                "partner_id": self.supplier, "receipt_date": TODAY, "currency_code": "TRY",
                "reference_no": MARK, "lines": [{
                    "material_id": self.mat, "unit_of_measure_id": self.uom, "quantity": "10",
                    "unit_price": "5", "vat_rate_percent": "20", "warehouse_id": self.wh,
                }],
            }),
            "POST /api/v1/sales/orders": ("POST", "/api/v1/sales/orders", {
                "partner_id": self.customer, "order_date": TODAY, "currency_code": "TRY",
                "delivery_note_policy": "NOT_USED", "warehouse_id": self.wh, "notes": MARK,
                "lines": [{"material_id": self.mat, "unit_of_measure_id": self.uom,
                           "quantity": "1", "unit_price": "10", "vat_rate": "20", "otv_rate": "0"}],
            }),
        }


# ───────────────────────── Koşucu ─────────────────────────
def run(args) -> int:
    def log(s=""):
        print(s, flush=True)

    rng = random.Random(args.seed)
    random.seed(args.seed)
    log(f"== Malzeme/Stok/Mal Kabul MONKEY testi — {args.base_url} (seed={args.seed}, n={args.iterations}) ==")
    token, tenant = login(args.base_url, args.email, args.password)
    api = Api(args.base_url, token, tenant)
    mon = Mon(api)
    mon.setup()
    log(f"  kurban malzeme {mon.mat[:8]} · uom {mon.uom[:8]} · depo {(mon.wh or '-')[:8]}")

    bases = mon.base_payloads()
    endpoints = list(bases.keys())
    by_ep = {ep: Counter() for ep in endpoints}
    crashes = []          # 5xx / bağlantı
    suspicious_2xx = []   # fuzz'lanmış payload kabul edildi
    total = Counter()

    for i in range(args.iterations):
        ep = rng.choice(endpoints)
        method, path, base = bases[ep]
        body = mutate(rng, base)
        status, payload, exc = api.raw(method, path, body)

        if exc is not None:
            cls = "CONN"
            crashes.append((ep, "bağlantı/timeout", repr(exc)[:160], body))
        elif status is None:
            cls = "CONN"
        elif status >= 500:
            cls = "5xx"
            msg = (payload.get("message") if isinstance(payload, dict) else str(payload))[:200] \
                if payload else ""
            crashes.append((ep, status, msg, body))
        elif 200 <= status < 300:
            cls = "2xx"
            suspicious_2xx.append((ep, status, body))
            # başarılı yan etki temizliği için belge id yakala
            did = (payload.get("data") or {}).get("id") if isinstance(payload, dict) else None
            if did:
                if "purchase-receipts" in path:
                    mon.created_docs.append(("purchase-receipts", did))
                elif "sales/orders" in path:
                    mon.created_docs.append(("sales/orders", did))
                elif path.endswith("/materials"):
                    mon.created_mats.append(did)
        else:
            cls = "4xx"
        by_ep[ep][cls] += 1
        total[cls] += 1

    api_total = sum(total.values())
    log(f"\n  {api_total} istek gönderildi.")
    log("  Uç bazında dağılım (4xx=zarif red · 2xx=kabul · 5xx=çökme · CONN=bağlantı):")
    for ep in endpoints:
        c = by_ep[ep]
        log(f"    {ep:48} 4xx={c['4xx']:4} 2xx={c['2xx']:3} 5xx={c['5xx']:3} CONN={c['CONN']:3}")

    log("\n" + "═" * 60)
    log(f"  TOPLAM: 4xx={total['4xx']} · 2xx={total['2xx']} · 5xx={total['5xx']} · CONN={total['CONN']}")
    if crashes:
        log(f"\n  ⚠ {len(crashes)} ÇÖKME/BAĞLANTI BULGUSU (ilk 15):")
        for ep, st, msg, body in crashes[:15]:
            log(f"    ✗ [{st}] {ep}\n        mesaj: {msg}\n        gönderilen: {json.dumps(body, default=str)[:200]}")
    else:
        log("\n  ✓ Hiç 5xx/bağlantı hatası yok — tüm bozuk girdiler zarifçe (4xx) reddedildi veya kabul edildi.")

    if not args.no_cleanup:
        mon.teardown(log)
    api.close()
    # Çıkış kodu: yalnız 5xx/bağlantı varsa kır (2xx kabul "şüpheli" ama suite'i kırmaz).
    return 1 if (total["5xx"] or total["CONN"]) else 0


def main() -> int:
    p = argparse.ArgumentParser(description="Malzeme/Stok/Mal Kabul monkey/fuzz testi")
    p.add_argument("--base-url", default=DEFAULT_BASE_URL)
    p.add_argument("--email", default=DEFAULT_EMAIL)
    p.add_argument("--password", default=DEFAULT_PASSWORD)
    p.add_argument("--iterations", type=int, default=300)
    p.add_argument("--seed", type=int, default=1337)
    p.add_argument("--no-cleanup", action="store_true")
    args = p.parse_args()
    try:
        return run(args)
    except Exception as e:  # noqa: BLE001
        print(f"FATAL: {e}", file=sys.stderr)
        traceback.print_exc()
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
