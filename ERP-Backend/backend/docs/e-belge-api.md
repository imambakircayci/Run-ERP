# e-Belge API Dokümanı (Detaylı)

Run ERP e-Belge (e-Fatura / e-Arşiv) modülünün kullandığı tüm API'ler — her ucun **başlıkları, path/query parametreleri, istek gövdesi (tip · zorunluluk · kısıt) ve örnek istek/yanıtları** ile.

İki katman vardır:

1. **NES dış API'si** — backend'in entegratör NES e-Çözüm'e attığı HTTP çağrıları.
2. **Run ERP dahili REST API'si** — frontend'in ve admin panelin backend'e attığı çağrılar.

**Kaynak dosyalar:** `app/services/ebelge_nes_service.py` · `app/services/ebelge_document_service.py` · `app/services/ebelge_sales_service.py` · `app/services/ebelge_ubl.py` · `app/api/v1/ebelge.py` · `app/api/v1/ebelge_admin.py` · `app/schemas/ebelge.py` · `app/services/ebelge_connection_service.py` · `app/core/ebelge_providers.py`

---

# BÖLÜM 1 — NES Dış API'si

## 1.0 Genel

| | |
|---|---|
| Base URL (test) | `https://apitest.nes.com.tr` |
| Base URL (prod) | `https://api.nes.com.tr` |
| Kimlik | `Authorization: Bearer <API_KEY>` — API anahtarı doğrudan token |
| Token endpoint | **YOK** (ayrı login/token değişimi yapılmaz) |
| Zaman aşımı | liste/işlem 25 sn, bağlantı testi 20 sn |

**Ortak istek başlıkları**

| Başlık | Değer | Not |
|--------|-------|-----|
| `Authorization` | `Bearer <API_KEY>` | Tüm uçlarda zorunlu |
| `Accept` | `application/json` | JSON uçlarda |
| `Accept` | `text/html` | `/html` uçlarında |
| `Content-Type` | `multipart/form-data` | `/uploads/document*` uçlarında (httpx otomatik) |
| `Content-Type` | `application/json` | `documentAnswer`, `draft/send` |

---

## 1.1 Bağlantı testi

**`GET /einvoice/v1/tags`**

| Tür | Ad | Tip | Zorunlu | Açıklama |
|-----|----|-----|---------|----------|
| Header | `Authorization` | string | ✔ | `Bearer <API_KEY>` |
| Header | `Accept` | string | ✔ | `application/json` |

Girdi gövdesi yoktur. Yorumlama: `2xx` → geçerli · `403` → geçerli ama yetki kısıtlı (yine OK) · `401` → geçersiz · diğer → doğrulanamadı.

---

## 1.2 Giden fatura listesi

**`GET /einvoice/v1/outgoing/invoices`**

**Query parametreleri**

| Ad | Tip | Zorunlu | Varsayılan | Açıklama |
|----|-----|---------|------------|----------|
| `page` | int | ✔ | 1 | Sayfa numarası (1'den) |
| `pageSize` | int | ✔ | 25 | Sayfa boyutu |
| `sort` | string | ✔ | `createdAt desc` | Sıralama ifadesi |
| `documentNumber` | string | ✖ | — | Belge no filtresi |
| `company` | string | ✖ | — | Firma adı / arama filtresi |

> `page`, `pageSize`, `sort` NES tarafında **zorunludur** — gönderilmezse 4xx döner.

**Yanıt (kısalt.)**
```jsonc
{
  "page": 1, "pageSize": 25, "totalCount": 19,
  "data": [{
    "id": "uuid", "documentNumber": "MHM2026000000005",
    "issueDate": "2026-05-20", "createdAt": "2026-05-20T10:00:00",
    "accountingCustomerParty": { "partyName": "...", "partyIdentification": "1234567801", "alias": "urn:mail:..." },
    "payableAmount": 80.0, "documentCurrencyCode": "TRY",
    "profileId": "TEMELFATURA", "invoiceTypeCode": "SATIS",
    "outgoingStatus": "EnvelopeHasBeenTransferredToReceiverSuccessfully",
    "recordStatus": "Succeed", "documentAnswer": "None",
    "errorDescription": null,
    "outgoingEnvelope": { "instanceIdentifier": "...", "code": "..." }
  }]
}
```

**Enum değerleri** — `recordStatus`: `Succeed | Waiting | Error` · `documentAnswer`: `None | Waiting | Accepted | Rejected` · `profileId`: `EARSIV*` → e-Arşiv, diğer → e-Fatura.

---

## 1.3 Giden fatura detayı

**`GET /einvoice/v1/outgoing/invoices/{uuid}`**

| Tür | Ad | Tip | Zorunlu | Açıklama |
|-----|----|-----|---------|----------|
| Path | `uuid` | string (UUID) | ✔ | Belge UUID'i |
| Header | `Authorization` | string | ✔ | Bearer |

Yanıt: `documentNumber, id, outgoingEnvelope, profileId, invoiceTypeCode, documentCurrencyCode, taxExclusiveAmount, taxTotalAmount, payableAmount, outgoingStatus, recordStatus`.

---

## 1.4 Giden olay geçmişi (timeline)

**`GET /einvoice/v1/outgoing/invoices/{uuid}/histories`**

| Tür | Ad | Tip | Zorunlu | Varsayılan |
|-----|----|-----|---------|------------|
| Path | `uuid` | string | ✔ | — |
| Query | `page` | int | ✔ | 1 |
| Query | `pageSize` | int | ✔ | 50 |
| Query | `sort` | string | ✔ | `createdAt desc` |

Yanıt `data[]`: `{ createdAt, message, entryType }`. `entryType`: `Info | Error | Warning | Success`.

---

## 1.5 Giden / gelen HTML görünümü

**`GET /einvoice/v1/{outgoing|incoming}/invoices/{uuid}/html`**

| Tür | Ad | Tip | Zorunlu |
|-----|----|-----|---------|
| Path | `uuid` | string | ✔ |
| Header | `Accept` | string (`text/html`) | ✔ |

Yanıt: tam fatura HTML metni (frontend'de script'siz sandbox iframe).

---

## 1.6 Belge dosyası indirme

**`GET /einvoice/v1/{direction}/invoices/{uuid}/{kind}`**

| Tür | Ad | Tip | Zorunlu | İzinli değerler |
|-----|----|-----|---------|-----------------|
| Path | `direction` | string | ✔ | `outgoing` · `incoming` |
| Path | `uuid` | string | ✔ | — |
| Path | `kind` | string | ✔ | `pdf` · `xml` · `envelope` |
| Header | `Authorization` | string | ✔ | Bearer |

Yanıt: **ham binary** (`%PDF-1.4...` / `<?xml...`), gerçek `content-type` ile. Base64 değildir.

---

## 1.7 Gelen fatura listesi

**`GET /einvoice/v1/incoming/invoices`**

**Query parametreleri**

| Ad | Tip | Zorunlu | Varsayılan | Açıklama |
|----|-----|---------|------------|----------|
| `page` | int | ✔ | 1 | Sayfa no |
| `pageSize` | int | ✔ | 25 | Sayfa boyutu |
| `sort` | string | ✔ | `createdAt desc` | Sıralama |
| `company` | string | ✖ | — | Arama filtresi |

**Yanıt öğesi**
```jsonc
{
  "id": "uuid", "documentNumber": "...", "createdAt": "...", "issueDate": "...",
  "accountingSupplierParty": { "partyName": "...", "partyIdentification": "...", "alias": "..." },
  "profileId": "TICARIFATURA",   // TICARI → senaryo TICARI, değilse TEMEL
  "documentAnswer": "None",      // BİZİM yanıtımız: None | Accepted | Rejected | Waiting
  "payableAmount": 100.0, "documentCurrencyCode": "TRY",
  "isRead": false, "isTransferred": false
}
```

---

## 1.8 Gelen detay & geçmiş

**`GET /einvoice/v1/incoming/invoices/{uuid}`** ve **`/{uuid}/histories`** — giden ile aynı parametre yapısı (bkz. 1.3 / 1.4). Detay ek alanları: `accountingSupplierParty`, `incomingEnvelope`, `documentAnswer`.

---

## 1.9 Gelen faturaya yanıt (KABUL / RED)

**`POST /einvoice/v1/incoming/invoices/{uuid}/documentAnswer`**

| Tür | Ad | Tip | Zorunlu | Açıklama |
|-----|----|-----|---------|----------|
| Path | `uuid` | string | ✔ | Gelen fatura UUID'i |
| Header | `Content-Type` | string | ✔ | `application/json` |

**İstek gövdesi**

| Alan | Tip | Zorunlu | İzinli / kısıt | Açıklama |
|------|-----|---------|----------------|----------|
| `incomingInvoiceAnswerParameter` | string | ✔ | `KABUL` · `RED` | Yanıt türü |
| `answerNote` | string | ✖ | — | Gerekçe / not (boşsa `""`) |

```jsonc
{ "incomingInvoiceAnswerParameter": "RED", "answerNote": "Tutar hatalı." }
```
Başarılı → **HTTP 201**.

---

## 1.10 Mükellef sorgu

**`GET /einvoice/v1/users/{identifier}/{aliasType}`**

| Tür | Ad | Tip | Zorunlu | İzinli / kısıt |
|-----|----|-----|---------|----------------|
| Path | `identifier` | string | ✔ | VKN (10 hane) veya TCKN (11 hane) |
| Path | `aliasType` | string | ✔ | `All` (kapsamlı) · `Gb` · `Pk` |

> Backend daima `All` kullanır.

**Yanıt** — mükellef değilse **HTTP 404** (`found:false`). Bulunduğunda:
```jsonc
{
  "identifier": "1234567801", "title": "Ünvan", "type": "...",
  "firstCreationTime": "2013-06-14...",
  "aliases": [
    { "alias": "urn:mail:pk@...", "type": "Pk", "creationTime": "..." },
    { "alias": "urn:mail:gb@...", "type": "Gb", "creationTime": "..." }
  ]
}
```
`Pk` (posta kutusu) varsa e-Fatura mükellefi · `Gb` gönderici etiketi.

---

## 1.11 Belge oluştur (yükle)

**`POST /einvoice/v1/uploads/document`** — `multipart/form-data`

| Alan | Tip | Zorunlu | İzinli / kısıt | Açıklama |
|------|-----|---------|----------------|----------|
| `File` | dosya | ✔ | `invoice.xml`, `application/xml` | UBL-TR XML içeriği |
| `SenderAlias` | string | ✔ | kayıtlı geçerli **Gb** etiketi | örn. `urn:mail:defaultgb@nes.com.tr` |
| `IsDirectSend` | string | ✔ | `true` · `false` | `false`→**TASLAK** (GİB'e gitmez), `true`→**GÖNDER** |
| `PreviewType` | string | ✔ | `None` | — |
| `SourceApp` | string | ✔ | `RUN ERP` | Kaynak uygulama etiketi |
| `AutoSaveCompany` | string | ✔ | `true` | — |

**Yanıt**: belge UUID'i (`uuid` / `documentUUID` / `id`).

> **UBL-TR zorunlulukları:** supplier VKN = API anahtarının kurumu · `SenderAlias` kayıtlı geçerli Gb · `cac:Signature/cac:SignatoryParty` PostalAddress içermeli · tüm `PartyIdentification/cbc:ID` schemeID = `VKN`(10)/`TCKN`(11) · UBL imzasız yüklenir (NES mali mühürle imzalar) · KDV `TaxTypeCode=0015` · vade `cac:PaymentMeans/PaymentDueDate` altında.

---

## 1.12 Belge önizleme

**`POST /einvoice/v1/uploads/document/preview`** — `multipart/form-data`

| Alan | Tip | Zorunlu | Açıklama |
|------|-----|---------|----------|
| `File` | dosya | ✔ | UBL-TR XML (`invoice.xml`, `application/xml`) |

Kaydetmez/göndermez — yalnız doğrulama + görsel. Yanıt: base64 HTML (`content`) ve hata varsa `errorMessage` / `errors`.

---

## 1.13 Taslak gönder

**`POST /einvoice/v1/uploads/draft/send`**

| Tür | Ad | Tip | Zorunlu | Açıklama |
|-----|----|-----|---------|----------|
| Header | `Content-Type` | string | ✔ | `application/json` |
| Body | (kök) | string[] | ✔ | Gönderilecek belge UUID dizisi |

```jsonc
["3f...uuid1", "9a...uuid2"]
```

---

# BÖLÜM 2 — Run ERP Dahili REST API'si

Tüm yollar `/api/v1` prefix'i altında. Yanıtlar `APIResponse` zarfında: `{ "data": ..., "message": ... }`.

## 2.0 Kimlik doğrulama başlıkları

**Tenant uçları (`/api/v1/ebelge/*`)**

| Başlık | Tip | Zorunlu | Açıklama |
|--------|-----|---------|----------|
| `Authorization` | string | ✔ | `Bearer <JWT>` (kullanıcı token'ı) |
| `X-Tenant-ID` | string (UUID) | ✔ | Aktif şirket; JWT içindeki `tenant_id` ile eşleşmeli |

**Admin uçları (`/api/v1/admin/*`)**

| Başlık | Tip | Zorunlu | Açıklama |
|--------|-----|---------|----------|
| `X-System-API-Key` | string (32 hane) | ✔ | Sistem anahtarı (dashboard girişi gerektirmez) |

> Tenant uçlarında entegratör atanmamış / anahtar yoksa: **liste uçları** `configured:false` + rehber mesaj döner; **aksiyon uçları** HTTP 409.

---

## 2.1 Giden liste — `GET /api/v1/ebelge/outgoing`

| Tür | Ad | Tip | Zorunlu | Varsayılan | Kısıt | Backend alias |
|-----|----|-----|---------|------------|-------|---------------|
| Query | `page` | int | ✖ | 1 | ≥ 1 | `page` |
| Query | `pageSize` | int | ✖ | 25 | 1–100 | `pageSize` |
| Query | `search` | string | ✖ | — | — | `search` |
| Query | `documentNumber` | string | ✖ | — | — | `documentNumber` |

→ NES 1.2'ye proxy. Yanıt: `{ configured, ok, items[], total, page, pageSize }`.

---

## 2.2 Giden detay / HTML

| Metot | Path | Path param | Yanıt |
|-------|------|------------|-------|
| GET | `/api/v1/ebelge/outgoing/{uuid}` | `uuid` (UUID) | `{ info[], timeline[] }` |
| GET | `/api/v1/ebelge/outgoing/{uuid}/html` | `uuid` | `{ html }` |

---

## 2.3 Gelen liste — `GET /api/v1/ebelge/incoming`

| Tür | Ad | Tip | Zorunlu | Varsayılan | Kısıt |
|-----|----|-----|---------|------------|-------|
| Query | `page` | int | ✖ | 1 | ≥ 1 |
| Query | `pageSize` | int | ✖ | 25 | 1–100 |
| Query | `search` | string | ✖ | — | — |

---

## 2.4 Gelen detay / HTML

| Metot | Path | Path param | Yanıt |
|-------|------|------------|-------|
| GET | `/api/v1/ebelge/incoming/{uuid}` | `uuid` | `{ info[], timeline[] }` |
| GET | `/api/v1/ebelge/incoming/{uuid}/html` | `uuid` | `{ html }` |

---

## 2.5 Gelen yanıt — `POST /api/v1/ebelge/incoming/{uuid}/answer`

**Path:** `uuid` (UUID) — gelen fatura.

**İstek gövdesi** (`DocumentAnswerRequest`)

| Alan | Tip | Zorunlu | İzinli / kısıt |
|------|-----|---------|----------------|
| `decision` | string | ✔ | `KABUL` · `RED` |
| `note` | string \| null | ✖ | maks. 500 karakter |

```jsonc
{ "decision": "RED", "note": "Tutar hatalı." }
```
→ NES 1.9'a proxy.

---

## 2.6 Fatura önizleme — `POST /api/v1/ebelge/preview`

## 2.7 Fatura oluştur — `POST /api/v1/ebelge/outgoing`

İkisi de aynı gövdeyi alır: **`EBelgeCreateRequest`**. `/preview` numara tüketmez (sıfırlı geçici no), `/outgoing` sıralı numara üretir.

**Gövde — kök alanlar**

| Alan | Tip | Zorunlu | Varsayılan | İzinli / kısıt |
|------|-----|---------|------------|----------------|
| `profile` | string | ✖ | `TEMELFATURA` | `TEMELFATURA` · `TICARIFATURA` · `EARSIVFATURA` |
| `invoice_type_code` | string | ✖ | `SATIS` | `SATIS` · `IADE` |
| `customer_vkn` | string | ✔ | — | 10–11 hane |
| `customer_name` | string | ✔ | — | 1–255 |
| `customer_tax_office` | string \| null | ✖ | null | maks. 100 |
| `customer_city` | string \| null | ✖ | null | maks. 100 |
| `customer_district` | string \| null | ✖ | null | maks. 100 |
| `customer_street` | string \| null | ✖ | null | maks. 255 |
| `customer_building_number` | string \| null | ✖ | null | maks. 32 |
| `customer_postal_zone` | string \| null | ✖ | null | maks. 16 |
| `customer_phone` | string \| null | ✖ | null | maks. 32 |
| `customer_email` | string \| null | ✖ | null | maks. 128 |
| `currency` | string | ✖ | `TRY` | maks. 3 (ISO 4217) |
| `exchange_rate` | float \| null | ✖ | null | > 0 (currency ≠ TRY için) |
| `issue_date` | string \| null | ✖ | bugün | `YYYY-MM-DD` (maks. 10) |
| `due_date` | string \| null | ✖ | null | `YYYY-MM-DD` |
| `notes` | string[] | ✖ | `[]` | Fatura notları |
| `return_refs` | object[] | ✖ | `[]` | IADE için orijinal faturalar (alt tablo) |
| `lines` | object[] | ✔ | — | En az 1 kalem (alt tablo) |
| `invoice_id` | string \| null | ✖ | null | maks. 16; boşsa sıralı no üretilir |
| `as_draft` | bool | ✖ | `true` | `true`=TASLAK, `false`=GÖNDER |

**`lines[]` — kalem (`EBelgeLineInput`)**

| Alan | Tip | Zorunlu | Varsayılan | İzinli / kısıt |
|------|-----|---------|------------|----------------|
| `name` | string | ✔ | — | 1–500 |
| `quantity` | float | ✔ | — | > 0 |
| `unit_code` | string | ✖ | `C62` | maks. 10 (UBL birim: C62=adet, KGM, LTR…) |
| `unit_price` | float | ✔ | — | ≥ 0 |
| `vat_rate` | float | ✖ | 20 | 0–100 (yüzde) |
| `discount_rate` | float | ✖ | 0 | 0–100 (yüzde, kalem iskontosu) |
| `note` | string \| null | ✖ | null | maks. 500 |

**`return_refs[]` — iade referansı (`EBelgeReturnRefInput`)**

| Alan | Tip | Zorunlu | Kısıt |
|------|-----|---------|-------|
| `invoice_id` | string | ✔ | 1–16 |
| `issue_date` | string | ✔ | `YYYY-MM-DD` (tam 10) |

**Örnek istek**
```jsonc
{
  "profile": "TEMELFATURA",
  "invoice_type_code": "SATIS",
  "customer_vkn": "1234567801",
  "customer_name": "Müşteri A.Ş.",
  "customer_tax_office": "Kadıköy",
  "customer_city": "İstanbul", "customer_district": "Kadıköy",
  "customer_street": "Bağdat Cad.", "customer_building_number": "12",
  "customer_postal_zone": "34710",
  "currency": "TRY",
  "issue_date": "2026-05-25",
  "notes": ["Sipariş #4521 karşılığıdır."],
  "lines": [
    { "name": "Danışmanlık", "quantity": 2, "unit_code": "C62",
      "unit_price": 1500, "vat_rate": 20, "discount_rate": 10, "note": "Mayıs ayı" }
  ],
  "as_draft": true
}
```

**Yanıt**: `/preview` → `{ ok, invoice_id, html | errors }` · `/outgoing` → `{ uuid, invoice_id, sent }`.

---

## 2.8 Taslağı gönder — `POST /api/v1/ebelge/outgoing/{uuid}/send`

**Path:** `uuid` (UUID, taslak belge). Gövde yok. → NES 1.13'e proxy (tek elemanlı UUID dizisi).

---

## 2.9 Satıştan e-Belge — gönderilebilirler

**`GET /api/v1/ebelge/sales/sendable`** — parametre yok.

Yanıt `items[]`:
```jsonc
{
  "id": "uuid", "document_no": "SF-2026-0001",
  "invoice_date": "2026-05-20", "partner_name": "...", "partner_vkn": "...",
  "amount": "1.800,00 ₺", "currency": "TRY", "line_count": 3,
  "e_invoice_status": null, "e_invoice_uuid": null, "already_sent": false
}
```
Kaynak: `sales_invoice_headers` (status=`POSTED`, henüz e-faturalanmamış).

---

## 2.10 Satış faturası önizleme / gönderme

**`POST /api/v1/ebelge/sales/{invoice_id}/preview`**

| Tür | Ad | Tip | Zorunlu | Açıklama |
|-----|----|-----|---------|----------|
| Path | `invoice_id` | string (UUID) | ✔ | Satış faturası id |

Gövde yok. Profil otomatik: alıcı e-Fatura mükellefi → `TEMELFATURA`, değilse → `EARSIVFATURA`. Yanıt `{ ok, profile, html | errors }`.

**`POST /api/v1/ebelge/sales/{invoice_id}/send`**

| Tür | Ad | Tip | Zorunlu | Varsayılan | Açıklama |
|-----|----|-----|---------|------------|----------|
| Path | `invoice_id` | string (UUID) | ✔ | — | Satış faturası id |
| Query | `as_draft` | bool | ✖ | `true` | `true`=TASLAK, `false`=GÖNDER |

Gövde yok. Sonuç `sales_invoice_headers.e_invoice_uuid/_status/_sent_at/_type` alanlarına yazılır. Zaten e-faturalıysa → **HTTP 409**. Yanıt `{ uuid, invoice_no, profile, sent }`.

---

## 2.11 Belge dosyası indirme

**`GET /api/v1/ebelge/{direction}/{uuid}/file/{kind}`**

| Tür | Ad | Tip | Zorunlu | İzinli değerler |
|-----|----|-----|---------|-----------------|
| Path | `direction` | string | ✔ | `outgoing` · `incoming` (diğer → 400) |
| Path | `uuid` | string | ✔ | — |
| Path | `kind` | string | ✔ | `pdf` · `xml` · `envelope` (diğer → 400) |

Yanıt: ikili dosya, `Content-Disposition: attachment; filename="{uuid}.{ext}"`.

---

## 2.12 Genel bakış / hata kuyruğu / mükellef sorgu

| Metot | Path | Parametre | Yanıt |
|-------|------|-----------|-------|
| GET | `/api/v1/ebelge/overview` | — | `{ outgoingTotal, incomingTotal, eFatura, eArsiv, approved, processing, errors, sampleSize, recent[] }` |
| GET | `/api/v1/ebelge/errors` | — | `{ items[] }` (rejected/Error filtresi) |
| GET | `/api/v1/ebelge/taxpayer/{identifier}` | Path `identifier`: 10/11 hane (aksi → 400) | `{ found, title, isEInvoice, pkCount, gbCount, defaultPk, defaultGb, ... }` |

---

# BÖLÜM 3 — Admin API'si (`/api/v1/admin`)

Kimlik: `X-System-API-Key`. Entegratörler `public.ebelge_integrators` tablosunda; gizli alanlar (api_key, parola) Fernet ile şifreli, yanıtta **maskeli** döner.

## 3.1 Sağlayıcı kataloğu

**`GET /api/v1/admin/ebelge/providers`** — parametre yok. Yanıt: `[{ code, label, ready, base_url_test, base_url_prod }]`. Şu an `nes` ready; `logo/uyumsoft/foriba` planlı.

## 3.2 Entegratör CRUD

| Metot | Path | Path param |
|-------|------|------------|
| GET | `/admin/ebelge/integrators` | — |
| POST | `/admin/ebelge/integrators` | — |
| GET | `/admin/ebelge/integrators/{integrator_id}` | UUID |
| PUT | `/admin/ebelge/integrators/{integrator_id}` | UUID |
| DELETE | `/admin/ebelge/integrators/{integrator_id}` | UUID |
| POST | `/admin/ebelge/integrators/{integrator_id}/test-connection` | UUID |

**Oluştur gövdesi (`EBelgeIntegratorCreate`)** — Update'te tüm alanlar opsiyonel; gizli alanlar gönderilmezse korunur, boş string ile temizlenir.

| Alan | Tip | Zorunlu | Varsayılan | Kısıt | Gizli |
|------|-----|---------|------------|-------|:-----:|
| `name` | string | ✔ | — | 1–255 | |
| `provider_code` | string | ✔ | — | 1–32 (`nes`…) | |
| `environment` | string | ✖ | `test` | `test` · `prod` | |
| `base_url` | string \| null | ✖ | null | maks. 512 (boşsa sağlayıcı varsayılanı) | |
| `default_vkn` | string \| null | ✖ | null | maks. 11 | |
| `default_username` | string \| null | ✖ | null | maks. 255 | |
| `default_password` | string \| null | ✖ | null | maks. 255 | ✔ |
| `default_api_key` | string \| null | ✖ | null | maks. 255 | ✔ |
| `default_sender_alias` | string \| null | ✖ | null | maks. 255 | |
| `default_mailbox_alias` | string \| null | ✖ | null | maks. 255 | |
| `is_active` | bool | ✖ | `true` | — | |

```jsonc
{
  "name": "NES - Ana Hesap", "provider_code": "nes", "environment": "test",
  "default_vkn": "1234567802",
  "default_api_key": "2EA5ADFA…0B085",
  "default_sender_alias": "urn:mail:defaultgb@nes.com.tr",
  "is_active": true
}
```

## 3.3 Şirket ataması (tenant ayarları)

| Metot | Path | Açıklama |
|-------|------|----------|
| GET | `/admin/tenants/{tenant_id}/ebelge-settings` | Ayarları getir |
| PUT | `/admin/tenants/{tenant_id}/ebelge-settings` | Entegratör ata + override |
| POST | `/admin/tenants/{tenant_id}/ebelge-settings/test-connection` | Efektif kimlikle test |

**PUT gövdesi (`EBelgeSettingsUpdate`)** — hepsi opsiyonel (PATCH semantiği)

| Alan | Tip | Kısıt | Açıklama |
|------|-----|-------|----------|
| `integrator_id` | UUID \| null | public'te var olmalı (yoksa 400) | Atanan entegratör |
| `environment` | string \| null | `test` · `prod` | Ortam override |
| `vkn` | string \| null | maks. 11 | VKN override |
| `username` | string \| null | maks. 255 | — |
| `password` | string \| null | maks. 255 | **gizli** (gönderilmezse korunur, "" ile temizlenir) |
| `api_key` | string \| null | maks. 255 | **gizli** |
| `sender_alias` | string \| null | maks. 255 | Gb etiketi override |
| `mailbox_alias` | string \| null | maks. 255 | — |
| `einvoice_prefix` | string \| null | maks. 3 | e-Fatura seri ön eki |
| `earchive_prefix` | string \| null | maks. 3 | e-Arşiv seri ön eki |
| `edespatch_prefix` | string \| null | maks. 3 | e-İrsaliye seri ön eki |
| `serial_year` | int \| null | 2000–2999 | Seri yılı |
| `auto_send` | bool \| null | — | Otomatik gönder |
| `auto_accept_incoming` | bool \| null | — | Geleni otomatik kabul |
| `auto_save_incoming` | bool \| null | — | Geleni otomatik kaydet |

`{tenant_id}` path parametresi UUID'dir; geçersiz/şema doğrulanamazsa 404/400.

---

# BÖLÜM 4 — Yanıt Şemaları (Dahili API)

Tüm tenant/admin yanıtları `APIResponse` zarfında döner:

```jsonc
{ "data": { ... }, "message": "İsteğe bağlı bilgi mesajı" }
```

Aşağıdaki tablolar `data` içeriğindeki alanlardır.

## 4.1 Giden liste yanıtı — `GET /ebelge/outgoing`

`data` zarfı:

| Alan | Tip | Açıklama |
|------|-----|----------|
| `configured` | bool | Entegratör/anahtar tanımlı mı |
| `ok` | bool | İstek başarılı mı (yalnız configured=true'da) |
| `message` | string | Hata / rehber mesajı (varsa) |
| `items` | `OutgoingDoc[]` | Belge listesi (aşağıda) |
| `total` | int | Toplam kayıt |
| `page` | int | Geçerli sayfa |
| `pageSize` | int | Sayfa boyutu |

**`OutgoingDoc` öğesi**

| Alan | Tip | Açıklama |
|------|-----|----------|
| `id` | string | Belge UUID (tam) |
| `no` | string | Belge numarası |
| `date` | string | Düzenleme tarihi `GG.AA.YYYY` |
| `type` | string | `e-Fatura` · `e-Arşiv` |
| `typePill` | string | Rozet varyantı (`primary`/`info`) |
| `customer` | string | Müşteri ünvanı |
| `customerCode` | string | Müşteri etiketi (alias) |
| `vkn` | string | Müşteri VKN/TCKN |
| `amount` | string | Biçimli tutar (`80,00 ₺`) |
| `amountRaw` | number | Ham tutar |
| `steps` | string[4] | Akış hattı: `done`/`now`/`err`/`""` |
| `pipelineLabel` | string | `GÖNDERİLDİ` · `GÖNDERİLİYOR` · `HATA` … |
| `pipelineError` | bool | Hat hata durumunda |
| `rejected` | bool | Reddedildi / hatalı |
| `response` | object \| null | `{ variant, label }` — KABUL/RED/YANIT BEKLİYOR |
| `uuid` | string | Kısaltılmış UUID (`3f4a…0b21`) |
| `uuidFull` | string | Tam UUID |
| `envNo` | string | Zarf numarası |
| `errorDescription` | string \| null | Hata açıklaması |

## 4.2 Gelen liste yanıtı — `GET /ebelge/incoming`

Zarf alanları giden ile aynı (`configured/ok/message/items/total/page/pageSize`). **`IncomingDoc` öğesi:**

| Alan | Tip | Açıklama |
|------|-----|----------|
| `id` / `uuidFull` | string | Belge UUID |
| `no` | string | Belge numarası |
| `date` | string | Geliş tarihi `GG.AA.YYYY ss:dd:ss` |
| `sender` | string | Gönderen ünvanı |
| `senderCode` | string | Gönderen etiketi |
| `vkn` | string | Gönderen VKN |
| `type` | string | `e-Fatura` · `e-Arşiv` |
| `typePill` | string | Rozet varyantı |
| `amount` | string | Biçimli tutar |
| `scenario` | string | `TICARI` · `TEMEL` |
| `remaining` | string | Kalan GİB yanıt süresi (`2 gün 5 sa`) |
| `remainingVariant` | string | `normal`/`warning`/`critical`/`muted` |
| `status` | object | `{ variant, label }` — KABUL/RED/YANIT BEKLİYOR/KAYDEDİLDİ |
| `actionable` | bool | Kabul/Red verilebilir mi (TİCARİ + yanıtsız) |
| `rowVariant` | string \| null | Süre kritikse `warning` |

## 4.3 Detay drawer yanıtı — `GET /ebelge/{outgoing|incoming}/{uuid}`

| Alan | Tip | Açıklama |
|------|-----|----------|
| `info` | object[] | `{ k: string, v: string, mono?: bool }` — anahtar/değer satırları |
| `timeline` | object[] | `{ dot, title, time }` — GİB olay zaman çizelgesi |

`dot`: `success` · `warn` · `err` · `primary`. `info` satırları: Belge no, UUID, Zarf no, Profil, Fatura tipi, Para birimi, Mal/Hizmet, KDV, Ödenecek, Durum (gelen ek: Gönderen, Gönderen VKN, Yanıtımız).

## 4.4 HTML yanıtı — `/{uuid}/html`

```jsonc
{ "html": "<html>… tam fatura görünümü …</html>" }
```

## 4.5 Mükellef sorgu — `GET /ebelge/taxpayer/{identifier}`

| Alan | Tip | Açıklama |
|------|-----|----------|
| `configured` | bool | — |
| `ok` | bool | — |
| `found` | bool | Mükellef bulundu mu (NES 404 → false) |
| `identifier` | string | VKN/TCKN |
| `title` | string | Ünvan |
| `type` | string | Kayıt tipi |
| `firstCreationTime` | string | İlk kayıt tarihi |
| `isEInvoice` | bool | e-Fatura mükellefi mi (Pk etiketi var) |
| `pkCount` | int | Posta kutusu etiket sayısı |
| `gbCount` | int | Gönderici etiket sayısı |
| `defaultPk` | string \| null | Varsayılan Pk etiketi |
| `defaultGb` | string \| null | Varsayılan Gb etiketi |

## 4.6 Genel bakış — `GET /ebelge/overview`

| Alan | Tip | Açıklama |
|------|-----|----------|
| `configured` / `ok` | bool | — |
| `outgoingTotal` | int | Toplam giden |
| `incomingTotal` | int | Toplam gelen |
| `eFatura` / `eArsiv` | int | Tip dağılımı (örneklem üzerinden) |
| `approved` | int | GÖNDERİLDİ sayısı |
| `processing` | int | GÖNDERİLİYOR sayısı |
| `errors` | int | Hatalı sayısı |
| `sampleSize` | int | Metrik örneklem boyutu |
| `recent` | object[] | `{ no, customer, amount, label, type, rejected }` son 6 işlem |

## 4.7 Hata kuyruğu — `GET /ebelge/errors`

`data.items[]` (`ErrorRow`): `id, no, type, typePill, customer, code, description, firstAttempt, attempts, attemptVariant, actionLabel, rejected`.

## 4.8 Satıştan gönderilebilirler — `GET /ebelge/sales/sendable`

`data.items[]` (`SendableInvoice`):

| Alan | Tip | Açıklama |
|------|-----|----------|
| `id` | string | Satış faturası UUID |
| `document_no` | string | Belge no |
| `invoice_date` | string \| null | `YYYY-MM-DD` |
| `partner_name` | string | Cari ünvanı |
| `partner_vkn` | string | Cari VKN |
| `amount` | string | Biçimli tutar (KDV dahil) |
| `currency` | string | Para birimi |
| `line_count` | int | Kalem sayısı |
| `e_invoice_status` | string \| null | `DRAFT` · `SENT` · null |
| `e_invoice_uuid` | string \| null | Gönderildiyse UUID |
| `already_sent` | bool | Daha önce gönderildi mi |

## 4.9 Oluştur / önizle / gönder / yanıt — aksiyon yanıtları

| Uç | `data` alanları |
|----|------------------|
| `POST /ebelge/preview` | `{ ok, invoice_id, html }` veya `{ ok:false, invoice_id, errors }` |
| `POST /ebelge/outgoing` | `{ uuid, invoice_id, sent }` |
| `POST /ebelge/outgoing/{uuid}/send` | NES gövdesi (taslak gönderim sonucu) |
| `POST /ebelge/sales/{id}/preview` | `{ ok, profile, html }` veya `{ ok:false, profile, errors }` |
| `POST /ebelge/sales/{id}/send` | `{ uuid, invoice_no, profile, sent }` |
| `POST /ebelge/incoming/{uuid}/answer` | `{ ok, status, decision }` |

## 4.10 Admin yanıtları

| Uç | `data` |
|----|--------|
| `GET /admin/ebelge/providers` | `[{ code, label, ready, base_url_test, base_url_prod }]` |
| `GET/POST/PUT /admin/ebelge/integrators[/{id}]` | `EBelgeIntegratorResponse` (aşağıda) |
| `GET/PUT /admin/tenants/{id}/ebelge-settings` | `EBelgeSettingsResponse` |
| `POST …/test-connection` | `{ ok, message, auth_status, token_obtained, probe_status, detail }` |

**`EBelgeIntegratorResponse`** (gizli alanlar maskeli — düz metin **dönmez**):

| Alan | Tip | Not |
|------|-----|-----|
| `id` | UUID | — |
| `name` | string | — |
| `provider_code` / `provider_label` / `provider_ready` | string/string/bool | Katalogdan |
| `environment` | string | `test`/`prod` |
| `base_url` | string \| null | — |
| `default_vkn` / `default_username` | string \| null | — |
| `default_sender_alias` / `default_mailbox_alias` | string \| null | — |
| `is_active` | bool | — |
| `has_default_password` / `has_default_api_key` | bool | Gizli alan dolu mu |
| `default_api_key_masked` | string \| null | Maskeli gösterim |
| `updated_at` | datetime \| null | — |

**`EBelgeSettingsResponse`**: `integrator_id, environment, vkn, username, sender_alias, mailbox_alias, einvoice_prefix, earchive_prefix, edespatch_prefix, serial_year, auto_send, auto_accept_incoming, auto_save_incoming, has_api_key, has_password, api_key_masked, updated_at` (gizli alanlar maskeli).

---

## 4.11 Tam örnek: request → response

**Fatura oluştur (taslak)**

İstek:
```http
POST /api/v1/ebelge/outgoing
Authorization: Bearer <JWT>
X-Tenant-ID: 8c1f…-tenant-uuid
Content-Type: application/json

{
  "profile": "TEMELFATURA", "customer_vkn": "1234567801",
  "customer_name": "Müşteri A.Ş.",
  "lines": [{ "name": "Danışmanlık", "quantity": 1, "unit_price": 1000, "vat_rate": 20 }],
  "as_draft": true
}
```

Yanıt (200):
```jsonc
{
  "message": "Taslak oluşturuldu.",
  "data": { "uuid": "9af3…e21", "invoice_id": "AAA2026000000007", "sent": false }
}
```

**Gelen faturaya RED**

İstek:
```http
POST /api/v1/ebelge/incoming/9af3…e21/answer
Authorization: Bearer <JWT>
X-Tenant-ID: 8c1f…-tenant-uuid
Content-Type: application/json

{ "decision": "RED", "note": "Tutar hatalı." }
```

Yanıt (200):
```jsonc
{ "message": "Fatura reddedildi.", "data": { "ok": true, "status": 201, "decision": "RED" } }
```

---

# BÖLÜM 5 — Kimlik Çözümleme & Hata Yönetimi

## 4.1 Efektif bağlantı

`resolve_effective(integrator, settings)` → her alan için **şirket (tenant) override değeri varsa o, yoksa entegratör varsayılanı**:

```
api_key      = tenant.api_key      ?? integrator.default_api_key
vkn          = tenant.vkn          ?? integrator.default_vkn
sender_alias = tenant.sender_alias ?? integrator.default_sender_alias
base_url     = integrator.base_url ?? provider.base_url_(prod|test)
environment  = tenant.environment  ?? integrator.environment
```

- NES kimlik bilgileri **`.env`'de tutulmaz** — DB'de, gizli alanlar Fernet ile şifreli (anahtar `JWT_SECRET_KEY`'den türetilir).
- Sağlayıcı dağıtımı `provider_code`'a göre; şu an yalnızca **nes** `ready=True`.

## 4.2 Hata tablosu

| Durum | Davranış |
|-------|----------|
| Entegratör atanmamış / anahtar yok | Liste uçları `configured:false`; aksiyon uçları **409** |
| NES 401 | `"API anahtarı geçersiz veya yetkisiz (401)."` |
| NES diğer 3xx+ | `"NES isteği başarısız (HTTP {status})."` |
| NES'e ulaşılamadı | **502** `"NES'e ulaşılamadı: ..."` |
| Mükellef bulunamadı | `found:false` (NES 404 normalize) |
| Geçersiz VKN/TCKN, geçersiz direction/kind | **400** |
| Satış faturası zaten e-faturalı | **409** |
