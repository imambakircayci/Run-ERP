# RUN ERP — Zayıf Yönler & Planlı Üretim Eksikleri

**Tarih:** 2026-06-27
**Yöntem:** Uçtan uca canlı senaryo (OFU Tekstil, `test@ofu.com`) + derin kod analizi (dosya:satır) + planlı üretim **canlı davranış probu** (`docs/qa/scripts/ofu_planned_production_probe.py`).
**Not:** Bulgular iki sınıfta: 🔴 **canlı doğrulandı** (probe ile davranış teyitli) ve ⚪ **kod analizi** (dosya:satır, davranış canlı denenmedi).

---

## 0. Yönetici özeti

Çekirdek iş zinciri (satınalma→üretim→satış→iade→muhasebe) **çalışıyor ve stok/maliyet/cari tutarlı**. Ancak **planlı üretim olgunluğu** ERP-sınıfı bir sistem için zayıf: en kritik 4 açık **canlı doğrulandı**.

| # | Açık | Önem | Durum |
|---|---|---|---|
| ÜR-1 | Üretim bileşeni rezerve edilmiyor → ~~çift tahsis~~ | 🟢 YENİDEN SINIFLANDI | confirm zaten `available` kapısı (`production_service.py:1454`) → stok eksiye düşmez; release-rezervasyonu opsiyonel planlama iyileştirmesi |
| ÜR-2 | Release/confirm'de satır kilidi yok | ✅ **DÜZELTİLDİ** | `with_for_update` eklendi |
| ÜR-3 | Üretim → satış/teslimat otomatik geri besleme yok | 🟢 YENİDEN SINIFLANDI | "Üret-stokla, ayrı teslim et" standart deseni; otomatik teslimat ayrı tasarım kararı |
| ÜR-4 | İhtiyaç planında çok-seviyeli MRP patlatması yok | ⏸ ERTELENDİ (özellik) | Planlama motoru |
| ÜR-5 | Teyit storno / geri-alma yok | ✅ **DÜZELTİLDİ** | `POST /production/{id}/confirm-reversal` (262/132 + RELEASED'a dönüş) |
| ÜR-6 | Üretim firesi/yield kaydı yok | ✅ **DÜZELTİLDİ** | confirm'e `scrap_quantity` |
| ÜR-7 | Kapasite/çizelgeleme tamamen yok | ⏸ ERTELENDİ (büyük epik) | İş merkezi/routing/zaman |

\* Düşük olarak işaretli çünkü bilinçli sadelik olabilir; ama gerçek "planlı üretim" için **en büyük yapısal eksik**.

---

## 1. PLANLI ÜRETİM EKSİKLERİ (asıl soru)

### 🔴 ÜR-1 · Bileşen stoğu rezerve edilmiyor → çift tahsis (double-allocation) · YÜKSEK
**Belirti (canlı):** 100 kg bileşen stoğu varken, her biri 60 kg ihtiyaç duyan **iki** üretim emri (toplam 120 kg) de sorunsuz "release" edildi; release sonrası `reserved_quantity` **0'da kaldı** (100→100, rez 0→0).
**Kök neden:** Rezervasyon altyapısı var (`stock_service.apply_reservation_delta`, `reserved_quantity`) ama **yalnız satış** çağırıyor; üretim akışında hiç çağrılmıyor. Release sadece kritik bileşende okuma yapıp 409 atabiliyor (`production_service.py:1388-1405`), stoğu **kilitlemiyor**.
**Etki:** İki emir aynı stoğu "yeterli" görür; gerçek tüketim teyit (261) anına ertelendiğinden ikinci teyitte stok eksiye düşer / 409 ile kilitlenir. Planlama vaadi fiili kapasiteyle çelişir.
**Öneri:** Release'te bileşenleri `apply_reservation_delta(+ihtiyaç)` ile rezerve et; teyitte (261) ve iptalde rezervi düş.

### ⚪ ÜR-2 · Release/confirm'de satır kilidi yok → eşzamanlılık yarışı · YÜKSEK
**Kök neden:** `production_order_repository.get_by_id_with_children` (`:23-34`) `with_for_update` kullanmıyor (tüm repoda `for_update` yok). Release/confirm "oku→durum kontrol→yaz" desenini kilitsiz yapıyor (`production_service.py:1372-1560`).
**Etki:** İki eşzamanlı `release` ikisi de `PLANNED` görür → çift alt-emir + çift satınalma talebi. İki eşzamanlı `confirm` aynı `rem`'i görür → `confirmed_quantity` aşımı + 261/131 **çift basılır** (yanlış stok).
**Öneri:** Release/confirm başında emri `SELECT ... FOR UPDATE` ile kilitle; durum geçişlerini idempotent yap.

### 🔴 ÜR-3 · Üretim → satış/teslimat geri beslemesi yok · YÜKSEK
**Belirti (canlı):** Bir satış siparişi (REQUIRED) onaylandı, ilgili mamul üretildi (confirm); satış satırının `delivered_quantity`'si **0→0 değişmedi**.
**Kök neden:** Teyit yalnız 261+131 stok hareketi basıyor; satış satırına / teslimata dokunmuyor (`production_service.py:1426-1492`).
**Etki:** Üretim "bitti" olsa da satış siparişi açık kalır; operatör ayrıca teslimat oluşturmalı. Sipariş→üretim→teslimat zinciri **kopuk** (yalnız `source_sales_order_id` snapshot'ı ile raporsal bağ).
**Öneri:** Mamul üretimi tamamlanınca ilgili satış satırı için otomatik teslimat-hazır/rezervasyon dönüşümü.

### ⚪ ÜR-4 · İhtiyaç planında çok-seviyeli MRP patlatması yok · YÜKSEK
**Kök neden:** `sales_requirement_plan_service._populate_lines` (`:204-270`) her satış satırını **tek seviye** işliyor: mamulü PURCHASE/PRODUCTION kovasına atıyor ama **bileşenlerine inmiyor**. Çok-seviyeli (mamul→yarımamul→hammadde) net ihtiyaç ancak üretim emri release edilince hesaplanıyor.
**Etki:** Satın alma planı üretim release'ine kadar gecikir; uzun temin süreli hammaddeler geç sipariş edilir.
**Öneri:** İhtiyaç planına gerçek MRP patlatması (BOM yaprak seviyesine net ihtiyaç).

### 🔴 ÜR-5 · Teyit storno / geri-alma yok · ORTA
**Belirti (canlı):** Teyit edilmiş emir iptal denendi → **400 "Teyit verilmiş..."** ile reddedildi. Teyit silme/düzeltme yolu yok.
**Kök neden:** `cancel_order` `confirmed_quantity>0` ise reddediyor (`production_service.py:1590`); 261/131'i ters çeviren (262/132) üretim storno akışı yok.
**Etki:** Yanlış barkod/miktarla teyit → kalıcı yanlış stok; düzeltme ancak manuel ters hareketle.
**Öneri:** Üretim teyidi storno akışı (262/132 ters hareket + confirmation iptali).

### 🔴 ÜR-6 · Üretim firesi/yield kaydı yok · ORTA
**Belirti (canlı):** Confirm gövdesine `scrap_quantity:1` gönderildi → **sessizce yok sayıldı** (kaydedilmedi).
**Kök neden:** `scrap_quantity` modelde var ama servis her yerde `Decimal("0")` yazıp güncellemiyor (`production_service.py:192,600,...`). BOM `scrap_rate` yalnız **girdi firesi** (bileşen fazla tüketimi) için; **çıktı firesi/yield kaybı** kavramı yok.
**Etki:** Üretimde hatalı/ıskarta ürün miktarı sisteme girilemez; verim (yield) raporlanamaz.
**Öneri:** Confirm'e `scrap_qty`; 131'i net iyi-ürün kadar bas, fireyi ayrı kaydet.

### ⚪ Diğer ORTA planlı üretim bulguları
- **Sipariş iptal/değişiminde orphan:** `_cancel_planned_production_for_sales_order` yalnız `PLANNED & teyitsiz` emri iptal ediyor (`sales_order_service.py:1207-1217`); **RELEASED** emirler ve bağlı alt-emir/satınalma talepleri temizlenmiyor → orphan emir + gereksiz PR.
- **Çoklu depo körlüğü:** Tüm bileşen yeterlilik/261 hesabı yalnız `order.warehouse_id`'de (`:695,1397,1451`); başka depodaki stok görülmüyor → gereksiz alt-emir/PR ve teyitte 409.
- **Manuel emirde alt-üretim açılmıyor:** `route_production` satış bağı yoksa alt üretim emrini skip ediyor (`:1142-1158`); manuel açılan çok-seviyeli üretim desteklenmiyor.

### ⚪ DÜŞÜK
- **Kapasite/çizelgeleme YOK:** İş istasyonu, rota (routing), operasyon, vardiya, başlangıç/bitiş zamanı **hiçbiri yok**; yalnız tek `target_date`. Saf miktar planı. → Gerçek planlı üretim için en büyük yapısal eksik.
- **`bulk-confirm-remaining` sessiz atlama:** Atlanan emirler gerekçesiz; kullanıcı hangi emrin neden teyit edilmediğini görmüyor.
- **Ondalık birim:** `_sync_units_for_order` `int(qty)` kullanıyor; 10.5 adetlik planda 10 birim barkodu üretilir.

### ✅ Planlı üretimde GÜÇLÜ yönler (denge)
- **Çok seviyeli üretim emri patlatması (emir tarafında) GERÇEKTEN var:** `_expand_child_production_orders` + release MRP'si BOM zincirini özyinelemeli patlatıyor, döngü koruması (`_MAX_PLAN_DEPTH=30`) ile.
- **Şeffaf release çıktısı:** Her bileşen için `required/available/shortfall/action` (covered/child_order/PR/skipped) döndürülüp ön yüzde gösteriliyor.
- **BOM snapshot:** Emir oluşturulurken BOM donduruluyor; sonradan değişse emir etkilenmiyor (doğru ERP davranışı).
- **Standart hareket kodları:** 261 bileşen çıkış / 131 mamul giriş, tek `reference_id` altında atomik.

---

## 2. GENEL SİSTEM ZAYIF YÖNLERİ (üretim dışı — derleme)

Önceki uçtan uca analizden (`ofu-tekstil-uctan-uca-analiz.md`) ve malzeme QA'sinden:

| # | Önem | Alan | Zayıflık |
|---|---|---|---|
| G-1 | Orta | Stok değerleme | Ayrı **stok değerleme/raporu uç noktası yok**; toplam stok değeri elle (`bakiye×ort.alış`) türetiliyor. |
| G-2 | Orta | Sözleşme/UX | **Partner kodu kuralı katı ve belgelenmemiş** (tam 10 karakter, son karakter rakam; şema "3-32" diyor → tutarsızlık). Yeni kullanıcı ilk adımda takılır. |
| G-3 | Bilgi | Onay akışı | Satınalma talebinde `submit` **doğrudan `approved`** yapıyor (tek kullanıcıda ayrı onay görünmüyor). |
| G-4 | Düşük | Adlandırma | `material_type` değeri `trading_good` (beklenen `trade_good` değil). |
| G-5 | Düşük | UX | "Üretim emri" menü linki liste yerine numara-arama ekranına gidiyor. |

> Malzeme/stok ekranlarındaki düzeltilmiş bulgular (locale parse, Enter-guard, pasif/blok engelleme, sayısal taşma 500'leri) `malzeme-test-analiz-2026-06-27.md`'de; bunlar **çözüldü**.

---

## 3. ÖNCELİKLİ YOL HARİTASI

**P1 — Stok bütünlüğü riski (önce bunlar):**
1. ÜR-1 Üretim bileşeni rezervasyonu (çift tahsisi önle).
2. ÜR-2 Release/confirm satır kilidi (eşzamanlılık çift-hareketini önle).

**P2 — Süreç bütünlüğü:**
3. ÜR-3 Üretim→satış/teslimat geri beslemesi.
4. ÜR-5 Teyit storno akışı.
5. ÜR-6 Üretim firesi/yield kaydı.
6. ÜR-4 İhtiyaç planında çok-seviyeli MRP.

**P3 — Olgunluk / kapsam:**
7. ÜR-7 Kapasite/çizelgeleme (iş merkezi + sonlu kapasite) — büyük, ayrı epik.
8. Çoklu depo bileşen tedariki; sipariş iptalinde orphan temizliği; manuel çok-seviyeli üretim; G-1 stok değerleme raporu; G-2 partner kodu UX.

---

## 3.1 Üretim turu düzeltme günlüğü (2026-06-27)

| Madde | Durum | Düzeltme |
|---|---|---|
| **ÜR-5** Teyit storno | ✅ DÜZELTİLDİ | `StockService.reverse_production_movements` (262 bileşen iadesi + 132 mamul çıkışı, sevk edilmiş mamulde 409) + `ProductionService.reverse_confirmations` (confirmed→0, RELEASED'a dönüş, confirmation/units temizliği) + `POST /production/{id}/confirm-reversal`. Probe P3 ile doğrulandı: bileşen +20, mamul −10, RELEASED. |
| **B4** Fire üst sınırı | ✅ DÜZELTİLDİ | confirm'de `scrap_quantity > planned_quantity` → 400. Edge B4 doğrulandı. |
| **ÜR-2** Satır kilidi | ✅ (önceki tur) | `with_for_update` |
| **ÜR-6** Fire kaydı | ✅ (önceki tur) | `scrap_quantity` |
| **ÜR-1** Bileşen rezervasyonu | 🟢 yeniden sınıflandı | confirm zaten `available` kapısı (`:1454`) → stok-bug değil |
| **ÜR-3** Üretim→teslimat | 🟢 yeniden sınıflandı | "üret-stokla, ayrı teslim et" standart deseni |
| **ÜR-7** kapasite/çizelgeleme | ✅ **v1 DÜZELTİLDİ** | İş merkezi (work_centers tablosu) + sonlu-kapasite ileri çizelgeleme (production_schedules); `POST /production/work-centers`, `POST /production/{id}/schedule`, `GET /production/work-centers/{id}/load`. Test 9/9. |
| **ÜR-4** çok-seviyeli MRP | ⏸ SIRADA | İhtiyaç planında BOM yaprak-seviye patlatma (bir sonraki tur) |

**Doğrulama:** planlı üretim probu (storno P3 GÜÇLÜ) · edge 18/18+3/3 (B4 dahil) · cross-process 7/7+16/16 · malzeme 13/13 · satış 17/17 · OFU 16/16. Regresyon yok.

## 4. Tekrar üretim
- Planlı üretim probu: `python docs/qa/scripts/ofu_planned_production_probe.py` → ÜR-1/3/5/6 canlı doğrular.
- Tam zincir: `python docs/qa/scripts/ofu_demo_e2e.py`. Hesap: `test@ofu.com` / `Ofu2026!Demo`.
