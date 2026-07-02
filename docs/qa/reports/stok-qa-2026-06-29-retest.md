# QA Re-Test Raporu — STOK düzeltmeleri (bağımsız) — 2026-06-29

## Kapsam
Önceki rapor (`docs/qa/reports/stok-qa-2026-06-29.md`) bulgularının düzeltmelerini bağımsız doğrulama.
Backend **ayakta** (`/api/v1/health` 200). Canlı testler `test@ofu.com` (multi-warehouse KAPALI, tek depo).
İncelenen: `api/v1/stock.py`, `schemas/stock.py`, `services/stock_service.py`, `db/session.py`,
`api/v1/router.py`, `features/stock/components/StockMovementWorkspace.tsx`,
`features/stock/services/stockApi.ts`, `features/stock/components/WarehouseCreateWizard.tsx`.

---

## Düzeltme 1 — [YÜKSEK] Batch atomiklik — ⚠️ KOD DOĞRU / ÇALIŞAN SÜREÇ ESKİ

**Kod doğrulaması ✅ (statik, kesin):**
- İki YENİ uç mevcut: `POST /movements/batch` (`stock.py:140-155`), `POST /warehouse-transfer/batch`
  (`stock.py:182-206`). Şemalar `StockMovementBatchRequest`/`StockWarehouseTransferBatchRequest`
  (`schemas/stock.py:66-73`, `min_length=1, max_length=200`). AST ile iki POST route da teyit edildi.
- Atomiklik kanıtı (kod akışı): Her batch ucu **tek `service`** (tek `AsyncSession`) enjekte eder ve
  döngüde N kez `post_movement` / `post_warehouse_transfer` çağırır (`stock.py:150-151`, `191-199`).
  Servis metotları yalnız `flush()` yapar, **`commit()` YOK** (grep `stock_service.py`: yalnız satır
  637 ve 889 = `flush`). Commit **tek noktada** `get_db_session` request başarıyla bitince
  (`db/session.py:58`). Herhangi bir satır `ERPException` atarsa → `except: rollback` (`session.py:59-61`)
  → tüm batch geri alınır. **All-or-nothing garantisi kod düzeyinde kesin.**
- Frontend: `StockMovementWorkspace.doSave()` artık satır-döngüsünde tek-tek POST etmiyor; tüm satırları
  toplayıp **TEK** `postMovementBatch` / `postWarehouseTransferBatch` çağrısı yapıyor
  (`StockMovementWorkspace.tsx:308-360`). `stockApi.ts:81-89, 133-137` tek `{items:[...]}` POST'u atıyor.

**Canlı test ⚠️ BLOKE — çalışan süreç güncellenmemiş:**
- `python batch_atomicity_test.py` (test@ofu.com): batch POST → **HTTP 404 "Not Found"**.
- Canlı OpenAPI yalnız `/api/v1/stock/movements` sunuyor; `/movements/batch` ve `/warehouse-transfer/batch`
  **YOK**. `git status`: `app/api/v1/stock.py` working-tree'de değişmiş (+47 satır, batch eklendi) ama
  **çalışan uvicorn süreci bu değişiklikten önce başlatılmış / reload edilmemiş**.
- Sonuç: T1 (atomik rollback) ve T5 (birim hatası rollback) testleri "PASS" raporladı ama bu yanıltıcı —
  her ikisi de batch ucunun 404 dönmesi + bakiyenin hiç değişmemesi nedeniyle (gerçek atomik rollback
  değil, uç hiç yok). T2/T3/T4 FAIL — yine 404 kaynaklı.
- **Karar: Düzeltme kod düzeyinde doğru ve atomik; canlı doğrulama için backend YENİDEN BAŞLATILMALI.**
  Reload sonrası batch ucu canlı koşulmadan deploy edilmemeli.
- **DOĞRULANMALI (deploy şartı):** Backend restart sonrası `batch_atomicity_test.py` koşulup
  T1=PASS (2. satır 409 → 1. satır bakiyeye yazılmadı), T2/T3=PASS, T4=PASS (101/301 batch'te de 400)
  görülmeli.

---

## Düzeltme 2 — [ORTA] COUNT sistem-miktarı doğru depodan — ✅ + DÜŞÜK residual

**✅ Düzeltildi:** `addMaterial` artık `countWh = sourceWh || destWh` hesaplayıp
`getBalance(m.id, { warehouse_id: countWh })` ile okuyor (`StockMovementWorkspace.tsx:215-216`).
COUNT fark hareketi de aynı `sourceWh || destWh` deposuna yazılıyor (`:333`). System ve hedef depo
artık tutarlı; önceki "param'sız okuma → varsayılan/birleşik bakiye" sapması kapandı.

**⚠️ DÜŞÜK residual (raporun öngördüğü kalan açık):** `system` değeri yalnız satır **eklenirken** çekiliyor.
Sayım Deposu (`sourceWh`) satır eklendikten SONRA değiştirilirse mevcut satırların `system` değeri yeniden
çekilmiyor — `onChange={setSourceWh}` (`:484`) bir re-fetch tetiklemiyor; ilgili useEffect yok (tek
useEffect referans verisi yükler, `:167`). Multi-warehouse açık tenant'ta: önce malzeme ekleyip sonra
Sayım Deposunu değiştiren kullanıcı bayat `system` ile hatalı `diff` üretebilir. **Öneri:** `sourceWh`
değişince COUNT modunda satırların `system`/`qty`'sini yeniden çeken bir effect ekle, veya depo değişince
satırları temizle/uyar. Multi-warehouse KAPALI ortamda tetiklenmez.

---

## Düzeltme 3 — [ORTA] Varsayılan depo toggle'ı — ✅ TAM TEMİZLENDİ

**✅ Düzeltildi:** `WarehouseCreateWizard.tsx`'de:
- `setDefaultWarehouse` import/çağrısı **yok** — `handleSave` yalnız `createWarehouse({code, name,
  branch_id, address, sort_order})` çağırıyor (`:377-383`); `set-default` çağrısı tamamen kaldırılmış.
- "Varsayılan depo" toggle'ı **yok**; kalan ToggleRow'lar farklı/geçerli özellikler (stok takibi,
  negatif stok, sayım kilidi, adresli depo, e-irsaliye vb. `:722-725, 778, 913-916`). Yanıltıcı/ölü
  UI kalmadı. `warehouseApi`'de `setDefaultWarehouse` referansı grep'te bulunmadı.

---

## Regresyon / Yan-Etki

- **Tek-satır uçlar bozulmadı:** `POST /movements` (`stock.py:125-137`) ve `POST /warehouse-transfer`
  (`:158-179`) imzaları/akışı değişmedi; batch uçları bunları sarmalamadan **aynı servis metotlarını**
  doğrudan çağırıyor. Canlı: tek-satır 501 girişi 200 döndü (mevcut uç çalışıyor).
- **Manuel kapı batch'te de geçerli:** Batch döngüsü `service.post_movement`'i çağırıyor; 101/102/301-304
  reddi `post_movement` içinde (`stock_service.py:266-276`) — her satıra otomatik uygulanır. Statik kesin;
  canlı 404 nedeniyle teyit backend restart'a bağlı (DOĞRULANMALI).
- **Şema cap (`le=99999999999999.9999`):** batch satırları da `StockMovementCreate`/
  `StockWarehouseTransferRequest` kullandığından üst sınır + `gt=0` her satıra uygulanır
  (`schemas/stock.py:25, 50, 62`).
- **GELEN kontratlar (101/261/131/601):** Bu re-test diff'inde dokunulmadı; batch eklemesi yalnız manuel
  uç katmanı. Üretim/satış/satınalma kendi servis metotlarını kullanmaya devam ediyor.

## Derleme
- Backend `py_compile` (stock.py, schemas/stock.py, stock_service.py): **OK**.
- Frontend `npx tsc --noEmit`: **0 hata** (EXIT 0).

## KB-DRIFT
- Önceki rapordaki KB-DRIFT notları (şema cap kapandı, ÜR-5 storno belgelenmemiş, set-default daima 400)
  hâlâ geçerli; `docs/qa/knowledge/stock.md` güncellenmeli. Bu re-testte yeni drift saptanmadı.

## Özet ve Deploy Kararı

| Düzeltme | Durum |
|---|---|
| 1. Batch atomiklik | ⚠️ Kod doğru & atomik (statik kesin) — **canlı doğrulanamadı, backend reload gerekli** |
| 2. COUNT doğru depo | ✅ Düzeltildi (+ DÜŞÜK residual: depo sonradan değişince system bayat) |
| 3. Varsayılan toggle | ✅ Tam temizlendi |

**Deploy: KOŞULLU — yeni regresyon yok, kod sağlam; ANCAK batch ucu canlı koşulmadan deploy edilmemeli.**
- Düzeltmelerin tamamı koddan doğrulandı; atomiklik garantisi `flush`-only + tek-session + `get_db_session`
  commit/rollback noktalarıyla yapısal olarak kesin.
- **TEK BLOKE EDEN:** Çalışan backend eski koddan ayakta (batch uçları 404). Deploy/canlı doğrulama öncesi
  backend yeniden başlatılıp `batch_atomicity_test.py` ile T1–T4 PASS teyit edilmeli. Yeni dağıtım zaten
  taze süreç başlatacağından prod deploy'da bu otomatik çözülür; uyarı yalnız "şu anki canlı ortamda test
  ettim" yanılgısına düşülmemesi içindir.
- ORTA/DÜŞÜK kalan: COUNT depo-sonradan-değişme residual'i multi-warehouse açık tenant'ı etkiler;
  tek-depo deploy'u bloke etmez.
