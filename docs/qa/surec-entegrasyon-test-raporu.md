# Süreçler Arası Entegrasyon — Bulgu Raporu

**Tarih:** 2026-06-27
**Kapsam:** 23 cross-process senaryo (9 dikiş noktası), canlı API (`test@ofu.com`).
**Senaryo kataloğu:** `docs/qa/surec-entegrasyon-test-senaryolari.md` · **Koşucu:** `docs/qa/scripts/ofu_cross_process_tests.py`.

---

## 0. Yönetici özeti

| Sonuç | Adet |
|---|---|
| Pozitif/Edge akış doğru | **7/7** |
| Negatif (hatalı işlem doğru reddedildi) | **11/16** |
| **Süreç bağı açığı (sistem yanlışlıkla izin verdi)** | **5** |

**5 açığın ortak teması:** Belge servisleri **kendi alanını** doğru doğruluyor (kredi limiti, miktar capleri, stok yeterliliği) ama **karşı sürecin durumunu** (cari rolü/bloğu, başka belgenin rezervi, malzemenin birimi) gözden kaçırıyor. Yani hata tek bir ekranda değil, **iki sürecin kesişiminde**.

İki **sistemik** kök desen öne çıkıyor:
1. **Rol/blok doğrulaması asimetrik:** Satınalma mal kabulü cari `is_supplier`'ı doğruluyor (A4 muadili B2 ✅), ama satış siparişi `is_customer`'ı **hiç** doğrulamıyor (A4 🐞); benzer şekilde malzeme bloğu eklendi ama **cari** `sales_blocked`/`purchasing_blocked` hiçbir yerde zorlanmıyor (A1, B1 🐞).
2. **Rezervasyon "tavsiye niteliğinde":** Satış siparişi stoğu rezerve ediyor (C2 ✅) ama teslimat `available = eldeki − rezerve` yerine yalnız `eldeki ≥ 0` kontrol ediyor → bir siparişin teslimatı **başka siparişin rezervini** tüketebiliyor (C3 🐞). Bu, üretimdeki ÜR-1 (bileşen hiç rezerve edilmiyor) ile **aynı ailedendir**.

---

## 1. Bulgular (süreçle ilişkilendirilmiş)

### 🐞 X-1 · [Cari ↔ Satış] `sales_blocked` müşteriye satış engellenmiyor — YÜKSEK
- **Senaryo:** A1 — satışa kapalı (`customer.sales_blocked = true`) müşteriye sipariş **oluşturulup onaylandı**.
- **Süreç bağı:** Müşteri tanımındaki "satış bloğu" bayrağı, **satış sürecine hiç yansımıyor**.
- **Kök neden:** `sales_order_service.py:341-342` (create) ve `:766-767` (update) partner'ı `get_by_id` ile yükleyip yalnız `if not partner` kontrol ediyor; `sales_blocked` okunmuyor. (Grep: satış servislerinde `sales_blocked` 0 eşleşme.)
- **Etki:** Riskli/donmuş müşteriye sevkiyat ve fatura kesilebilir → tahsilat riski.
- **Geliştirme:** Satış sipariş satır-kabulüne `if partner.customer_role.sales_blocked: raise ERPException(400, ...)` ekle. (Malzeme `sales_blocked` için kurduğumuz desenin **cari** karşılığı.)

### 🐞 X-2 · [Cari ↔ Satış] Müşteri olmayan cariye satış yapılabiliyor — YÜKSEK
- **Senaryo:** A4 — yalnızca **tedarikçi** rolündeki cariye satış siparişi açıldı.
- **Süreç bağı:** Satış, carinin **müşteri rolü** olup olmadığını doğrulamıyor; satınalma ise (B2 ✅) tedarikçi rolünü doğruluyor → **asimetri**.
- **Kök neden:** `sales_order_service.py:341-342` `is_customer` kontrolü yok. Karşılaştır: `purchase_receipt_service.py:196` `if not partner.is_supplier: raise`.
- **Etki:** Yanlış cariye satış belgesi; cari mutabakatı/raporları bozulur.
- **Geliştirme:** Satış siparişinde `if not partner.is_customer: raise ERPException(400, "...müşteri rolü tanımlı iş ortakları...")` (mal kabuldeki mesajın eşleniği).

### 🐞 X-3 · [Cari ↔ Satınalma] `purchasing_blocked` tedarikçiden mal kabul engellenmiyor — YÜKSEK
- **Senaryo:** B1 — satınalmaya kapalı (`supplier.purchasing_blocked = true`) tedarikçiden mal kabul **post edildi**.
- **Süreç bağı:** Tedarikçi tanımındaki "satınalma bloğu", mal kabul sürecine yansımıyor (rol doğrulanıyor ama blok bayrağı es geçiliyor).
- **Kök neden:** `purchase_receipt_service.py:192-199` yalnız `is_supplier`'ı doğruluyor; `purchasing_blocked` okunmuyor.
- **Etki:** Bloklanmış tedarikçiden stok girişi + cari borç oluşur.
- **Geliştirme:** `is_supplier` kontrolünün hemen ardına `if partner.supplier_role.purchasing_blocked: raise`. Aynı kontrol satınalma talebi/siparişine de eklenmeli.

### 🐞 X-4 · [Stok ↔ Satış] Rezerve stok başka siparişin teslimatında korunmuyor — YÜKSEK
- **Senaryo:** C3 — 50 stoklu malzemede A siparişi 20 rezerve etti (kullanılabilir 30); B siparişi 40 teslim **edebildi** (eldeki 50→10), A'nın 20 rezervi açıkta kaldı.
- **Süreç bağı:** Rezervasyon (sipariş onayı, C2 ✅) ile teslimat (601) **birbirini görmüyor**: teslimat yalnız `eldeki ≥ 0` (veya `allow_negative`) bakıyor, `kullanılabilir = eldeki − rezerve` bakmıyor.
- **Kök neden:** `sales_delivery_service.py` rezerv tüketimi yalnız **emrin kendi** açık rezervini kontrol ediyor (`:103`); diğer emirlerin rezervi teslimatı kısıtlamıyor. Stok hareketi (`stock_service`) negatif-stok kapısını `on_hand` üzerinden uyguluyor.
- **Etki:** Çift tahsis (double-allocation): rezerve edilmiş mal başka siparişe sevk edilir; ilk müşteri için stok kalmaz. **ÜR-1 (üretim rezervasyon yok) ile aynı sistemik açık.**
- **Geliştirme:** Negatif-stok/teslimat kapısını `available = on_hand − reserved(diğer)` üzerinden uygula; ya da rezervi gerçek bir kısıt yap. Tek bir "kullanılabilir stok" politikası satış + üretim için ortak olmalı.

### 🐞 X-5 · [Birim ↔ Satış] Malzemeye ait olmayan ölçü birimiyle satış yapılabiliyor — ORTA
- **Senaryo:** H1 — temel birimi **KG** olan malzeme **LT (litre)** birimiyle satışa eklendi (boyut uyumsuz).
- **Süreç bağı:** Malzeme tanımındaki birim ile satış satırı birimi **çapraz doğrulanmıyor**.
- **Kök neden:** `sales_order_service.py:398-400` (ve `:829`) yalnız `uom_repo.get_by_id` ile "birim var mı" bakıyor; birimin **o malzemeye ait** (base/sales/stock) veya dönüştürülebilir olduğunu kontrol etmiyor.
- **Etki:** Anlamsız birimde belge (1 LT tişört); miktar/stok/fiyat bütünlüğü ve dönüşüm bozulur.
- **Geliştirme:** Satır biriminin malzemenin tanımlı birimlerinden biri (veya tanımlı dönüşümü olan) olduğunu doğrula. Aynı kontrol satınalma/üretim/stok hareketi satırlarına da uygulanmalı.

---

## 2. Doğru çalışan entegrasyonlar (güçlü yönler)

| Senaryo | Doğrulanan entegrasyon |
|---|---|
| A2, A3 | Kredi bloğu + kredi limiti satış onayında zorlanıyor |
| B2 | Mal kabul cari **tedarikçi rolünü** doğruluyor |
| C1 | Negatif-stok kapalı malzemede stoktan fazla teslimat **engelleniyor** |
| C2 | Sipariş onayı stoğu **rezerve ediyor** |
| C4 | Sipariş satırından fazla teslimat **engelleniyor** |
| D1 | Mal kabul stok + **ortalama maliyeti** güncelliyor |
| D2 | Sıfır/negatif miktar **engelleniyor** |
| E1 | Bileşensiz üretim teyidi **engelleniyor** |
| E2 | Üretim bileşeni tüketip mamulü doğru üretiyor |
| F1 | Faturadan fazla iade **engelleniyor** (cap) |
| F2 | İade stoğu artırıp cari alacağı düşürüyor |
| G1 | Teslimatı olan sipariş **silinemiyor** (kaskad bütünlüğü) |
| G2 | Pasif malzemeyle yeni sipariş **engelleniyor** (önceki tur düzeltmesi) |
| G3 | Teyitli üretim emri **iptal edilemiyor** |
| I1 | Satış faturası cari bakiyeye **doğru** yansıyor (1.200 ₺) |

---

## 3. Geliştirme maddeleri (önceliklendirilmiş)

**P1 — Cari ↔ süreç rol/blok bütünlüğü (tek tema, birlikte çözülür):**
- **GM-1** Satış siparişine `is_customer` + `sales_blocked` doğrulaması (X-1, X-2).
- **GM-2** Satınalma (mal kabul + talep + sipariş) `purchasing_blocked` doğrulaması (X-3).
- *Öneri: Malzeme için kurduğumuz `assert_material_usable` deseninin kardeşi `assert_partner_usable(partner, context)` — satış/satınalma satır-kabulünde çağrılır.*

**P1 — Rezervasyon/kullanılabilir stok bütünlüğü (sistemik):**
- **GM-3** "Kullanılabilir stok" (`on_hand − reserved`) kapısını teslimata uygula (X-4) **ve** üretim release'inde bileşeni rezerve et (ÜR-1). Ortak tek politika.

**P2 — Birim bütünlüğü:**
- **GM-4** Satır biriminin malzemeye ait/dönüştürülebilir olduğunu tüm belge satırlarında doğrula (X-5).

**P3 — Test kapsamı genişletme:**
- **GM-5** Çoklu para birimi/kur sapması, çoklu depo, kısmi teslimat/fatura kombinasyonları, eşzamanlı (race) işlemler, satış→üretim planlama bağı, paket (bundle) satışı senaryolarını kataloğa ekle.

---

## 3.1 Düzeltme kayıt günlüğü (UYGULANDI — 2026-06-27)

Tüm 5 süreç bağı açığı düzeltildi ve canlı doğrulandı. Cross-process suite artık **7/7 pozitif · 16/16 negatif** (önceden 5 açık vardı).

| Bulgu | Düzeltme | Dosya |
|---|---|---|
| X-1, X-2 | Paylaşılan `assert_partner_usable(partner, "sales")` (is_customer + sales_blocked + aktiflik) satış sipariş create+update'e | `app/services/partner_usage_guard.py` (yeni), `sales_order_service.py` |
| X-3 | `assert_partner_usable(partner, "purchase")` (is_supplier + purchasing_blocked) mal kabul + satınalma siparişine | `purchase_receipt_service.py`, `purchase_order_service.py` |
| X-4 | Teslimat rezerv tüketiminde "kullanılabilir stok" kapısı: eldeki, bu satırın kendi açık rezervi dışındaki rezervleri karşılamalı | `sales_delivery_service.py` (`_consume_reservation_for_line`) |
| X-5 | `assert_uom_for_material(mat, uom_id)` — satır birimi malzemenin tanımlı birimlerinden olmalı | `material_usage_guard.py`, `sales_order_service.py` |

**Bonus (üretim bütünlüğü, aynı turda):** ÜR-2 release/confirm satır kilidi (`with_for_update`); ÜR-6 üretim firesi (`scrap_quantity`) confirm'de kaydediliyor; MONKEY-1 kalkanı genişletildi (null-bayt/`CharacterNotInRepertoire` dahil tüm asyncpg DataError ailesi → 400, monkey 3 seed'de 0 çökme).

**ÜR-1 yeniden sınıflandı:** Üretim release bileşeni rezerve etmiyor ama **confirm zaten `available = on_hand − reserved` kapısı uyguluyor** (`production_service.py:1454`) → stok asla eksiye düşmez. Yani stok-bütünlüğü bug'ı DEĞİL; release-zamanı rezervasyonu yalnız planlama görünürlüğü iyileştirmesi (opsiyonel, ertelendi).

**Doğrulama:** cross-process 7/7+16/16 · OFU zinciri 16/16 · satış E2E 17/17 · malzeme E2E 13/13 · monkey 0×5xx. Backend rebuild edildi.

### Ertelenen (gerçek özellik — tasarım gerektirir, "düzeltme" kapsamı dışı)
- **ÜR-3** Üretim→satış/teslimat otomatik geri besleme (üretim bitince teslimat tetikleme) — süreç tasarımı kararı.
- **ÜR-5** Üretim teyidi storno/geri-alma (262/132 ters hareket + durum) — yeni iş akışı.
- **ÜR-4** İhtiyaç planında çok-seviyeli MRP patlatması — planlama motoru genişlemesi.
- **ÜR-7** Kapasite/çizelgeleme (iş merkezi/routing/zaman) — büyük epik.
- **G-1** Stok değerleme raporu uç noktası; **G-2** partner kodu UX. (Düşük öncelik.)

## 4. Notlar
- Tüm açıklar **canlı API** ile doğrulandı; düzeltme sonrası `python docs/qa/scripts/ofu_cross_process_tests.py` ile regresyon kontrolü yapılabilir (NEG senaryolar açık kapanınca ✅'a döner).
- X-1/X-2/X-3 düzeltmesi **backend satır-kabul** katmanında olmalı (ön yüz atlatılsa bile tutar) — malzeme bloğunda izlediğimiz yaklaşımın aynısı.
- X-4 ve planlı üretim ÜR-1 **aynı kök** (rezervasyon zorlanmıyor); birlikte ele alınması önerilir. Bkz. `docs/qa/sistem-zayif-yonler.md`.
