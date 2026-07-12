# QA Bilgi Tabanı — Cari / İş Ortağı (Partners)

> Kaynak: koddan doğrulanmış (2026-06-29). "DOĞRULANMALI" etiketi, kodda kesin kanıt bulunamayan / çalışma anında test edilmesi gereken noktalardır.

## 1. Genel Bakış

Partner (cari / iş ortağı) modülü, **çapraz-kesen ana veridir**: tek bir `partners` kartı aynı anda **müşteri (`is_customer`)**, **tedarikçi (`is_supplier`)** ve/veya **personel (`is_personnel`)** rolü taşıyabilir. Bu kart satış (müşteri), satınalma (tedarikçi), satınalma talebi (personel) ve finans (cari borç/alacak fişleri) modüllerine bağlanır.

Tasarım deseni malzeme modülüyle paraleldir: tek geniş `partners` tablosu (temel alanlar + JSONB uzantılar) çevresinde yardımcı varlıklar. **Silme yoktur**; pasifleştirme `PATCH status=PASSIVE` ile yapılır. Kullanım anında **`assert_partner_usable` kapısı** (malzemedeki `assert_material_usable`'ın kardeşi) carinin belgeye eklenmesini denetler.

**Kapsadığı varlıklar (tablolar):**
- `partners` — cari ana kartı (ana tablo; roller, vergi/iletişim, kredi, JSONB: `addresses`/`contacts`/`tags`/`customer_json`/`supplier_json`)
- `partner_addresses` — ilişkisel teslimat/fatura adres tablosu (JSONB `addresses` alanından **ayrı**, ikinci bir adres katmanı — bkz. §6)
- `partner_branches` — cari ↔ şube kapsamı (çoklu şube eşleme)
- `partner_code_settings` — **`public` şemasında** (tenant değil!) cari kodu seed/grup ayarı

**Ana ekranlar (frontend, `dashboard/cari/`):**
- Cari listesi (`cari/page.tsx`), Yeni (`cari/yeni`), Düzenle (`cari/duzenle/[id]`), Görüntüle (`cari/goruntule/[id]`), Detay (`cari/detay`)
- Cari fiş kayıtları (`cari/fis-kayitlari`), Fiş yarat (`cari/fis-yarat`), Yaşlandırma (`cari/yaslandirma`)
- Form bileşeni: `features/partners/PartnerCariForm.tsx`

---

## 2. Veri Modeli

**Multi-tenant scoping — schema-per-tenant.** `partners`, `partner_addresses`, `partner_branches` `TenantBase`'den türer → `tenant_id` kolonu **YOK**; istekteki `X-Tenant-ID` başlığı `SET search_path TO "<schema>", public` ile çözülür. Tüm benzersizlik kısıtları **kiracı şeması içinde** uygulanır (bir tenant'ın cari kodu başkasını etkilemez).
**İSTİSNA:** `partner_code_settings` `Base`'den türer ve `__table_args__ = {"schema": "public"}` ile **public şemada paylaşılır** — yani cari kodu seed ayarı **tüm tenant'lar için ortaktır** (`partner_code_setting.py:13`). Bu, kod üretiminde tenant izolasyonu için bir dikkat noktasıdır (bkz. §6).

### partners (`partner.py`)
- **PK:** `id` (UUID)
- **Benzersizlik:** `code` `unique=True, index=True` (kiracı şeması içinde tekil cari kodu). `tax_id` kolon düzeyinde **unique kısıtsız** ama serviste sorguyla benzersizlik zorlanır (§3.1).
- **Zorunlu (NOT NULL):** `code(32)`, `partner_type(20)` (ORGANIZATION|PERSON), `status(20)` def `ACTIVE`, `country(2)`, `addresses`(JSONB, server_default yok → create'te dolu liste yazılır), `contacts`(JSONB def `[]`), `tags`(JSONB def `[]`), `is_customer/is_supplier`(def false), `is_personnel`(def false), `credit_limit_currency`(def TRY), `credit_blocked`(def false), `all_branches`(def false)
- **Rol bayrakları:** `is_customer`, `is_supplier`, `is_personnel` (üçü bağımsız bool; en az biri true olmalı — şema kuralı §3.2)
- **Rol detay JSONB:** `customer_json` (CustomerRoleCreate dökümü: `sales_term_days`, `default_discount_rate`, `min_order_amount`, **`sales_blocked`**, `sales_block_reason`, `e_invoice_status`, `e_doc_send_method`, `e_doc_email`); `supplier_json` (SupplierRoleCreate dökümü: `purchase_term_days`, `lead_time_days`, `min_order_amount`, **`purchasing_blocked`**, `purchasing_block_reason`, `bank_accounts[]`). Rol kapalıysa ilgili JSONB `None`.
- **Kredi:** `credit_limit`(Numeric 18,2 nullable), `credit_limit_currency`(3, TRY), `credit_blocked`(bool). **Önemli:** `credit_limit` hem top-level kolon hem de `customer_json` içinde olabilir; servis create'te customer'dan top-level'a taşır ve `customer_json`'dan `credit_limit`'i **siler** (`partner_service.py:87, :92`). Yani kredi limiti tek otorite olarak **top-level kolondur**.
- **Kimlik alanları:** `legal_name(512)` (kurum ünvanı), `first_name/last_name(255)` (şahıs), `search_name`, `group_code(64)` (hesap grubu, serbest metin — kod-ayarı grup koduyla karıştırma), `tax_id(32)`, `tax_office(255)`, `mersis_no(32)`, `trade_registry_no(64)`.
- **İletişim:** `phone1/2`, `email1/2`, `website`.
- **JSONB koleksiyonlar:** `addresses` (alt-id'li adres listesi), `contacts` (ilgili kişiler), `tags`.
- **Denetim:** `created_at/updated_at`, `created_by/updated_by` (UUID).

### partner_addresses (`partner_address.py`)
- **PK:** `id`; FK `partner_id` → `partners.id` (ondelete **CASCADE**, index).
- **Zorunlu:** `address_type(20)`, `label(128)`, `address_line1(512)`, `district(128)`, `city(128)`, `country(2)`.
- `is_default_delivery`(def false), `is_active`(def true). **Benzersizlik/varsayılan kısıtı YOK** (birden fazla `is_default_delivery=true` DB'de mümkün; serbest CRUD).
- **NOT:** Bu tablo, `partners.addresses` JSONB'undan **ayrı, ikinci bir adres deposudur**. Şemada `is_default_invoice` yoktur (yalnız delivery). İki katmanın senkron olup olmadığı belirsiz — bkz. §6.

### partner_branches (`partner_branch.py`)
- **Benzersizlik:** `(partner_id, branch_id)` → `uq_partner_branch`. İki FK de CASCADE. Salt eşleme (timestamp yok).
- `all_branches=true` ise satır yazılmaz (kapsam = tüm şubeler). `all_branches=false` + boş `branch_ids` ise **varsayılan şube** otomatik atanır (`AccountingSetupService.get_default_branch`; yoksa hata).

### partner_code_settings (`partner_code_setting.py`) — **public şema**
- **PK:** `id`; **Benzersizlik:** `group_code(10)` unique. `partner_code_seed(10)`.
- 8 sabit grup (`PARTNER_CODE_GROUP_OPTIONS`): `YIGI, YIGD, YDGI, YDGD, ISTR, ARZI, DIGR, PERS`. Her grubun varsayılan seed'i ilk hanesi grup numarası olan 10 haneli rakam (YIGI=`1000000001` … PERS=`8000000001`).

---

## 3. İş Kuralları & Doğrulamalar

### 3.1 Zorunlu alanlar & benzersizlik (servis: `partner_service.py`)
- **Cari kodu:** create'te `_validate_partner_code(allow_legacy=False)` → **tam 10 karakter, yalnız A-Z/0-9, son karakter rakam** (`_AUTO_CODE_RE = ^[A-Z0-9]{10}$` + son karakter harf olamaz). **DİKKAT — tutarsızlık:** Pydantic `PartnerCreate.code` "3-32 karakter, A-Z0-9._-" (`CODE_RE`) der; servis bunu 10-haneye daraltır. Yani şema geçer ama servis 400 verir (G-2 bulgusu, §6).
- **PUT/replace'te:** `allow_legacy = (code == p.code)` → mevcut kodu aynen koruyan kayıt eski (legacy 3-32) formatını kabul eder; kod değişiyorsa yine 10-hane kuralı.
- **Cari kodu benzersizliği:** create + (kod değişen) replace → `get_by_code` ile çakışma → `DuplicateRecordError`.
- **VKN/TCKN benzersizliği:** `_normalize_tax_id` ile yalnız rakamlar tutulur; doluysa `get_by_tax_id` ile çakışma → `DuplicateRecordError` ("Bu VKN/TCKN zaten kullanılıyor"). Replace'te yalnız değişmişse kontrol edilir.

### 3.2 İş kuralları (Pydantic `PartnerCreate.validate_business_rules`)
- **En az bir rol** (`is_customer | is_supplier | is_personnel`) zorunlu.
- **partner_type=ORGANIZATION:** `legal_name` zorunlu; `first_name/last_name` **gönderilemez**; `tax_id` varsa uzunluğu **10 (VKN) veya 11 (TCKN)**; TCKN(11) ile `tax_office` birlikte gönderilemez.
- **partner_type=PERSON:** `first_name` + `last_name` zorunlu; `legal_name` gönderilemez; `tax_id` varsa **tam 11 hane (TCKN)**.
- **Rol ↔ detay tutarlılığı:** `is_customer` ⇒ `customer` bloğu zorunlu (ve tersi yasak); `is_supplier` ⇒ `supplier` bloğu zorunlu (ve tersi yasak).
- **Adres/iletişim varsayılanları:** en fazla **1** `is_default_invoice`, **1** `is_default_delivery`, **1** varsayılan contact, **1** varsayılan banka hesabı.
- **Şube:** `all_branches=true` iken `branch_ids` gönderilemez.
- **Müşteri rolü iç kuralları (`CustomerRoleCreate`):** `sales_blocked=true` ⇒ `sales_block_reason` zorunlu; `e_doc_send_method=EMAIL` ⇒ `e_doc_email` zorunlu; `sales_term_days` 0-365, `default_discount_rate` 0-100.
- **Tedarikçi rolü iç kuralları (`SupplierRoleCreate`):** `purchasing_blocked=true` ⇒ `purchasing_block_reason` zorunlu; gün alanları 0-365; IBAN `^TR\d{24}$`, SWIFT 8/11 karakter, MERSIS 16 hane.

### 3.3 Durum / blok bayrakları (kullanım anında zorlanır — §5)

Carinin tek bir "status" + bağımsız blok bayrakları vardır. Hiçbiri kaydı engellemez; **kullanım anında** `assert_partner_usable` (satış/satınalma satır-kabulü) ve `_check_credit_limit` (satış onayı) zorlar.

| Bayrak | Yer | Zorlandığı nokta | Etki |
|---|---|---|---|
| `status` (ACTIVE/PASSIVE) | top-level | `assert_partner_usable` (sales+purchase) | PASSIVE → satış/satınalma belgesine eklenemez (400) |
| `is_customer` | top-level rol | `assert_partner_usable("sales")` + finans `_ensure_partner_roles_for_fis` | rol yoksa satış belgesine / satış fişine eklenemez |
| `is_supplier` | top-level rol | `assert_partner_usable("purchase")` + finans fiş + requisition satır supplier? (bkz §6) | rol yoksa satınalma belgesine / SAT faturasına eklenemez |
| `is_personnel` | top-level rol | requisition `_resolve_branch_partner` | talep `partner_id` yalnız personel rollü cari olabilir |
| `customer_json.sales_blocked` | JSONB | `assert_partner_usable("sales")` | satış belgesine eklenemez (400) |
| `supplier_json.purchasing_blocked` | JSONB | `assert_partner_usable("purchase")` | satınalma belgesine eklenemez (400) |
| `credit_blocked` | top-level | **yalnız** `sales_order_service._check_credit_limit` (confirm) | sipariş **onaylanamaz** (400). Create'te değil, confirm'de. |
| `credit_limit` | top-level | aynı, confirm'de | açık sipariş toplamı + bu sipariş > limit ise 400 (yalnız para birimi limit pb ile aynıysa) |

**Geçiş:** Pasifleştirme `PATCH status=PASSIVE`. **Cari için DELETE ucu YOKTUR.** PATCH yalnızca dar alan kümesini günceller (`status, note, search_name, phone1, email1, credit_limit, credit_limit_currency, credit_blocked`); **rol bayrakları/blok bayrakları/JSONB PATCH ile değiştirilemez** — bunlar yalnızca PUT (replace) ile tüm kartı yeniden göndererek değişir.

### 3.4 Kod üretimi (`partner_code_setting_service.preview_next_code`)
- Grup koduna göre (default `YIGI`) seed alınır (DB ayarı varsa o, yoksa `_DEFAULT_SEEDS`); seed `prefix+number`'a bölünür (`_TRAILING_NUMBER_RE`).
- `partner_repo.list_codes_starting_with(prefix)` ile aynı önekli mevcut kodlar taranır; uygun (10 hane, doğru önek, rakam suffix) olanların en büyüğü + 1 önerilir (`SELECT max+1` deseni — **unique kod kolon kısıtı var** ama eşzamanlılık yine de çakışma riski taşır, R-1).
- Sonuç 10 karakteri aşarsa 400. **Bu yalnız öneridir;** create kullanıcının gönderdiği kodu doğrular (kodu otomatik atamaz — malzemeden farklı: malzeme boş no'yu sunucu doldurur, cari dolu kod bekler).
- **`partner_code_settings` public şemada** → preview tüm tenant'larda aynı seed'i kullanır, ama mevcut kod taraması tenant şemasındaki `partners`'tan yapılır → öneri tenant-bazlı sıradır.

### 3.5 Cari bakiyesi / yaşlandırma — **finanstan türetilir, kartta tutulmaz**
Cari bakiyesi `partners` tablosunda saklanmaz; **her sorguda onaylı (`APPROVED`) fişler taranarak** hesaplanır (`voucher_entry_service.partner_voucher_balance_rows`):
- Saf cari fişleri: `PARTNER_DEBIT`→borç, `PARTNER_CREDIT`→alacak; satış faturası (SF), satınalma faturası (PI) ve iadeleri ilgili borç/alacak tarafına.
- Kasa/banka/gider fişinde cari seçiliyse `dc_indicator` B→borç, A→alacak.
- `PARTNER_VIRMAN` (cari virman): borç cari'ye borç, `counterparty_partner_id`'ye alacak; **başlık TRY tutarı** kullanılır (iki BSEG satırı çifte sayılmaz).
- Tutarlar şirket para biriminde (TRY); döviz `amount_local × fx_rate`. `bakiye = borç − alacak`.
- Yaşlandırma: `all_partner_voucher_balance_lines` tüm hareketleri döndürür; **bucket'lara ayırma frontend'de** `anchor_date`/`due_date` ile yapılır (`cari/yaslandirma`).

---

## 4. API Yüzeyi

Tüm uçlar `get_tenant_session` + `get_current_user` bağımlı. Yanıt zarfı `APIResponse`.

### Partner (`/api/v1/partners`, `partners.py`)
| METHOD path | Amaç |
|---|---|
| GET `` | Liste (`skip/limit/status`); `created_at desc`; status verilirse WHERE'de filtrelenir |
| GET `/next-code?group_code=` | Sıradaki cari kodu önerisi (preview) |
| GET `/voucher-balance-summary?partner_id=` | Onaylı fişlerden cari borç/alacak/net özeti (tüm cari veya tek) |
| GET `/{partner_id}/voucher-balance-lines` | Seçili carinin bakiyesine giren fiş satırları |
| GET `/voucher-aging-lines` | Tüm carilerin tüm hareketleri (yaşlandırma; bucket frontend'de) |
| GET `/{partner_id}` | Tek cari + `branch_ids` + roller |
| POST `` | Oluştur (`PartnerCreate`) |
| PUT `/{partner_id}` | **Tam değiştir** (`PartnerCreate` — tüm kartı yeniden gönder; roller/JSONB burada güncellenir) |
| PATCH `/{partner_id}` | Dar kısmi güncelle (`PartnerPatch` — yalnız status/not/iletişim/kredi) |
| GET/POST `/{partner_id}/addresses` | İlişkisel adres listesi/ekle |
| PATCH/DELETE `/{partner_id}/addresses/{addr_id}` | İlişkisel adres güncelle/sil (204) |

**NOT:** Partner kartının kendisi için **DELETE ucu yoktur** (yalnız adres satırı silinebilir).

### Cari kodu ayarı (admin altında — `admin.py`, **tenant uçlarından ayrı**)
| METHOD path | Amaç |
|---|---|
| GET `/admin/partner-code-settings` | Grup-bazlı seed ayarları (public şema) |
| PUT `/admin/partner-code-settings` | Seed ayarlarını kaydet (çakışan grup kodu → 400; eksik gruplar silinir) |

---

## 5. Modüller-Arası Kontratlar

### GİDEN (bu modül diğerlerini kısıtlar)

**`assert_partner_usable(partner, context, *, line_label="")`** (`partner_usage_guard.py:19`) — `assert_material_usable`'ın cari karşılığı. `partner is None` → sessiz geçer (yokluk kontrolü çağıranın işi). Aksi halde:
- **Her bağlam:** `status != "ACTIVE"` → 400 "pasif … belgeye eklenemez".
- **context="sales":** `is_customer` değilse 400 "müşteri rolü tanımlı değil"; `customer_json.sales_blocked` ise 400 "satışa kapalı".
- **context="purchase":** `is_supplier` değilse 400 "tedarikçi rolü tanımlı değil"; `supplier_json.purchasing_blocked` ise 400 "satınalmaya kapalı".

**Çağrı noktaları (koddan doğrulanmış grep):**
- **Satış:** `sales_order_service.py:345` (create), `:772` (update) → `assert_partner_usable(partner, "sales")`. **Kredi:** ayrıca `confirm` aşamasında `_check_credit_limit` (`:1137`) → `credit_blocked` + limit aşımı kontrolü.
- **Satınalma:** `purchase_order_service.py:70` (SAS create), `purchase_receipt_service.py:198` (mal kabul) → `assert_partner_usable(partner, "purchase")`.
- **Satınalma talebi (personel):** `purchase_requisition_service._resolve_branch_partner` (`:51-60`) → `partner_id` verildiyse `is_personnel` zorunlu (assert_partner_usable **değil**, ayrı kontrol; status/blok bakmaz).
- **Finans fişleri:** `voucher_entry_service._ensure_partner_roles_for_fis` (`:218`) → fiş türüne göre **rol** zorlar: SF/SF-iade ⇒ `is_customer`; PI/PI-iade ⇒ `is_supplier`; kasa/banka işlem türü `0003/0006` ⇒ `is_supplier`, `0004/0005` ⇒ `is_customer`. **status/blok bayraklarını bakmaz** (yalnız rol).

> **Asimetri uyarısı (test için):** `assert_partner_usable` **yalnız satış siparişi** (create/update) ve **satınalma sipariş + mal kabul**'de çağrılır. Satış faturası serbest/teslimat, satınalma talebi satır-tedarikçisi (`supplier_partner_id`) ve finans fişleri **yalnız rol** doğrular, **blok/status'a bakmaz** → bloklu/pasif cari bu yollardan sızabilir (bkz. §6).

### GELEN (bu modül neye bağımlı)
- **Şube:** `branch_ids`/`all_branches` → `branches` (aktif şube; varsayılan `AccountingSetupService.get_default_branch`).
- **Kod ayarı:** `partner_code_settings` (public) → kod önerisi.
- **Adres:** iki katman — `partners.addresses` JSONB (kart create/replace'te) + `partner_addresses` ilişkisel tablo (ayrı CRUD).
- **Finans:** cari bakiyesi/yaşlandırma **tamamen `voucher_entries`'ten türetilir** (kartta saklanmaz). Cari, finans modülünün okuduğu pasif veri kaynağıdır; fiş POSTED olunca borç/alacak otomatik bu carinin özetine yansır.
- **Malzeme:** malzeme-tedarikçi/müşteri eşlemeleri (`material_suppliers.partner_id`, `material_customers.partner_id`) bu carilere FK ile bağlanır; `material_supplier_service` `is_supplier` zorlar.

---

## 6. Bilinen Zayıf Noktalar / Açık Bulgular

1. **X-1 / X-2 / X-3 (cari rol+blok satış/satınalmada zorlanmıyordu) — DÜZELTİLDİ.** Eskiden satış `is_customer`/`sales_blocked`, satınalma `purchasing_blocked` zorlanmıyordu. Artık `assert_partner_usable` ile satış sipariş create/update ve satınalma sipariş+mal kabulde zorlanıyor. *Kaynak: `surec-entegrasyon-test-raporu.md` X-1/X-2/X-3, GM-1/GM-2; `partner_usage_guard.py`.*
2. **Blok/status zorlaması güzergaha göre asimetrik (orta-yüksek).** `assert_partner_usable` yalnız satış siparişi + satınalma sipariş/mal kabulde. Finans fişleri (`_ensure_partner_roles_for_fis`) ve satınalma talebinin satır-tedarikçisi (`supplier_partner_id`) **yalnız rol** bakar; `status=PASSIVE` veya `sales_blocked/purchasing_blocked` cari **finans fişine / talep satır-tedarikçisine** doğrudan API ile geçebilir. Satış faturasının serbest (sipariş-bağsız) yolunda `assert_partner_usable` çağrısı **DOĞRULANMALI** (sales_invoice_service'te grep'te görünmedi). *Kaynak: grep `assert_partner_usable`; `voucher_entry_service.py:218`.*
3. **`credit_blocked` / kredi limiti yalnız `confirm`'de (orta).** Create/update'te kredi bloğu bakılmaz; bloklu cariye **taslak sipariş açılabilir**, yalnız onay engellenir. Ayrıca limit kontrolü **yalnız sipariş para birimi = limit para birimi** ise çalışır; döviz uyuşmazlığında limit sessizce atlanır (`_check_credit_limit:1046`). Limit yalnız satış siparişi açık-toplamını sayar; teslim edilen/faturalanan gerçek cari borç (finans bakiyesi) limite katılmaz. *Kaynak: `sales_order_service.py:1036-1064`.*
4. **Partner kodu kuralı katı ve şemayla çelişkili (G-2, orta UX).** Pydantic "3-32 karakter" der, servis "tam 10 karakter, son hane rakam" zorlar → şemayı geçen istek serviste 400 alır; kullanıcı ilk adımda takılır. Belgelenmemiş. *Kaynak: `partner.py:323` vs `partner_service.py:38`; `sistem-zayif-yonler.md` G-2.*
5. **`partner_code_settings` public şemada — tenant-paylaşımlı (orta).** Seed/grup ayarı tüm tenant'larca paylaşılır; bir tenant'ın admin'i seed'i değiştirirse diğer tenant'ların kod önerisini etkiler. Mevcut kod taraması tenant-bazlı olduğundan üretilen kod yine tenant içinde tekil, ama **başlangıç değeri ortak** → çapraz-tenant ayar sızıntısı. *Kaynak: `partner_code_setting.py:13`.*
6. **İki ayrı adres katmanı senkron değil (orta, veri tutarlılığı).** `partners.addresses` JSONB (kart) ile `partner_addresses` ilişkisel tablo birbirinden bağımsız CRUD'lara sahip; ilişkisel tabloda `is_default_invoice` yok (yalnız delivery) ve "tek varsayılan" kısıtı sadece JSONB/şema seviyesinde. Hangi katmanın satış/sevk adresi olarak tüketildiği **DOĞRULANMALI**. *Kaynak: `partner_address.py`, `partner_service._dump_addresses`.*
7. **PATCH dar; rol/blok değiştirme yalnız PUT (replace) ile (düşük, davranış notu).** Blok bayrağı veya rol değiştirmek için tüm kartı PUT etmek gerekir; kısmi (PATCH) güncelleme bunları desteklemez. Test: PATCH ile `sales_blocked` set etmeye çalışmak sessizce yok sayılır (alan PATCH şemasında yok). *Kaynak: `partner.py:504` PartnerPatch; `partner_service.patch_partner`.*
8. **`tax_id` DB'de unique kısıtsız (düşük, eşzamanlılık).** Benzersizlik yalnız serviste `SELECT`+kontrol ile → paralel iki create aynı VKN'yi yazabilir (R-1 ailesi). *Kaynak: `partner.py:43`, `partner_service.py:216`.*
9. **Frontend grup etiketleri backend semantiğiyle çelişiyor (düşük, kozmetik/yanıltıcı).** `partnerCodeGroups.ts` YIGI="Yurtiçi gider", YIGD="Yurtiçi gelir" der; backend `partner_code_setting_service.py` yorumu YIGI="Yurtiçi grup içi", YIGD="Yurtiçi grup dışı" der. Aynı kodlara iki farklı anlam → kullanıcı yanılır. *Kaynak: `partnerCodeGroups.ts:7-14` vs `partner_code_setting_service.py:24-31`.*
10. **Cari pasifleştirmede açık belge kontrolü yok (DOĞRULANMALI).** `PATCH status=PASSIVE` herhangi bir açık sipariş/açık bakiye kontrolü yapmadan carini pasifleştirir; mevcut açık belgelerin akıbeti malzemedeki M1 deseniyle (mevcut taahhüt korunur, yeni belge engellenir) aynı **varsayılır** ama koddan doğrulanmadı.

---

## 7. Test Girdileri & Edge Case'ler

**Geçerli oluşturma (kurum, müşteri rolü):**
```json
{ "code": "1000000001", "partner_type": "ORGANIZATION", "country": "TR",
  "legal_name": "Test Müşteri A.Ş.", "tax_id": "1234567890", "tax_office": "Kadıköy",
  "roles": { "is_customer": true, "is_supplier": false, "is_personnel": false },
  "customer": { "sales_blocked": false, "sales_term_days": 30 },
  "addresses": [], "contacts": [] }
```

**Geçersiz / red beklenen:**
- Hiç rol seçilmemiş → 422 "En az bir rol seçilmelidir".
- `is_customer:true` ama `customer` yok → 422; `customer` dolu ama `is_customer:false` → 422 (her iki yön).
- ORGANIZATION + `first_name` dolu → 422; ORGANIZATION + `legal_name` boş → 422.
- PERSON + `legal_name` dolu → 422; PERSON + eksik ad/soyad → 422; PERSON `tax_id` 10 hane → 422 (PERSON 11 hane bekler).
- TCKN (11 hane) + dolu `tax_office` → 422.
- `code: "ABC"` (3 hane) → şema geçer ama **servis 400** (10 hane kuralı, G-2 regresyon noktası).
- `code` son karakteri harf (`100000000A`) → 400.
- Var olan `code` → `DuplicateRecordError`; var olan `tax_id` → `DuplicateRecordError`.
- `sales_blocked:true` + boş `sales_block_reason` → 422; `purchasing_blocked:true` + boş `purchasing_block_reason` → 422.
- IBAN `TR123` → 422; MERSIS 15 hane → 422; SWIFT 7 karakter → 422.
- `all_branches:true` + dolu `branch_ids` → 422; pasif/geçersiz şube id → 400.
- Birden fazla `is_default_delivery`/`is_default_invoice`/varsayılan contact/varsayılan banka → 422.

**Kullanım-anı (entegrasyon negatifleri — doğrudan API ile, ön yüz bypass):**
- `status=PASSIVE` cari ile satış siparişi → 400 (guard); satınalma siparişi → 400.
- `customer.sales_blocked=true` müşteriye satış siparişi → 400; satınalma'ya etkisi yok (doğru).
- `supplier.purchasing_blocked=true` tedarikçiden mal kabul/SAS → 400.
- Yalnız tedarikçi rollü cariye satış siparişi → 400 ("müşteri rolü tanımlı değil"); tersi (yalnız müşteri) satınalma → 400.
- Personel rolü olmayan cari ile satınalma talebi `partner_id` → 400 ("yalnızca personel rollü kayıtlar").
- `credit_blocked=true` müşteriye **taslak sipariş açılır** ama `confirm` → 400. (Açılışın engellenmemesi açık nokta — §6/3.)
- Limit < (açık sipariş + yeni) **ve** aynı para birimi → 400; **farklı** para birimi → sessizce geçer (kontrol et).
- **Asimetri testi:** Bloklu/pasif cari ile **finans fişi** (`_ensure_partner_roles_for_fis` yalnız rol bakar) veya satış faturası serbest yolu → blok/status geçebilir mi? (§6/2, DOĞRULANMALI).

**Sınır / edge:**
- Eşzamanlı iki create aynı `tax_id` / kod önerisi → çift kayıt riski (R-1, DB unique yalnız `code`'da).
- `partner_code_settings` public → bir tenant seed değişikliği başka tenant `next-code` önerisini etkiler mi (çapraz-tenant testi).
- Yaşlandırma: `PARTNER_VIRMAN` fişinin iki bacağı çifte sayılmamalı (başlık TRY kullanılır); döviz fiş `amount_local × fx_rate` ile TRY'ye çevrilir.
- TR locale para gösterimi `cariMoney.formatTrAmount` (NaN → ham değer döner).

---

## 8. Kaynak Dosyalar

**Modeller:**
- `ERP-Backend/backend/app/models/partner.py`
- `.../partner_address.py`, `partner_branch.py`, `partner_code_setting.py`
- `ERP-Backend/backend/app/db/base.py` (TenantBase / Base ayrımı)

**Servisler:**
- `ERP-Backend/backend/app/services/partner_service.py`
- `.../partner_address_service.py`, `partner_code_setting_service.py`, `partner_usage_guard.py`
- Tüketiciler: `sales_order_service.py` (`assert_partner_usable`, `_check_credit_limit`), `purchase_order_service.py`, `purchase_receipt_service.py`, `purchase_requisition_service.py` (`_resolve_branch_partner`), `voucher_entry_service.py` (`_ensure_partner_roles_for_fis`, `partner_voucher_balance_*`)

**Repository:**
- `ERP-Backend/backend/app/repositories/partner_repository.py`, `partner_address_repository.py`

**API:**
- `ERP-Backend/backend/app/api/v1/partners.py`
- `.../admin.py` (partner-code-settings)

**Şemalar:**
- `ERP-Backend/backend/app/schemas/partner.py`, `partner_address.py`, `partner_code_setting.py`

**Frontend:**
- `ERP-Frontend/src/features/partners/` (PartnerCariForm.tsx, cariMoney.ts, partnerCodeGroups.ts, partnerLabels.ts, services/partnerApi.ts, hooks/useTurkeyProvinces.ts, services/turkeyGeo.ts)
- `ERP-Frontend/src/app/(dashboard)/dashboard/cari/` (page, yeni, duzenle/[id], goruntule/[id], detay, fis-kayitlari, fis-yarat, yaslandirma)

**QA raporları:**
- `docs/qa/surec-entegrasyon-test-raporu.md` (X-1/X-2/X-3, GM-1/GM-2)
- `docs/qa/sistem-zayif-yonler.md` (G-2 partner kodu UX)
