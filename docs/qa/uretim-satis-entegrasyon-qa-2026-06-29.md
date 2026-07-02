# QA Raporu — Üretim Süreçleri & Satış↔Üretim Entegrasyonu — 2026-06-29

## Kapsam
- **Süreçler:** Satış siparişi → ihtiyaç planı (MRP) → üretim emri (release/teyit/storno/çizelge) → stok (261/131/262/132) → satış teslimatı.
- **İncelenen modüller:** production, sales (requirement plan + order), stock, procurement (SAT), bom, materials guard.
- **Değişen dosyalar (working tree, commit edilmemiş):** `production_service.py` (+196), `production_order_repository.py`, `production_orders.py`, `stock_service.py`, `sales_order_service.py`, `purchase_requisition_service.py`, `bom_service.py`, şemalar; yeni dosyalar `work_centers.py`, `production_schedule.py`, `work_center.py`, `production_scheduling.py`, `material_usage_guard.py`, `partner_usage_guard.py`.
- **Test:** `pytest tests/test_production_planning_schema.py test_planned_sales_production_schemas.py test_sales_requirement_plan_quantity.py test_movement_types.py test_stock_reversal_map.py` → **30 passed**. Üretim service modülleri + yeni tablolar import/metadata doğrulandı (`work_centers`, `production_schedules` TenantBase.metadata'da kayıtlı).

## As-is Doğrulama
- ✅ **Teyit stok atomikliği** (`production_service.py:1428-1494`, `stock_service.py:702-730`): `_post_confirm_movements` tüm 261/131 hareketlerini tek `reference_id=order.id` ile basar; yetersizlik önce `available = on_hand − reserved` ile kapı tutar (`:1457`), gerçek hareket gardı ise `on_hand+delta<0` (`stock_service.py:613`) — ön kontrol daha sıkı olduğundan ön-kontrol geçerse apply sürekli geçer. Bir hareket hata verirse istek transaction'ı geri sarar → **hiçbir kısmi hareket kalmaz.** Doğrulandı.
- ✅ **Storno (ÜR-5)** (`production_service.py:1574-1613`, `stock_service.py:352-395`): `reversed_movement_id` ile çift-storno koruması var; satılmış mamulde 132 eldeki yetersizlikten 409; stok ters çevirme order alanları sıfırlanmadan ÖNCE çağrılıyor → atomik.
- ✅ **Kök emir tekilliği**: açık (COMPLETED/CANCELLED dışı) emirler `_sum_open_planned_qty_for_sales_line_material` (`:87-102`) ve `list_open_root_for_sales_line` (repo `:73-84`) ile sayıldığı için `plan_from_sales_order` + `ensure_orders_for...` aynı onayda **çift kök üretmez** (need=have=open_qty).
- ✅ **Kritik bileşen kapısı** release'te (`:1390-1407`); **BOM snapshot izolasyonu** (`bom_header_id_snapshot`, Zincir D) korunuyor.
- ✅ **Satır kilidi (ÜR-2)**: `release_order`/`confirm_order`/`cancel_order`/`reverse_confirmations` artık `get_by_id_with_children(..., for_update=True)` (repo `:35-37`).
- ⚠️ **Sapma**: Fire bileşen tüketimine yansımıyor; PLANNED emir release'siz teyit edilebiliyor; re-approve'da tamamlanmış üretim için çift emir (aşağıda).

## Bulgular

### [YÜKSEK] Re-approve'da tamamlanmış üretim için çift/orphan üretim emri (gerçek bug)
- **Etkilenen zincir:** Satış ihtiyaç planı → Üretim.
- **Kök neden:** `sales_requirement_plan_service.py:414-436` — plan zaten `APPROVED` iken `approve` yeniden çağrıldığında `ensure_orders_for_sales_requirement_production_lines` (production_service `:104-232`) tekrar koşar. İhtiyaç miktarı plan satırının **donmuş snapshot'ı** (`requirement_qty = open_qty`, populate `:250`), "have" ise `_sum_open_planned_qty_for_sales_line_material` (`:87-102`) ile hesaplanır ve sorgu `status.not_in(("COMPLETED","CANCELLED"))` (`:98`). Üretim emri tamamlandıktan sonra `have=0` döner → `short = need_total − 0 > 0` → **planlanan miktar kadar yeni bir PLANNED emir daha açılır** (`:182-219`).
- **Öneri:** "have" hesabına COMPLETED emirleri de dahil et (tamamlanmış üretim ihtiyacı karşılamış sayılmalı).

### [YÜKSEK] Fire (scrap) bileşen tüketimine yansımıyor → stok fazla görünür (gerçek bug, yeni ÜR-6 özelliği)
- **Etkilenen zincir:** Üretim → Stok.
- **Kök neden:** `confirm_order` (`production_service.py:1532`) `_post_confirm_movements(order, qty=...)` çağrısını **yalnızca iyi-ürün miktarı** (`body.quantity`) ile yapar; `scrap_quantity` (`:1536-1544`) sadece ayrı alana yazılır. 261 bileşen çıkışı `need = required_quantity × (finished_qty / planned_quantity)` (`:1445`) ile hesaplanır — ıskarta birimlerin tükettiği bileşenler hiç düşülmez → **bileşen stoğu sistematik fazla.**
- **İkincil kusur (cumulative bound yok):** B4 üst sınırı `scrap > planned_quantity → 400` (`:1538`) **teyit başına**, kümülatif değil.
- **Öneri:** 261'i `good + scrap` üzerinden tüket; 131'i yalnız `good` kadar tut. Kümülatif fire bağı ekle.

### [ORTA] PLANNED emir, release edilmeden doğrudan teyit edilebiliyor (state-machine açığı)
- **Kök neden:** `confirm_order` yalnız `CANCELLED`/`COMPLETED` durumunu reddeder (`:1506-1509`); `PLANNED` engellenmez → release (MRP + kritik bileşen kapısı) baypas edilir.
- **Öneri:** `confirm_order` başında `order.status in ("RELEASED","PARTIALLY_CONFIRMED")` zorla.

### [ORTA] Sipariş onay-iptalinde RELEASED emir + alt emir + SAT orphan kalır (R-4)
- **Kök neden:** `_cancel_planned_production_for_sales_order` (`sales_order_service.py:1212-1222`) yalnız `PLANNED` + teyitsiz iptal eder; RELEASED kök/alt emir + SAT temizlenmez.
- **Öneri:** İptalde tüm bağlı ağaç teyitsizse cascade iptal; teyit varsa uyar.

### [ORTA] Çoklu depo körlüğü (R-5) — bilinen tasarım sınırı
### [ORTA] MRP patlatmada bloklu ara-mamul sessizce atlanıyor (`:669-672` `except ERPException: continue`) → `skipped`'e gerekçe yaz.
### [DÜŞÜK] Oransal bileşen tüketiminde yuvarlama kayması (son teyitte kalanı telafi et).
### [DÜŞÜK] Çizelgeleme planned_quantity bazlı + kilitsiz (ÜR-7 v1).
### [DÜŞÜK · DOĞRULANMALI] `reversed_movement_id` eski tenant şemalarında ALTER ile eklenmiyor (deploy doğrulaması).

## Özet — Deploy öncesi düzeltilecek gerçek bug'lar
1. **(YÜKSEK)** Fire bileşen tüketimine yansımıyor + kümülatif sınırsız.
2. **(YÜKSEK)** İhtiyaç planı re-approve'da çift/orphan emir.
3. **(ORTA)** PLANNED emir release atlanarak teyit edilebiliyor.
4. **(ORTA)** Sipariş iptalinde RELEASED emir/alt-emir/SAT orphan.

**Tasarım sınırı:** çoklu depo körlüğü, çizelge↔üretim ayrıklığı, ondalık birim barkod.
