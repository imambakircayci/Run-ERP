# RUN ERP — Entegrasyon / Senaryo test raporu

**Tarih:** 2026-04-11  
**Kapsam:** Cari, malzeme, paket (dinamik/statik), mal kabul, stok transferi, depo; backend düzeltmeleri, otomatik testler, Docker.

---

## Özet

| Alan | Sonuç |
|------|--------|
| Backend birim testleri (Docker `test` profili) | **34 passed** |
| Dinamik paket + mal kabul kuralı | **Eksikti; eklendi** (taslak oluşturma + tüm stok etkili hareketler) |
| Depolar arası transfer + dinamik paket | **Eksikti; eklendi** |
| Mal kabul UI | Dinamik paketler listeden **çıkarıldı** + açıklama metni |
| Tam E2E (tarayıcı + gerçek tenant DB) | Bu oturumda **manuel senaryo listesi** olarak dokümante edildi; otomasyon API login/tenant ile genişletilebilir |

---

## Yapılan kod düzeltmeleri

1. **`PurchaseReceiptService.create_draft`**  
   Satır malzemesi `bundle_type == "DYNAMIC"` ise **400** — taslak oluşturulmaz.

2. **`StockService._post_movement_internal`**  
   Dinamik paket için `stock_effect != 0` olan tüm hareketler reddedilir (manuel giriş, sayım, transfer parçaları vb.).

3. **`StockService.post_warehouse_transfer`**  
   Dinamik paket malzemesi için depo transferi **400**.

4. **Mevcut:** `transfer_stock` (malzeme arası) zaten dinamiği reddediyordu.

5. **Frontend `MalKabulScreen.tsx`**  
   Malzeme seçiminde `bundle_type !== 'DYNAMIC'` filtresi; statik paket etiketi.

6. **Yeni testler:** `tests/test_dynamic_bundle_procurement.py`

---

## Docker güncelleme komutları

Backend (API + Postgres + Redis + Nginx):

```bash
cd Run-ERP/ERP-Backend
docker compose pull
docker compose build --pull
docker compose up -d --build
```

Sadece birim testler:

```bash
cd Run-ERP/ERP-Backend
docker compose --profile test run --rm test
```

Frontend:

```bash
cd Run-ERP/ERP-Frontend
docker compose build --pull
docker compose up -d --build
```

---

## Test senaryoları ve akışlar (manuel / E2E rehberi)

Aşağıdaki akışlar **yetki** gerektirir: cari, malzeme, stok, satınalma mal kabul, depo yönetimi vb. Lisans paketinde ilgili `dashboard.*` anahtarları tanımlı olmalıdır.

### S1 — Cari oluşturma ve listeleme

1. **Giriş** → Dashboard.  
2. **Cari** → Yeni cari (veya liste).  
3. **Beklenen:** Kayıt oluşur, listede görünür.  
4. **API:** `POST/GET` partner uçları (X-Tenant-ID ile).

### S2 — Normal malzeme (paket değil)

1. **Malzeme yönetimi** → Yeni malzeme.  
2. Paket alanı: “normal malzeme”.  
3. Stok yönetimi açık, birim seçimi.  
4. **Beklenen:** Kayıt + stok bakiyesi ekranlarında kullanılabilir.

### S3 — Statik paket malzeme

1. Aynı formda **Statik paket** seç.  
2. Kaydet.  
3. **Mal kabul** → Malzeme listesinde **(statik paket)** ile görünür, seçilebilir.  
4. Taslak oluştur → Post.  
5. **Beklenen:** 101 hareketi, stok artışı (stok yönetimi açıksa).

### S4 — Dinamik paket malzeme

1. Formda **Dinamik paket** seç, kaydet.  
2. **Mal kabul** → Bu malzeme **dropdown’da yok** (UI).  
3. API ile zorla taslak denemesi: **400**, mesajda “Dinamik paket”.  
4. **Stok → Siparişsiz mal girişi (501)** veya benzeri manuel artış: **400**.  
5. **Malzeme transferi** kaynak/hedef dinamik: **400** (önceden vardı).  
6. **Depolar arası transfer** dinamik malzeme: **400** (yeni).

### S5 — Mal kabul (statik + normal bileşen)

1. Tedarikçi (opsiyonel), tarih, para birimi.  
2. Satır: **normal** veya **statik paket** malzeme, miktar, net birim fiyat.  
3. Taslak kaydet → Post.  
4. **Beklenen:** Stok bakiyeleri güncellenir; dinamik paket satırı kabul edilmez.

### S6 — Stok: malzeme arası transfer

1. İki normal (veya statik, stoğu olan) malzeme; kaynakta yeterli stok.  
2. **Stok → Malzeme transferi**.  
3. **Beklenen:** 711/712 hareketleri.

### S7 — Çoklu depo: depo ayarı ve transfer

1. **Depo yönetimi** → Çoklu depo aç (stok ayarı yetkisi gerekir).  
2. En az iki depo; birinde stok.  
3. **Depolar arası transfer** → kaynak/hedef seç, post.  
4. **Beklenen:** 301/303 çifti.

### S8 — Stok sıfırlama

1. Malzeme + depo seç, sıfırla (yetkili kullanıcı).  
2. **Beklenen:** Pozitif bakiye 562 ile kapanır.  
3. Dinamik paket için anlamlı bakiye olmaması gerekir; hareket denemesi reddedilir.

### S9 — BOM / dinamik paket patlatma (varsa)

1. Dinamik paket için BOM ve satış patlatma API’si (`explode_bundle_for_sale`) dokümantasyona göre.  
2. **Beklenen:** Stok hareketleri **bileşen** malzemelerde; paket kaleminde tutulmaz.

### S10 — Yetkisiz kullanıcı

1. Sadece malzeme görüntüle olan kullanıcı ile stok post ekranları.  
2. **Beklenen:** UI’da menü yok veya 403; katalog filtreli.

---

## Otomatik test envanteri (pytest)

| Dosya | Konu |
|-------|------|
| `test_permissions.py` | İzin normalizasyonu |
| `test_material_bundle_schema.py` | bundle_type şema |
| `test_dynamic_bundle_procurement.py` | Dinamik paket + mal kabul / 501 |
| `test_movement_types.py` | Hareket kataloğu |
| `test_stock_reversal_map.py` | İptal eşlemesi |
| `test_license_renewal.py` | Lisans |
| `test_fi_posting_service.py` | Muhasebe |

**Not:** Tam API E2E (login → JWT → tenant → CRUD zinciri) için ayrı test klasörü veya Playwright önerilir; mevcut suite birim + servis odaklıdır.

---

## Sonuç

- Dinamik paketler için **mal kabul ve stok girişi** artık backend’de tutarlı şekilde **engelleniyor**; UI tarafında mal kabul listesi de filtreleniyor.  
- **34** pytest senaryosu Docker içinde yeşil.  
- Üretim için `docker compose build --pull && up -d --build` ile imajların güncellenmesi önerilir.
