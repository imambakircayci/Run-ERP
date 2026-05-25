# Satış Süreci — Test Runbook (Tek Referans)

> **Bu dosya bir "runbook"tur.** Kullanıcı _"bu dosyayı programda çalıştır"_ dediğinde, Claude
> bu dokümanı baştan sona okuyup **§1 İş Akışı**'nı uygular: testleri koşar, hataları teşhis eder,
> düzeltir, yeniden koşar ve özet verir. Hem **API/backend** hem de **ön yüz (UI)** akışları kapsanır.

İçindekiler:
1. [Claude için çalıştırma iş akışı](#1-claude-için-çalıştırma-iş-akışı)
2. [Ortam (servisler, portlar, test kullanıcısı, token)](#2-ortam)
3. [Çalıştırma komutları ve beklenen çıktı](#3-çalıştırma-komutları)
4. [Hata bulunca: teşhis ve düzeltme döngüsü](#4-hata-bulunca-teşhis-ve-düzeltme)
5. [Ön yüz (UI) testi](#5-ön-yüz-ui-testi)
6. [Temel kavramlar](#6-temel-kavramlar)
7. [API kontrat referansı](#7-api-kontrat-referansı)
8. [Senaryo kataloğu (SAT-01..12)](#8-senaryo-kataloğu)
9. [Negatif / kenar senaryolar](#9-negatif--kenar-senaryolar)
10. [Bilinen hata & düzeltme günlüğü](#10-bilinen-hata--düzeltme-günlüğü)
11. [Güvenlik & temizlik garantileri](#11-güvenlik--temizlik-garantileri)

---

## 1. Claude için çalıştırma iş akışı

Kullanıcı bu dosyayı "çalıştır" dediğinde sırasıyla:

1. **Ortamı doğrula** (§2): `docker compose ps` ile backend(:8000)+db+frontend ayakta mı? Değilse `docker compose up -d`.
2. **API/backend testlerini koş** (§3):
   - `python docs/qa/scripts/sales_e2e_api.py --keep-going`
   - Tüm senaryolar PASS ise **§5 UI testine** geç.
3. **FAIL varsa** (§4): backend traceback'ini `docker logs runerp-backend-1` ile al → kök nedeni bul →
   kod/migration düzelt → ilgili senaryoyu `--only SAT-xx` ile yeniden koş → yeşil olunca tüm seti tekrar koş.
4. **UI testi** (§5): dev sunucu `:3100`'de test kullanıcısıyla giriş yap, ekran revizyonlarının
   etkilediği akışları manuel sür, **console'da `Maximum update depth exceeded` / hata** ve **donma** kontrol et.
5. **Özet ver:** PASS/FAIL tablosu, bulunan/düzeltilen hatalar, §10 günlüğüne ekle.

**Altın kural:** Script kendi belgelerini oluşturur ve **siler** (§11). Gerçek tenant verisi kirlenmez.
Bir koşu yarıda kalırsa `--no-cleanup` kullanmadıysan kalıntı olmaz; şüphede §11'deki kalıntı sorgusunu çalıştır.

---

## 2. Ortam

**Docker yığını** (kök `docker-compose.yml`, proje adı `runerp`):

| Servis | Konteyner | Port (host) | Not |
|---|---|---|---|
| backend (FastAPI) | `runerp-backend-1` | `8000` | `uvicorn --workers 4`. API kökü `/api/v1`. |
| frontend (Next 16) | `runerp-frontend-1` | `3000` | **production build** (HMR yok). |
| db (PostgreSQL 15) | `runerp-db-1` | `5432` | env: `ERP-Backend/.env` |
| nginx | `runerp-nginx-1` | `8080` | her ikisini proxiler |
| redis | `runerp-redis-1` | `6379` | |

**Dev sunucu (UI iterasyonu için, HMR'li):** `npm --prefix ERP-Frontend run dev -- -p 3100` → `:3100`.
`/api/*` istekleri `next.config.ts` rewrite ile `http://127.0.0.1:8000`'e (çalışan backend) gider.
Claude bunu `preview_start` (`.claude/launch.json` → `erp-frontend`) ile başlatır.

**Tenant'lar** (`public.tenants`):
- `omer` → şema `tenant_5f25d80806ac` → kullanıcı `omerfarukuray5@gmail.com` (asıl çalışma verisi: cari/malzeme/sipariş/fatura var).
- `faruk` → şema `tenant_0be19913bddf` → yalnızca malzeme import test verisi (cari yok).

**Test kullanıcısı (QA için oluşturuldu, omer tenant, is_superuser):**
- E-posta: `claudeqa@gmail.com`  ·  Parola: `Test1234!`
- Script `--login` ile token alır; `X-Tenant-ID` JWT payload'ından çözülür.

**Token (gerekirse manuel API çağrısı için):** backend container kendi fonksiyonuyla üretir:
```bash
docker exec runerp-backend-1 python -c "from app.core.security import create_access_token; \
print(create_access_token({'sub':'<user_id>','tenant_id':'a5caac2c-ef65-4957-bbe3-4b6266605207','email':'claudeqa@gmail.com'}))"
```
API çağrısı header'ları: `Authorization: Bearer <token>` + `X-Tenant-ID: a5caac2c-ef65-4957-bbe3-4b6266605207`.

**DB sorgusu (teşhis için):**
```bash
printf "%s\n" "SELECT ... ;" | docker exec -i runerp-db-1 sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -t -A -F"|"'
```

---

## 3. Çalıştırma komutları

**Script katmanı (canlı API, asıl koşu):**
```bash
cd <repo>                                   # Run-ERP kökü
python docs/qa/scripts/sales_e2e_api.py                 # tüm senaryolar
python docs/qa/scripts/sales_e2e_api.py --only SAT-01,SAT-08
python docs/qa/scripts/sales_e2e_api.py --keep-going    # hata olsa da devam et (tam tablo için)
python docs/qa/scripts/sales_e2e_api.py --no-cleanup    # belgeleri bırak (hata ayıklama)
python docs/qa/scripts/sales_e2e_api.py --verbose       # hata izini yazdır
```
Beklenen son satır: `TOPLAM: 17 PASS · 0 FAIL · 17 senaryo`.

**Backend pytest katmanı (aynı senaryolar):**
```bash
cd ERP-Backend/backend
python -m pytest tests/integration/test_sales_flows_e2e_api.py -m integration -q
```
Beklenen: `17 passed` (senaryolar `SCENARIOS`'tan otomatik parametrize edilir). Uygulama
erişilemiyorsa testler **skip** olur (CI'da DB'siz yeşil).

**İlgili birim testleri (regresyon, DB'siz):**
```bash
cd ERP-Backend/backend
python -m pytest tests/ -m "not integration" -q
```

> Gereksinim: host'ta Python 3.11+ ve `httpx`. Çalışan docker yığını.

---

## 4. Hata bulunca: teşhis ve düzeltme

1. **HTTP 4xx/5xx** → script `ApiError` ile method+path+gövdeyi basar. 5xx ise gövde "Internal Server Error"
   olabilir; **gerçek traceback backend logundadır:**
   ```bash
   docker logs runerp-backend-1 --tail 150 | grep -viE "GET /api/v1/health|child process" | tail -50
   ```
2. **HTTP 000 / boş yanıt** → worker yeniden başlamış olabilir; isteği tekrarla. Sürekliyse worker çökmesi
   (logda `Started server process` / `Child process died`) — ağır endpoint'te exception worker'ı düşürüyor olabilir.
3. **Servis metodunu izole çağır** (HTTP'siz tam traceback için): container içinde küçük bir async script ile
   `SalesXxxService(session, tenant_id=...)` kurup metodu çağır, `traceback.print_exc()`.
4. **Şema kayması şüphesi** (`column ... does not exist`): model ↔ DB sütun farkını denetle (bkz §10 deseni),
   eksikse **idempotent repair migration** ekle (`ADD COLUMN IF NOT EXISTS`, tüm tenant şemaları için döngü),
   `alembic upgrade heads` ile uygula.
5. **Düzelttikten sonra:** `--only SAT-xx` ile o senaryoyu, sonra tüm seti yeniden koş. §10 günlüğüne yaz.

**Katman izolasyonu:** Sorun script'te mi backend'de mi? Aynı API'yi `curl` ile elle çağır; çalışıyorsa
hata script payload'unda, çalışmıyorsa backend'de.

---

## 5. Ön yüz (UI) testi

Ekran revizyonlarının etkilediği akışlar UI'da da doğrulanır. Bilinen şikâyetler: **(a) popup (kaydet/iptal)
sonrası ekran donması**, **(b) serbest fatura kesilememesi**.

**Hazırlık:** dev sunucuyu başlat (`preview_start` → `erp-frontend`, `:3100`), `:3100/login` üzerinden
`claudeqa@gmail.com` / `Test1234!` ile gir.

**Donma teşhisi (kritik):** Bu projede donmanın bilinen kök nedeni **React 19/Next 16 + Turbopack altında
sonsuz render döngüsü** (`Maximum update depth exceeded`) — kötü `useEffect/useCallback/useMemo` bağımlılığı
(deps'te her render yeniden üretilen obje/array). Her UI adımından sonra:
- `preview_console_logs` (level=error) ile **`Maximum update depth exceeded`** ara.
- Ekran tıklamalara yanıt veriyor mu? (modal overlay/pointer-events/scroll-lock takılı kalmış olabilir).
- `preview_screenshot` ile görsel doğrula.

**UI rotaları:**
| Akış | Rota |
|---|---|
| Hub (teklif/sipariş/teslimat/fatura) | `/dashboard/sales` |
| Teklif | `/dashboard/sales/teklif` |
| Sipariş | `/dashboard/sales/siparis` |
| Teslimat | `/dashboard/sales/teslimat` |
| Siparişli fatura | `/dashboard/sales/fatura` |
| **Serbest fatura** | `/dashboard/sales/fatura/serbest` |
| Fatura/teklif listesi | `/dashboard/sales/teklif-listesi` |

Her senaryonun "UI Adımları" notu §8'dedir. Kaydet/iptal popup'ı (`SalesFlowActionPopup`) sonrası
ekranın **donmadığı** ve liste/satırların yenilendiği her akışta kontrol edilir.

---

## 6. Temel kavramlar

- **`delivery_note_policy`** (sipariş başlığı) akışı belirler:
  - `REQUIRED` → fatura öncesi **teslimat (irsaliye)** zorunlu. Stok çıkışı **601** teslimatta. Faturada ek stok hareketi yok.
  - `NOT_USED` → teslimat yok; fatura **601**'i doğrudan basar. **Çoklu sipariş → tek fatura** yalnızca bu modda.
- **Durum makinesi:** `DRAFT → CONFIRMED → (PARTIALLY_DELIVERED) → (DELIVERED) → PARTIALLY_INVOICED → INVOICED`.
  Durum, stok-yönetimli satırların teslim/fatura miktarlarından **türetilir**.
- **Stok hareket tipleri:** `601` satış çıkışı, `602` çıkış iptali, `603` satış iade girişi, `604` serbest/direkt fatura çıkışı.
- **Cari fişler:** Satış faturası → `CUSTOMER_SALES_INVOICE` (borç). İade faturası → `CUSTOMER_SALES_RETURN_INVOICE` (alacak).
- **Sipariş onayı (confirm) yan etkileri:** stok rezervasyonu + **SAT (satınalma talebi)** + (BOM varsa) planlı üretim emri.
  Satınalınan malzemeli her onay SAT üretir → SAT şeması doğru olmalı (bkz §10).
- **İade akışı:**
  - `REQUIRED` iade siparişi: **iade teslimatı 603** basar; **credit note 603'ü atlar** (çift sayım yok), sadece cari alacak.
  - Direkt iade faturası (return order yok / NOT_USED): credit note hem **603** hem cari alacak basar.
- **Önkoşullar:** Teslimat/fatura için sipariş **CONFIRMED**. Çoklu-sipariş faturada tüm siparişler aynı
  `partner_id, currency_code, exchange_rate, warehouse_id` ve `NOT_USED` olmalı.
- **Negatif stok:** Malzeme `allow_negative_stock=true` ise teslimat/fatura/rezervasyon stok engeline takılmaz
  (script bu tür malzeme seçer — ör. omer `HM-000001`).

---

## 7. API kontrat referansı

Tüm uçlar: `Authorization: Bearer <token>` + `X-Tenant-ID: <uuid>`. Kök: `/api/v1`.

| İşlem | Method + Path | Önemli gövde alanları |
|---|---|---|
| Sipariş oluştur (DRAFT) | `POST /sales/orders` | `partner_id, order_date, currency_code, delivery_note_policy("REQUIRED"\|"NOT_USED"), warehouse_id, lines[]` |
| Tekliften sipariş | `POST /sales/orders/from-quote` | yukarısı + `quote_reference, quote_date` |
| Sipariş onayla | `POST /sales/orders/{id}/confirm` | — |
| Onay iptal | `POST /sales/orders/{id}/cancel` | — |
| Sipariş sil | `DELETE /sales/orders/{id}` | yalnızca faturasız/teslimatsız |
| İade siparişi taslağı | `POST /sales/orders/return-draft` | `source_invoice_id` |
| Teslimat oluştur+post | `POST /sales/deliveries` | `sales_order_id, delivery_date, warehouse_id, lines[{sales_order_line_id, quantity}]` |
| Teslimat sil | `DELETE /sales/deliveries/{id}` | POSTED, faturasız |
| Fatura (sipariş+teslimat) | `POST /sales/invoices` | `sales_order_id, invoice_date, lines[{sales_order_line_id, quantity}]`; çoklu için `sales_order_ids[]`; teslimat bağı `sales_delivery_ids[]` |
| Serbest fatura taslağı | `POST /sales/invoices/standalone` | `partner_id, invoice_date, currency_code, lines[{line_no, material_id, unit_of_measure_id, quantity, unit_price, vat_rate, otv_rate}]` |
| Serbest fatura post | `POST /sales/invoices/{id}/post` | — |
| İade fatura taslağı | `POST /sales/invoices/credit-notes/draft` | `source_invoice_id, invoice_date, lines[{source_invoice_line_id, quantity}]`, ops. `return_order_id` |
| İade fatura post | `POST /sales/invoices/{id}/credit-note/post` | — |
| İade edilebilir satırlar | `GET /sales/invoices/{id}/returnable-lines` | → `source_invoice_line_id, max_returnable, ...` |
| Fatura sil | `DELETE /sales/invoices/{id}` | POSTED ise stok+voucher geri alır |

**Satır miktar alanı `Decimal`** — script string ("10") gönderir; sayı da kabul edilir.

---

## 8. Senaryo kataloğu

Her senaryonun script fonksiyonu `docs/qa/scripts/sales_e2e_api.py` içinde aynı ID ile (`sat_01` …).
"Doğrulanan" = script'in assert ettiği; "UI Adımları" = manuel ön yüz kontrolü.

### İLERİ AKIŞLAR

#### SAT-01 — Teklif → Sipariş → Tam Teslimat → Tam Fatura (REQUIRED)
- **API:** from-quote sipariş(Q=10) → confirm → delivery(10) → invoice(10, `sales_delivery_ids`).
- **Doğrulanan:** DRAFT→CONFIRMED→DELIVERED→(fatura POSTED)→INVOICED.
- **Beklenti (genişletilebilir):** teslimatta 601=Q; faturada ek stok yok; `CUSTOMER_SALES_INVOICE` = satır toplamı (KDV dahil).
- **UI:** Teklif → "Siparişe çevir" → onayla → "Teslimat oluştur" → "Fatura oluştur". Her popup sonrası **donma yok**.

#### SAT-02 — Kısmi teslimatlar → Tam Fatura (REQUIRED)
- **API:** sipariş(10) confirm → delivery(4) [PARTIALLY_DELIVERED] → delivery(6) [DELIVERED] → tek invoice(10, iki teslimat) → INVOICED.
- **Doğrulanan:** ara durum PARTIALLY_DELIVERED; tek fatura iki teslimatı kapsar.

#### SAT-03 — Kısmi teslimatlar → Kısmi Fatura (REQUIRED)
- **API:** sipariş(10) confirm → delivery(4)+delivery(6) → invoice(4) [PARTIALLY_INVOICED] → invoice(6) [INVOICED].
- **Doğrulanan:** PARTIALLY_INVOICED ara durumu; iki ayrı satış faturası.

#### SAT-04 — Direkt fatura (NOT_USED, teslimatsız)
- **API:** sipariş(5, NOT_USED) confirm → invoice(5) (teslimat yok) → INVOICED.
- **Doğrulanan:** teslimat belgesi yok; 601 faturada; rezervasyon faturada tüketilir.

#### SAT-05 — Kısmi birden fazla fatura (NOT_USED)
- **API:** sipariş(10, NOT_USED) confirm → invoice(4) [PARTIALLY_INVOICED] → invoice(6) [INVOICED].

#### SAT-06 — Birden fazla sipariş → Tek fatura (NOT_USED)
- **API:** sipariş A(3)+B(7) confirm → tek invoice(`sales_order_id`=A, `sales_order_ids`=[A,B], her iki satır) → A ve B INVOICED.
- **Doğrulanan:** tek fatura iki siparişi kapsar (`sales_invoice_order_links` iki kayıt).

#### SAT-07 — Direkt sipariş üzerinden (teklifsiz)
- **API:** REQUIRED varyant (sipariş→teslimat→fatura) + NOT_USED varyant (sipariş→direkt fatura), `from-quote` olmadan.
- **Doğrulanan:** `quote_reference` boş; akış aynı tamamlanır.

#### SAT-08 — Serbest fatura
- **API:** `standalone` taslak [DRAFT] → `/post` [POSTED].
- **Doğrulanan:** DRAFT→POSTED; stok-yönetimli malzemede 604 + `CUSTOMER_SALES_INVOICE`.
- **UI (öncelikli):** Hub → "Serbest fatura" / nav → "Serbest satış faturası". Cari + satır + (TRY dışı ise kur) →
  "Taslağı kaydet" → "Onayla". Post sonrası popup kapanınca **donma yok**. _Bilinen şikâyet: UI'da kesilemiyor._

### İADE AKIŞLARI (önce POSTED kaynak fatura gerekir)

#### SAT-09 — İade siparişi → teslimat → (tam) İade Faturası (REQUIRED)
- **API:** kaynak fatura (SAT-01 gibi) → `return-draft`(source_invoice_id) [RETURN] → confirm → delivery(10) [603] →
  credit-note draft (source satırları, `return_order_id`) → post.
- **Doğrulanan:** iade siparişi RETURN; iade faturası CREDIT_NOTE/POSTED; credit note **603'ü tekrar basmaz**; cari alacak.

#### SAT-10 — İade siparişi → tam teslimat → kısmi İade Faturası
- **API:** SAT-09 gibi ama credit-note kısmi (4/10). **Doğrulanan:** kısmi credit note POSTED; `return_coverage=PARTIAL`.

#### SAT-11 — İade siparişi → kısmi teslimat → kısmi İade Faturası
- **API:** RETURN sipariş(10) confirm → delivery(4) [603] → credit-note(4) post.

#### SAT-12 — İade faturası (direkt, return order yok)
- **API:** NOT_USED kaynak fatura → credit-note draft (`return_order_id` YOK) → post.
- **Doğrulanan:** credit note **603 + cari alacak** birlikte; kaynak faturada iade kapsaması artar.

### MOCKUP UYARLAMASI GELİŞTİRMELERİ (SAT-13..17)

> `docs/satis-mockup-uyarlama.md`'deki son geliştirmelerin backend kontratını koruyan senaryolar.
> Görsel/UI revizyonları ekran adımlarında (UI Adımları) doğrulanır; aşağıdakiler API tarafını kilitler.

#### SAT-13 — Teslimat taşıma/lojistik + tahmini varış (round-trip)
- **API:** REQUIRED sipariş(6) confirm → delivery (tüm taşıma alanları: `transport_method, driver_name,
  driver_phone, vehicle_plate, vehicle_type, package_count, gross_weight_kg, volume_m3, estimated_arrival_at`)
  → `GET /sales/deliveries/{id}` ile yeniden oku.
- **Doğrulanan:** alanlar create yanıtında **ve** detay GET'inde aynen döner (migration `20260523_02` `estimated_arrival_at` dahil).
- **UI:** Teslimat → Sevkiyat detayı 4-kolon grid; kaydet sonrası alanlar korunur.

#### SAT-14 — Sipariş akış özeti (kokpit/liste) türetilmiş alanlar + filtre
- **API:** NOT_USED sipariş(10) confirm → kısmi invoice(4) → `GET /sales/orders/flow-summary?order_kind=NORMAL`.
- **Doğrulanan:** `order_total_qty=10, invoiced_total_qty=4, open_total_qty=6`; `teslimat_step=not_applicable`,
  `fatura_step=partial`, `delivery_note_policy=NOT_USED`. Yeni `delivery_note_policy=REQUIRED` süzgeci bu siparişi **hariç tutar**.
- **UI:** `/dashboard/sales` kokpit akış tablosu + KPI'lar.

#### SAT-15 — Hub KPI özeti uç noktası
- **API:** `GET /sales/hub/kpi-summary?date_from&date_to` → `period/open_orders/invoices/returns` bölümleri;
  ters tarih aralığı (`date_to < date_from`) → **400**.
- **UI:** Kokpit 4 KPI kartı + dönem pill'leri.

#### SAT-16 — Sipariş ihtiyaç planı uç noktası
- **API:** sipariş(8) confirm (plan otomatik onaylanır) → `GET /sales/orders/{id}/requirement-plan`.
- **Doğrulanan:** yanıt `status` + `lines_purchase`/`lines_production` listeleri içerir; `sales_order_id` eşleşir.
- **UI:** Sipariş → "İhtiyaç planı" accordion'u (lazy `getSalesRequirementPlan`).

#### SAT-17 — İade faturası liste alanları (kaynak belge no + iade nedeni)
- **API:** NOT_USED kaynak fatura(5) → credit-note (`return_reason` ile) post →
  `GET /sales/invoices?invoice_kind=CREDIT_NOTE`.
- **Doğrulanan:** liste satırında `source_invoice_document_no` **dolu** ve `return_reason` aynen döner
  (`SalesInvoiceListItem` alanları).
- **UI:** İade ekranı (`SalesReturnsScreen`) tablosu — kaynak belge + iade nedeni kolonları.

---

## 9. Negatif / kenar senaryolar

Regresyon koruması — bu davranışlar **bozulmamalı** (script'e `--only` ile eklenebilir / pytest'te ayrı):

| ID | Senaryo | Beklenti |
|---|---|---|
| SAT-N1 | DRAFT siparişe teslimat | 400 (CONFIRMED değil) |
| SAT-N2 | REQUIRED siparişte teslimatsız fatura | 400 (önce irsaliye) |
| SAT-N3 | Açık miktarı aşan fatura | 400 (miktar > teslim−fatura) |
| SAT-N4 | İade kapasitesini aşan credit note | 400 (returnable cap) |
| SAT-N5 | Uyumsuz para birimi/depolu çoklu-sipariş fatura | 400 |
| SAT-N6 | POSTED faturayı bağlı teslimat varken silme | İlişkili belge kuralı |

---

## 10. Bilinen hata & düzeltme günlüğü

| Tarih | Belirti | Kök neden | Düzeltme |
|---|---|---|---|
| 2026-05-23 | Sipariş onayı (confirm) **HTTP 500** | `purchase_requisition_headers.currency_code` sütunu omer **ve** faruk tenant şemalarında yoktu. Çok-kiracılı migration (`20260520_02`) bazı tenant'lara uygulanmadan kalmış; alembic uygulanmış sayıyordu. Onay SAT üretirken `UndefinedColumnError`. | Idempotent repair migration **`20260523_01`** (`ADD COLUMN IF NOT EXISTS`, tüm tenant şemaları). `alembic upgrade heads` ile uygulandı. E2E SAT-01 ile yakalandı. |
| 2026-05-24 | **Aralıklı HTTP 404 "Satış siparişi bulunamadı"** (yeni oluşturulan siparişte confirm/GET) ve REQUIRED'da **400 "teslimat için uygun durumda değil"** (confirm CONFIRMED dönmesine rağmen). E2E'de 12'de 11 FAIL; tek istekte oluşan sipariş DB'de DRAFT olarak duruyor ama sonraki istek göremiyor. | `app/db/session.py` `checkin` olay handler'ı `SET search_path TO public`'i **asyncpg adaptör cursor'ı** ile çalıştırıyordu; bu örtük bir transaction başlatıp **commit etmiyordu** → bağlantı havuza `idle in transaction` dö. `pg_stat_activity`'de 6 bağlantı 2+ saattir `idle in transaction`, son sorgusu `SET search_path TO public`. Donmuş MVCC snapshot'ı paylaşan istekler yeni commit'lenen satırları **göremiyor** (read-after-write görünürlük hatası, tüm modülleri etkiler). | `checkin` handler'ında SET sonrası `dbapi_connection.commit()` ile transaction kapatıldı (`SET` non-LOCAL olduğundan ROLLBACK değil COMMIT şart). Backend imajı `--no-cache` ile yeniden derlenip recreate edildi. Repro: `docs/qa/scripts/_repro_confirm.py` (create→GET→confirm döngüsü) + `pg_stat_activity` `idle in transaction` sayacı. |

**Şema kayması teşhis deseni** (gelecekte tekrar olursa): model `TenantBase.metadata` sütunlarını
`information_schema.columns` ile tenant başına karşılaştır; eksikleri idempotent repair migration ile ekle.

---

## 11. Güvenlik & temizlik garantileri

- Script her senaryonun belgelerini bir **Ledger**'da izler ve sonda **ters bağımlılık sırasıyla siler**:
  faturalar → teslimatlar → siparişler (POSTED silmeler stok 601/603/604 ve cari fişleri **geri alır**).
- Tüm test belgeleri `notes/note` alanında `[E2E-SALES-TEST]` işaretini taşır.
- **Kalıntı kontrolü** (koşu yarıda kaldıysa):
  ```bash
  printf "%s\n" "SELECT count(*) FROM tenant_5f25d80806ac.sales_order_headers WHERE notes LIKE '%E2E-SALES-TEST%';
  SELECT count(*) FROM tenant_5f25d80806ac.sales_invoice_headers WHERE note LIKE '%E2E-SALES-TEST%';" \
  | docker exec -i runerp-db-1 sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -t -A -F"|"'
  ```
  >0 ise kalıntı var; ilgili belgeleri DELETE uçlarıyla (fatura→teslimat→sipariş sırası) temizle.
- **pytest** katmanı da aynı oluştur-doğrula-temizle döngüsünü kullanır.
- Üretim DB'sinde değil; yalnızca yerel docker yığınında çalıştırılır.
