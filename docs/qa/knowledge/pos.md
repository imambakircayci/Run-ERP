# QA Bilgi Tabanı — POS (Perakende Satış)

> Kaynak: yalnızca kod okunarak doğrulandı (2026-06-29). Emin olunmayan yerler **DOĞRULANMALI** ile işaretlidir.
> Çok kiracılı (multi-tenant): `PosTerminal` ve ürettiği `VoucherEntryHeader` kayıtları `TenantBase`'ten türer; şema-başına-tenant modeli, çalışma anında `SET search_path` ile yönlenir. Tablolarda `tenant_id` kolonu yoktur, izolasyon şema seviyesindedir.

---

## 1. Genel Bakış

**KRİTİK KAVRAM DÜZELTMESİ — POS burada bir "perakende satış noktası" (ürün satan kasa) DEĞİLDİR.**

Bu ERP'de "POS" modülü, **finans/banka modülünün bir alt parçasıdır**: bir **kart/banka POS terminali (sanal POS) tahsilat & mutabakat (settlement) defteri**. Yaptığı tek iş, "POS cihazından şu kadar para tahsil edildi" olayını **kasa/banka fişi (voucher)** olarak kaydetmek ve bankanın kestiği **komisyonu gider fişi** olarak ayırmaktır.

- **Ürün/malzeme satmaz.** Fiş satırı, malzeme, miktar, KDV, fatura, irsaliye, sepet **YOKTUR**.
- **Stok hareketi üretmez.** Hiçbir 601/101/562 vb. hareket basmaz; `StockService`'i hiç çağırmaz (§5).
- **Satış belgesi (sales_order / sales_invoice) üretmez.** Satış modülüyle hiçbir kod bağı yoktur (§5).
- Çalışma yeri: ön yüzde **`dashboard/finance-management/pos`** (Tanımlar / Fiş Giriş / Hareketler), arka uçta `app/models/finance/` + `app/services/pos_service.py`.

Modülün ürettiği veri tamamen finans katmanına (voucher_entry) düşer; POS yalnız bu voucher'lara `header_text` içinde `POS:<KOD>` marker'ı ekleyerek "POS hareketi" görünürlüğü sağlar (ayrı tablo yok — bkz. §2). Bu nedenle POS, finance.md'deki tek-fiş muhasebe modelinin bir üreticisidir.

İki ana iş akışı:
1. **POS tahsilatı (receipt):** Brüt tutar terminale girilir → settlement banka hesabına **CASH_RECEIPT** (brüt giriş) + komisyon **EXPENSE** fişi.
2. **Mutabakat (settle):** `auto_settle=False` ile "BEKLEYEN" bırakılan tahsilat, sonradan bankaya aktarılır (komisyon fişi o anda yazılır, marker `[BEKLEYEN]→[AKTARILDI]` olur).

---

## 2. Veri Modeli

### Kendi tablosu: `pos_terminals` (`app/models/finance/pos_terminal.py`)
Yalnızca **terminal tanımını (master data)** tutar — hareket tutmaz.
- `code` (32, `index`, **tenant scope'unda UNIQUE** — migration'da `pos_terminals_code_unique`), serviste `.upper()` ile normalize edilir.
- `name`, `bank_name`, `terminal_no`.
- `branch_id` (FK branches, **RESTRICT**, NOT NULL) — fişin şubesi buradan gelir.
- `settlement_bank_account_id` (FK bank_accounts, **RESTRICT**, **nullable**) — POS tahsilatının net olarak yatacağı mutabakat banka hesabı. **Nullable ama tahsilatta zorunlu** (yoksa 400, §3).
- `commission_type` ∈ `rate` | `fixed` (DB CHECK + Pydantic Literal).
- `commission_rate` Numeric(6,3) (yüzde; 1.50 = %1.5), `commission_fixed` Numeric(18,2) (sabit tutar).
- `settlement_days` Integer (0=aynı gün, T+n valör), `currency_code` (3, vars. TRY).
- `is_active` — pasif terminale fiş girilemez (§3).
- `note`, `created_at`, `updated_at`.

### POS satışı/hareketi hangi tabloya yazılır?
**KENDİ HAREKET TABLOSU YOKTUR.** Tüm POS hareketleri **finans `voucher_entry_headers`** tablosuna yazılır (finance.md §2). POS aidiyeti yalnızca **`header_text` içindeki `POS:<KOD>` metin marker'ı** ile belirlenir. Hareket listesi `header_text LIKE 'POS:%'` ile çekilir (`list_movements`). Yani:
- POS↔voucher bağı **string marker'a** dayanır, FK değil. Marker silinir/bozulursa hareket POS listesinden düşer.
- POS terminali ↔ ürettiği voucher arasında **referans kolonu yoktur**; ilişki `header_text` içinden regex (`POS:([A-Z0-9_\-]+)`) ile **kod eşleştirilerek** kurulur (`settle_receipt`, terminali koddan tekrar bulur).

Üretilen voucher tipleri:
- **CASH_RECEIPT** (`dc_indicator="A"`, `series_code="POS"`) — brüt tahsilat, `bank_account_id`=terminal settlement hesabı.
- **EXPENSE** (`dc_indicator="B"`, `series_code="POS"`, `expense_settlement_type="BANK"`) — banka komisyonu gideri.

Tenant scoping: hem `pos_terminals` hem voucher kayıtları tenant şemasında; belge no sayacı vb. tenant bazlı (finance.md §2).

---

## 3. İş Kuralları & Doğrulamalar

### 3.1 Terminal CRUD (`PosService.create_terminal/patch_terminal`)
- `code` tenant'ta **unique** (servis seviyesinde `select`-kontrol + DB UNIQUE); çakışmada `ValueError`→400.
- `code` `.upper()`, `name` `.strip()` ile normalize. Silme **yok** (DELETE endpoint yok); pasifleştirme `is_active=false` ile (mimari ortak zemin).
- `commission_rate`/`commission_fixed` `ge=0`; `settlement_days` 0–90.

### 3.2 POS tahsilatı oluşturma (`create_receipt`)
Ön koşullar (sırayla, hepsi `ValueError`→400):
1. Terminal var olmalı.
2. Terminal **aktif** olmalı ("Pasif POS terminaline fiş kaydedilemez.").
3. Terminalin **mutabakat banka hesabı tanımlı** olmalı (`settlement_bank_account_id` None ise 400).
4. Banka hesabı kaydı bulunabilmeli.

Tutar/komisyon kuralları:
- `gross_amount` Pydantic `gt=0` (sıfır/negatif brüt reddedilir).
- Komisyon hesabı (`_compute_commission`): `override_commission` verildiyse onu kullanır; yoksa `fixed`→`commission_fixed`, `rate`→`gross * rate/100` (0.01'e quantize).
- Komisyon `< 0` → 0'a çekilir; komisyon `> gross` → 400 ("Komisyon brüt tutardan büyük olamaz.").
- `net_amount = gross − commission` (yalnız yanıt alanı; ayrı net fiş yazılmaz — net, brüt CASH_RECEIPT ile EXPENSE'in farkıdır).

Para birimi / kur:
- `currency_code` terminalden alınır; fiş **her zaman `fx_rate=1`** yazılır. **DİKKAT:** terminal TRY dışı bir para birimindeyse bile kur 1 sabittir → döviz POS'ta TRY bakiyesi sapar (§6).

Valör (settlement) tarihi:
- `value_date` verilmişse o; yoksa `document_date + settlement_days`. Fişte `due_date` olarak saklanır.

İki voucher (atomik, aynı session):
- **CASH_RECEIPT** (brüt, dc=A) her zaman yazılır. `header_text = "POS:<KOD> · <kullanıcı metni>"`; `auto_settle=False` ise sonuna `[BEKLEYEN]` eklenir.
- **EXPENSE** (komisyon, dc=B) **yalnız `auto_settle=True` VE komisyon>0** ise yazılır.
- `auto_settle=False` → yalnız CASH_RECEIPT (BEKLEYEN), komisyon sonraki `settle` adımına ertelenir.
- Dönüş `status`: `auto_settle` False ise `BEKLEYEN`, değilse `AKTARILDI`.

### 3.3 Mutabakat — settle (`settle_receipt`)
- Voucher var olmalı; `header_text`'te `[BEKLEYEN]` marker'ı **yoksa** 400 ("zaten aktarılmış veya BEKLEYEN değil").
- POS kodu `header_text`'ten regex ile çözülür; çözülemezse 400; koddan terminal bulunamazsa 400.
- Komisyon yeniden hesaplanır (override desteklenir), aynı `> gross` kontrolü.
- Komisyon>0 ise **EXPENSE** fişi yazılır (`settle_date` veya bugün; `fiscal_year = settle_date.year`).
- Receipt `header_text`'inde `[BEKLEYEN]`→`[AKTARILDI]` değişimi yapılır. **Idempotency yalnız bu marker'a dayanır.**

### 3.4 Ödeme tipleri, KDV, fiş/fatura, perakende cari
- **Ödeme tipi:** Yalnızca **kart/POS** akışı modellenmiştir; "nakit/kart" ayrımı POS modülünde **yok** (nakit tahsilat finans kasa fişi tarafında ayrı yapılır). POS ⇒ daima banka settlement hesabına CASH_RECEIPT.
- **KDV:** POS fişinde **KDV/matrah/oran alanı YOKTUR**; voucher tek `amount_local` üzerinedir. Perakende KDV ayrıştırması bu modülde **yapılmaz** (DOĞRULANMALI: vergi raporlaması için POS tahsilatından KDV ayrılması iş gereksinimiyse eksik).
- **Fiş/Fatura:** POS bir **fatura veya satış fişi üretmez**; yalnız cari/kasa fişi (voucher) üretir. Satış faturasıyla bağ kurmaz.
- **Terminal-kasa ilişkisi:** Terminal **kasaya değil banka hesabına** bağlıdır (`settlement_bank_account_id`). CASH_RECEIPT olmasına rağmen hareket `bank_account_id`'ye yazılır (kasa değil); ekonomik olarak "POS→banka" tahsilatı.
- **Perakende cari = carisiz mi?** `partner_id` **opsiyonel** (`None` olabilir). Perakende satış genelde **carisiz** geçebilir; cari verilirse fişe bağlanır. **Önemli:** POS, finance.md §3.2'deki CASH_RECEIPT cari-zorunluluk doğrulamasını (`_validate_voucher_rules`, perakende `0008` carisiz geçer kuralı) **hiç çalıştırmaz** — çünkü voucher'ı `VoucherEntryService` üzerinden değil, doğrudan `VoucherEntryHeader(...)` örnekleyerek yazar (§3.5). Yani POS fişinde `cash_trans_type_num` da set edilmez.

### 3.5 KRİTİK: POS, VoucherEntryService doğrulamasını ve belge-no üretimini ATLAR
`create_receipt`/`settle_receipt`, fişi `VoucherEntryService.create_posted` ile değil, **doğrudan `VoucherEntryHeader(status="APPROVED")` örnekleyip session'a ekleyerek** yazar. Sonuçlar:
- `_validate_voucher_rules` / `_validate_currency_against_sources` / `_ensure_partner_roles_for_fis` **çalışmaz** (finance.md §3.1–3.2). Banka GL para-birimi kısıtı, cari rol (is_customer/is_supplier), dc_indicator zorunluluğu vb. POS'ta **denetlenmez**.
- `document_number_10` **hiç atanmaz** → POS voucher'ları **belge numarasız** (NULL) kalır. `list_movements` yanıtında `document_number_10` çoğunlukla null görünür. **DOĞRULANMALI:** numarasız APPROVED fiş diğer finans raporlarında/listelerinde sorun yaratıyor mu.
- Fiş `status="APPROVED"` doğrudan set edildiği için onay adımı/iş kuralı yok.

---

## 4. API Yüzeyi

Prefix `router.py`: `api_v1_router.include_router(pos.router, prefix="/pos", tags=["POS"])`. Tüm uçlar `get_current_user` + `get_tenant_session` korumalı.

| Method Path | Amaç |
|---|---|
| GET `/api/v1/pos/terminals` | Terminal listesi (`active_only` filtre), koda göre sıralı |
| POST `/api/v1/pos/terminals` | Yeni terminal (kod unique) |
| GET `/api/v1/pos/terminals/{id}` | Terminal detay (yoksa 404) |
| PATCH `/api/v1/pos/terminals/{id}` | Terminal alan güncelleme (`exclude_unset`) |
| POST `/api/v1/pos/receipts` | POS tahsilatı → CASH_RECEIPT (+ auto_settle ise EXPENSE komisyon) |
| POST `/api/v1/pos/movements/{voucher_id}/settle` | BEKLEYEN tahsilatı bankaya aktar (komisyon EXPENSE yaz, marker güncelle) |
| GET `/api/v1/pos/movements` | POS hareketleri (`header_text LIKE 'POS:%'`); filtre: `pos_terminal_id`, `date_from/to`, `limit` (1–2000, vars. 500) |

`list_movements` yanıtında `status` türetilir (`_derive_status`): komisyon marker → `KOMISYON`, `[BEKLEYEN]` → `BEKLEYEN`, aksi → `AKTARILDI`. (Marker yoksa default `AKTARILDI` — yani eski/marker'sız POS fişi aktarılmış sayılır.)

Frontend: `ERP-Frontend/src/features/pos/services/posApi.ts` (yukarıdaki uçların birebir istemcisi); ekranlar `dashboard/finance-management/pos/{page,tanimlar,fis-giris,hareketler}`.

---

## 5. Modüller-Arası Kontratlar

### GİDEN
- **POS → STOK:** **BAĞ YOK.** POS hiçbir stok hareketi (601/101/562 …) üretmez, `StockService`'i hiç çağırmaz, malzeme/depo kavramı taşımaz. POS satışı bir mal çıkışı **doğurmaz**. (Doğrulama: `pos_service.py` import'ları yalnız `BankAccount`, `PosTerminal`, `VoucherEntryHeader` — stok/satış servisi import edilmez.)
- **POS → FİNANS (kasa/banka voucher):** **EVET, otomatik.** Tahsilat anında **CASH_RECEIPT** (brüt, dc=A, settlement banka hesabına) + (auto_settle ise) **EXPENSE** (komisyon, dc=B, `expense_settlement_type="BANK"`) atomik yazılır. **ANCAK** bu, finance.md §5'teki "satış/satınalma faturası → otomatik fiş" akışından farklı bir yoldur: POS, `VoucherEntryService.create_posted`'ı **kullanmaz**, `VoucherEntryHeader`'ı doğrudan örnekler (§3.5). Yani finansın merkezi fiş-doğrulama hattını **baypas eder**.
- **POS → SATIŞ belgesi:** **ÜRETMEZ.** Satış siparişi/teslimat/fatura/credit note oluşturmaz; satış cari fişiyle (CUSTOMER_SALES_INVOICE) ilişkisi yoktur.
- **Perakende cari (0008) tahsilatı:** finance.md §3.2'de perakende satış tahsilatı `cash_trans_type_num=0008` carisiz CASH_RECEIPT'tir. POS tahsilatı **aynı ekonomik olayın bir varyantıdır** (carisiz CASH_RECEIPT) ama POS fişinde `cash_trans_type_num=0008` **set EDİLMEZ** — yalnız `series_code="POS"` ve marker konur. Yani "perakende=carisiz" prensibi sağlanır, fakat tahsilat türü kataloğuna bağlanmaz (DOĞRULANMALI: kasa türü bazlı raporlar POS'u kaçırır).

### GELEN
- **Terminal/banka:** `PosTerminal` → `branch_id` (RESTRICT), `settlement_bank_account_id` (RESTRICT). Banka hesabının para birimi/GL'si POS'ta **doğrulanmaz** (§3.5).
- **Müşteri (opsiyonel):** `partner_id` opsiyonel; verilirse fişe yazılır ama **rol/aktiflik/blok guard'ı çalışmaz** (`assert_partner_usable` çağrılmaz). Cari blok bir müşteri POS fişine bağlanabilir.
- **Malzeme/fiyat:** GELEN bağ **YOK** — POS malzeme/fiyat okumaz (ürün satmaz).
- **Komisyon:** Terminal tanımından (`commission_type/rate/fixed`); fiş anında override edilebilir.

---

## 6. Bilinen Zayıf Noktalar / Açık Bulgular

> `docs/qa/sistem-zayif-yonler.md` POS için doğrudan madde içermez (grep ile doğrulandı). Aşağıdakiler **bu turda kod okunarak** tespit edildi.

1. **POS, merkezi voucher doğrulamasını baypas eder.** `VoucherEntryHeader` doğrudan örneklenir; `_validate_voucher_rules`, para-birimi/cari-rol kontrolleri, `document_number_10` üretimi çalışmaz (§3.5). Sonuç: **belge numarasız APPROVED finans fişleri** + doğrulamasız kayıt. Kaynak: `pos_service.py:177-223, 282-305`.
2. **POS↔voucher bağı FK değil, string marker.** `header_text LIKE 'POS:%'` ve regex kod eşleştirme (§2). `header_text` elle düzenlenir/bozulursa hareket POS listesinden düşer veya yanlış terminale eşlenir. `settle_receipt` terminali **koddan yeniden bulur**; kod değişirse/silinirse settle kırılır. Kaynak: `pos_service.py:23, 41-46, 255-265, 334-345`.
3. **Settle idempotency yalnız marker'a dayanır.** İkinci settle, `[BEKLEYEN]` artık olmadığı için 400 verir — ama bu eşzamanlı (race) iki settle'a karşı korumasız (R-1 ortak risk): kilit yok, iki paralel settle iki komisyon EXPENSE'i yazabilir. Kaynak: `settle_receipt`.
4. **Döviz POS'ta kur sabit 1.** `fx_rate=Decimal("1")` her zaman yazılır; terminal `currency_code` TRY dışıysa TRY bakiyesi sapar (finance.md raporlama `amount_local × fx_rate` kullanır). Kaynak: `pos_service.py:185, 290`.
5. **Cari guard yok.** `partner_id` verilse de `assert_partner_usable` çağrılmaz; pasif/bloklu/yanlış-rollü cari POS fişine bağlanabilir (satış/satınalmadaki guard'ın aksine). Kaynak: §5 GELEN.
6. **KDV/perakende fatura ayrımı yok.** POS tahsilatı brüt tek tutar; KDV ayrıştırması ve perakende satış fişi/fatura üretimi yok — mali raporlama bunu POS'tan türetemez (DOĞRULANMALI iş gereksinimine göre). Kaynak: §3.4.
7. **`cash_trans_type_num` set edilmiyor.** POS CASH_RECEIPT'i kasa işlem türü kataloğuna (0008 vb.) bağlanmaz; tür bazlı kasa raporları POS hareketini sınıflandıramaz. Kaynak: §5.
8. **Komisyon fişinde gider GL/karşı hesap yok.** EXPENSE fişi `expense_settlement_type="BANK"` + `bank_account_id` taşır ama gider GL hesabı taşımaz (finance.md §1: kalemde GL yok); komisyon gideri defter-i kebire yansımaz. Kaynak: §2, finance.md §3.4.

---

## 7. Test Girdileri & Edge Case'ler

- **Pasif/eksik terminal:** `is_active=false` terminale receipt → 400. `settlement_bank_account_id=None` terminale receipt → 400.
- **Komisyon sınırları:** `commission > gross` (örn. fixed komisyon > brüt) → 400. `rate` komisyon 0.01 quantize doğru mu (örn. brüt 100,00 × %1,5 = 1,50). Negatif override (Pydantic `ge=0` reddeder).
- **Brüt:** `gross_amount ≤ 0` → 422 (Pydantic `gt=0`).
- **auto_settle akışı:** `auto_settle=True` + komisyon>0 → 2 voucher (CASH_RECEIPT + EXPENSE); komisyon=0 → yalnız 1 voucher. `auto_settle=False` → 1 voucher `[BEKLEYEN]`, sonra `settle` → EXPENSE yazılır + `[AKTARILDI]`.
- **Tekrar settle:** Aynı voucher'a ikinci settle → 400 ("zaten aktarılmış veya BEKLEYEN değil"). **Eşzamanlı iki settle** (race) → çift komisyon riski (negatif test, R-1).
- **Marker bütünlüğü:** `header_text`'i elle bozulmuş bir POS voucher'ında settle → POS kodu çözülemezse 400; movements listesinde görünmez.
- **Valör:** `value_date` boş + `settlement_days=2` → `due_date = document_date+2`. Verilen `value_date` önceliklidir.
- **Döviz:** USD terminalde tahsilat → fişte `fx_rate=1`; TRY bakiyesi yanlış (açık bulgu, beklenen davranışı doğrula).
- **Cari:** Bloklu/pasif partner ile receipt → şu an **geçer** (guard yok); iş kuralı gerektiriyorsa bu bir regresyon adayı.
- **Hareket filtresi:** `pos_terminal_id` ile filtre `POS:<KOD>%` prefix'iyle çalışır; iki terminal kodu birbirinin prefix'iyse (örn. `POS1` / `POS10`) **yanlış eşleşme** olabilir (DOĞRULANMALI — `LIKE 'POS:POS1%'` POS10'u da yakalar).
- **Multi-tenant:** Bir kiracıda oluşan POS terminali/voucher'ı diğer kiracıda görünmemeli; kod unique tenant bazlı.

---

## 8. Kaynak Dosyalar

**Model:** `ERP-Backend/backend/app/models/finance/pos_terminal.py` (`PosTerminal`).
**Servis:** `ERP-Backend/backend/app/services/pos_service.py` (`PosService` — terminal CRUD, `create_receipt`, `settle_receipt`, `list_movements`; marker yardımcıları `pos_header_text`/`extract_pos_code`/`is_pending`/`is_commission_voucher`).
**API:** `ERP-Backend/backend/app/api/v1/pos.py` (router, prefix `/pos`); kayıt: `app/api/v1/router.py`.
**Şema:** `ERP-Backend/backend/app/schemas/pos.py` (`PosTerminalCreate/Patch/Response`, `PosReceiptCreate/Response`, `PosSettleRequest`).
**Voucher modeli (hareketlerin yazıldığı yer):** `ERP-Backend/backend/app/models/finance/voucher_entry.py` (bkz. finance.md §2).
**Migration:** `ERP-Backend/backend/alembic/versions/20260520_01_pos_terminals.py` (tablo + UNIQUE(code) + index; "POS fişleri standart voucher_entries ile kaydedilir" notu).
**Frontend:** `ERP-Frontend/src/features/pos/services/posApi.ts`; ekranlar `ERP-Frontend/src/app/(dashboard)/dashboard/finance-management/pos/` (`page.tsx`, `tanimlar/`, `fis-giris/`, `hareketler/`).
**İlgili:** `docs/qa/knowledge/finance.md` (voucher modeli, CASH_RECEIPT/EXPENSE kuralları, dc_indicator), `docs/qa/knowledge/sales.md` (satış POS'tan bağımsız), `docs/qa/knowledge/_relations.md` (R-1 eşzamanlılık riski).
