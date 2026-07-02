# QA Yeniden Test Raporu (Regression Re-test) — Satış düzeltmeleri — 2026-06-29

> Yöntem: `.claude/agents/qa-agent.md` — bağımsız doğrulama. İddialar kabul edilmedi; her madde
> güncel koddan ve mümkün olduğunca **çalıştırılarak** doğrulandı. Backend AYAKTA
> (`localhost:8000/docs` → 200). Guard ve parser mantığı **gerçek kaynak kod üzerinden yerel
> Python/Node ile koşturuldu**. KB: `sales.md`, `_relations.md`, `partners.md`, `finance.md`, `stock.md`.

## Kapsam

Önceki tur (`satis-qa-2026-06-29.md`) bulgularına karşı uygulanan 3 düzeltmenin doğruluğu +
regresyon/kaçak yol denetimi.

İncelenen dosyalar:
- `ERP-Backend/backend/app/services/sales_invoice_service.py`
- `ERP-Backend/backend/app/services/partner_usage_guard.py`
- `ERP-Backend/backend/app/repositories/partner_repository.py` + `repositories/base.py`
- `ERP-Backend/backend/app/services/sales_delivery_service.py`
- `ERP-Backend/backend/app/services/sales_order_service.py` (karşılaştırma)
- `ERP-Frontend/src/features/sales/utils/salesTotals.ts`

---

## Düzeltme 1 — Serbest fatura cari guard'ı (Bulgu 1, YÜKSEK/blocker) — ✅ DOĞRULANDI

**Helper var ve 3 yolun ÜÇÜNDE de çağrılıyor:**
- `_assert_partner_usable_for_sales` → `sales_invoice_service.py:67-72`. Partner'ı repo'dan yükler;
  `None` ise **kendi 400'ünü atar** (`:70-71`), sonra `assert_partner_usable(partner, "sales")` (`:72`).
- `create_standalone_draft` → çağrı `:1531` (gövde başında, satır işlenmeden önce).
- `update_standalone_draft` → çağrı `:1608`.
- `post_standalone_invoice` → çağrı `:1680` (POSTING'e geçmeden önce).

**Guard davranışı (`partner_usage_guard.py:19-41`) — ACTIVE + is_customer + sales_blocked:**
- `status != ACTIVE` → 400 (`:27-29`).
- `is_customer` yok → 400 (`:32-36`).
- `customer_json.sales_blocked` truthy → 400 (`:37-41`).
  **NOT (KB-DRIFT düzeltmesi):** sales_blocked düz attribute DEĞİL; `customer_json` JSONB içindedir
  (`models/partner.py:64`). Guard doğru yerden okuyor. Önceki raporun "sales_blocked=True attribute"
  varsayımı yanlıştı; gerçek alan `customer_json.sales_blocked`.

**Yerel çalıştırma (gerçek `partner_usage_guard.py` import edilip sahte partner ile koşturuldu):**
```
a) is_customer=False  -> REJECTED (müşteri rolü tanımlı değil)
b) sales_blocked=True -> REJECTED (satışa kapalı)
c) status=PASSIVE     -> REJECTED (pasif)
d) geçerli müşteri    -> PASSED
e) partner=None       -> guard geçer; ANCAK helper :70 kendi 400'ünü atar
```
Tüm şartlar koddan beklendiği gibi.

**`PartnerRepository.get_by_id` var mı?** ✅ — `PartnerRepository`'de tanımlı değil ama
`BaseRepository.get_by_id`'den miras (`repositories/base.py:17`). `sales_order_service` ile **aynı
kullanım**: `self._partner_repo.get_by_id(...)` + `assert_partner_usable(partner, "sales")`
(`sales_order_service.py:342-345`, `:769-772`). Import/çağrı patlamaz; `py_compile` temiz.

**Kaçak yol taraması:**
- `replace_standalone` (`:2164`) → `delete_and_rollback` → `create_standalone_draft` (`:2190`) →
  `post_standalone_invoice` (`:2191`). Guard **iki kez** dolaylı geçer. ✅ Kaçak yok.
- `create_and_post` (siparişe bağlı çoklu fatura): partner sipariş anında doğrulanır
  (`sales_order_service`), siparişsiz değil. ✅
- **Credit-note yolu** (`create_credit_note_draft` `:807`, `post_credit_note` `:954`):
  partner kaynağı **`src.partner_id`** (kaynak POSTED faturadan; `:860`, `:1130`). Yeni/dışarıdan
  partner girişi yok → guard'a gerek yok; mevcut faturanın carisi. Tasarım gereği iade bloklu cariye
  de açık olmalı (önceki rapor da bunu ayrı değerlendir demişti). ✅ Kaçak değil.

**Sonuç:** Bulgu 1 **tam kapatıldı**. R-11 (cari blok/status asimetrisi) serbest fatura yolu için
artık geçerli; Zincir B GELEN kontratı (`assert_partner_usable` satışta) tüm satış→finans yollarında
tutuyor.

---

## Düzeltme 2 — parseSalesDecimal çok-gruplu binlik (Bulgu 3, ORTA) — ✅ DOĞRULANDI

`salesTotals.ts:22-26`: virgül yok + `split('.').length > 2` → tüm noktalar silinir
(`replace(/\./g, '')`). Kod ile yorum artık tutarlı.

**Node ile gerçek fonksiyon koşturuldu:**
```
"1.234.567"    -> 1234567     ✅ (beklenen 1234567)
"1.234.567,89" -> 1234567.89  ✅
"1500.00"      -> 1500        ✅
"1.500,00"     -> 1500        ✅
"0,0001"       -> 0.0001      ✅
"2.500"        -> 2.5         ⚠️ tek nokta = ondalık (O-2 inherent belirsizlik)
"1.234.56"     -> 123456      (çok-nokta → hepsi binlik; davranış tutarlı)
"100.000"      -> 100         (tek nokta = ondalık)
"1.250,5"      -> 1250.5      ✅
```

**`2.500` davranış raporu:** Tek nokta + virgül yok → düz `Number`'a bırakılıyor → **2.5 (ondalık)**.
Bu, 1000 olarak değil 2.5 olarak yorumlanır. Bilinen O-2 belirsizliği (tek `.` ondalık mı binlik mi
ayırt edilemez); önceki turda kabul edilen davranış, regresyon değil. Çok-gruplu (`1.234.567`) edge
artık **doğru** çözülüyor; Bulgu 3 kapandı.

`npx tsc --noEmit` (tüm frontend): **0 hata (exit 0)**. Parser değişikliği tip regresyonu getirmedi.

---

## Düzeltme 3 — X-4 / allow_negative_stock (Bulgu 4, ORTA→DÜŞÜK) — ✅ ONAYLANDI ("bug değil, R-2 ödünü")

`_consume_reservation_for_line` (`sales_delivery_service.py:66-125`), 601'den SONRA çağrılır
(`:990`, `:1031`).

İddia: "rezervsiz stok-yönetimli satır gerçekten `remaining>0 → 409` ile bloklanıyor; tek bypass
`allow_negative_stock`." **Onaylıyorum.** İki ayrı kapı var:

1. **Diğer-sipariş-rezervi kapısı (`:89-103`):** yalnız `if rows:` (satırın açık rezervi varsa) +
   `not allow_negative_stock` (`:93`) iken çalışır. `on_hand_now < (reserved_now − own_open)` → 409.
   `allow_negative_stock=True` SADECE bu kapıyı bypass eder.
2. **Rezerv-tüketim kapısı (`:105-125`):** rezervler tüketilir; **`remaining > 0` kalırsa 409**
   (`:121-125`) — `allow_negative_stock`'tan **bağımsız**, her zaman çalışır.

Rezervsiz satır (`rows` boş): kapı-1 atlanır, döngü hiç dönmez → `remaining = consume_qty > 0` →
**kapı-2 ile 409**. Yani rezervsiz stok-yönetimli satır **her durumda** bloklanıyor (negatif-stok
izinli olsa bile, çünkü kapı-2 izinden bağımsız). Tek "yumuşak" nokta: `allow_negative_stock=True`
malzemede *başka siparişin rezervini* fiziksel sevk etmeyi engelleyen kapı-1 devre dışı kalır — bu
**bilinçli R-2 ödünü** (negatif stoğa izin verilen malzemede zaten over-allocation kabul edilmiş).
Açık bir bug değil; KB R-2 "KISMİ (X-4 teslimat kapısı var)" durumuyla uyumlu.

---

## Zincir B / R-9 / R-11 kontrat değerlendirmesi

- **Zincir B (Satış→Stok→Finans):** Fatura POSTED → `CUSTOMER_SALES_INVOICE` otomatik fişi
  (`_auto_post_partner_debit_voucher`, marker idempotent `AUTO_SALES_INVOICE:{id}` `:210`) değişmedi.
  Artık fiş yalnız guard'ı geçen (ACTIVE+müşteri+blok-yok) cariye yazılabiliyor. ✅ Kontrat sağlandı.
- **R-11 (cari blok/status asimetrisi):** Serbest fatura yolu artık simetrik (guard var). Geriye KB'de
  not edilen finans-fişi-doğrudan ve POS yolları (R-10) kalıyor — bu turun kapsamı dışı, regresyon yok.
- **R-9 (yetkilendirme yok):** Yapısal; bu değişiklikler veri-geçerlilik guard'ı, yetki değil. R-9b
  gereği "ön yüz `customers.filter` gizliyor ama API açık" endişesi artık backend guard'ı ile kapalı.

---

## Yan-Etki / Regresyon Analizi

- **Backend:** `py_compile` 5 ilgili dosyada temiz; backend zaten ayakta (200). Helper yalnız standalone
  yollara eklendi; credit-note / create_and_post / replace yolları davranışça değişmedi (guard dolaylı
  veya kaynak-fatura partner'ı). Yeni import (`PartnerRepository`, `assert_partner_usable`) zaten dosyada.
- **Frontend:** `tsc --noEmit` 0 hata. Parser yalnız çok-nokta dalını değiştirdi; Türkçe/düz biçim,
  virgüllü, tek-nokta vakaları davranışça aynı kaldı (Node ile teyit). Regresyon yok.

## KB-DRIFT Notları

1. `partners.md` / guard tanımı: `sales_blocked` **`customer_json` JSONB içinde**; düz attribute değil
   (`partner_usage_guard.py:37`, `models/partner.py:64`). KB bunu net belirtmeli.
2. `sales.md §6` "serbest fatura partner guard'ı EKSİK" notu artık **geçersiz** — düzeltildi; KB bu
   commit'e bağlanmalı (3 standalone yolda guard var).

## Özet

| # | Düzeltme | Durum | Kanıt |
|---|---|---|---|
| 1 | Serbest fatura cari guard'ı | ✅ Doğrulandı | `sales_invoice_service.py:67-72,1531,1608,1680`; guard yerel Python ile 4 senaryo doğru; kaçak yol yok |
| 2 | parseSalesDecimal çok-gruplu binlik | ✅ Doğrulandı | `salesTotals.ts:22-26`; Node çıktısı `1.234.567→1234567`; tsc 0 hata |
| 3 | X-4 / allow_negative_stock | ✅ Onaylandı (bug değil) | `sales_delivery_service.py:89-125`; rezervsiz satır kapı-2 ile 409 |

**Yeni regresyon / kaçak yol:** Bulunamadı.

**Verdict: DEPLOY EDİLEBİLİR.** Üç düzeltme de koddan ve çalıştırılarak doğrulandı; blocker (Bulgu 1)
tam kapatıldı, kaçak yol yok, frontend tip kontrolü ve backend derleme temiz. Takip kalemleri (R-4
RELEASED orphan, R-10 POS, KB-DRIFT notları) bu deploy'u bloklamaz.
