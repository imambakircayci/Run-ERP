# QA Bilgi Tabanı — Modüller-Arası İlişki Haritası

> Bu dosya iş zincirinin (malzeme/stok → satınalma → üretim → satış → finans) ve onu
> kesen platform katmanının (cari/partners, kimlik-yetki/auth, tenant, pos, admin)
> modüller-arası kontratlarını tek yerde toplar. Modül-içi detay için ilgili
> `knowledge/<modül>.md` dosyasına bak. Her madde modül dosyalarındaki koddan-doğrulanmış
> bulgulara dayanır; emin olunmayanlar **DOĞRULANMALI** etiketlidir.

Bu QA bilgi tabanının amacı iki yönlüdür:
1. **As-is doğrulama** — mevcut akan sürecin tasarım kurallarına uygun çalıştığını test etmek.
2. **Regresyon avı** — yeni geliştirmelerin mevcut süreçleri ve diğer süreçleri bozup
   bozmadığını deploy öncesi yakalamak.

---

## 0. Mimari ortak zemin (tüm modüller)

Bunlar her modülde geçerli olduğu için tek yerde toplandı; her testin arka plan varsayımıdır.

| Konu | Davranış | Test etkisi |
|---|---|---|
| **Multi-tenant** | Schema-per-tenant. Tablolarda `tenant_id` kolonu **yok**; `X-Tenant-ID` header → `SET search_path`. | Tenant izolasyonu test edilirken header/oturum şeması doğru kurulmalı. Çapraz-tenant veri sızıntısı testi = yanlış şemadan veri görünmemeli. |
| **Silme yok** | İş ana verisi (malzeme, grup, birim) DELETE edilmez; `is_active=false`. Belgeler cascade ile silinebilir. | "Silme" testleri pasifleştirme bekler; pasif kaydın kullanımda engellenmesi ayrı test. |
| **Belge no üretimi** | `SELECT max(...)+1` deseni; `document_no` çoğunlukla **unique kısıtsız**; seri/yıl bazlı sayaç. | **Eşzamanlılık riski**: paralel belge oluşturma numara çakışması → tüm modüllerde ortak negatif test. |
| **Bakiye/durum türetilmiş** | Stok `available = on_hand − reserved`; sipariş/belge durumu satırlardan **hesaplanır**, elle set edilmez; cari/kasa bakiyesi her sorguda fiş taranarak bulunur. | Durum/bakiye doğrulaması her zaman alt-satır verisinden yeniden hesaplanarak çapraz kontrol edilmeli. |
| **Guard'lar satır-kabul katmanında** | `assert_material_usable`, `assert_partner_usable`, `assert_uom_for_material` API/servis satır kabulünde; ön yüz atlansa da arka uç tutar (çoğu yerde, ama **asimetrik** — bkz. R-3, R-9b). | Negatif testler **doğrudan API'den** yapılmalı (ön yüz validasyonunu bypass et). |
| **Yetkilendirme YOK (yalnız kimlik+tenant)** | Backend iş uçlarında rol/izin guard'ı yok; geçerli token + doğru `X-Tenant-ID` olan **her** kullanıcı tüm iş işlemlerini yapabilir. `permissions`/`row_acl` ve navigasyon `required` alanları **ölü**. İstisna: `require_tenant_user_manager` (kullanıcı yönetimi) ve `verify_system_api_key` (platform/admin). | Güvenlik testi = düşük-yetki kullanıcısının hassas işlem (finans fişi, stok düzeltme, kullanıcı listesi) yapabildiğini göster. Yetki testi "menü gizli mi" değil, "uç reddediyor mu" olmalı (reddetmiyor). |
| **Public (tenant-paylaşımlı) tablolar** | `partner_code_settings`, `general_bank_codes`, `exchange_rates`, `tenants`, `registration_*` `public` şemada — tüm tenant'larca paylaşılır. Geri kalan her şey tenant şemasında. | Bir tenant'ta public-tablo değişikliği diğer tenant'ları etkiler mi (çapraz-tenant ayar sızıntısı, R-11). |

---

## 1. Uçtan-uca akış haritası

```
                 ┌─────────────┐
                 │   MALZEME   │ (ana veri: kod, birim, bayraklar, fiyat)
                 └──────┬──────┘
        kullanım guard'ı │ assert_material_usable / assert_uom_for_material
     ┌───────────────────┼───────────────────────┬──────────────────┐
     ▼                   ▼                        ▼                  ▼
┌─────────┐        ┌──────────┐            ┌──────────┐       ┌──────────┐
│  BOM    │        │ SATINALMA│            │  SATIŞ   │       │  STOK    │
│ (reçete)│        │ talep→   │            │ teklif→  │       │ bakiye + │
│         │        │ sipariş→ │            │ sipariş→ │       │ hareket  │
│         │        │ mal kabul│            │ teslimat→│       │ (defter) │
└────┬────┘        └────┬─────┘            │ fatura   │       └────▲─────┘
     │ snapshot         │ 101 (giriş)      └────┬─────┘            │
     ▼                  ▼                       │ 601 (çıkış)      │ tüm
┌──────────┐            │                       ▼                  │ hareketler
│  ÜRETİM  │ 261 (bileşen çıkış)                │                  │ buraya
│ emir→    ├────────────┼───────────────────────┼──────────────────┤ yazılır
│ teyit    │ 131 (mamul giriş)                  │                  │
└──────────┘            │                       │                  │
                        ▼                       ▼                  │
                  ┌───────────────────────────────────┐           │
                  │             FİNANS                 │◄──────────┘
                  │ fatura POSTED → otomatik cari fişi  │  (stok ↛ finans:
                  │ (voucher_entry, atomik, idempotent) │   maliyet MAP stokta,
                  └───────────────────────────────────┘   muhasebe fiş ayrı)
```

**Stok hareket kodları (SAP benzeri 3 hane) — modüller-arası ortak dil:**

| Kod | Yön | Üreten modül | Olay |
|---|---|---|---|
| 101 / 102 | + / − (storno) | Satınalma | Mal kabul / kabul iptali |
| 122 / 123 | − / + | Satınalma | İade / iade geri alma |
| 261 / 262 | − / + (storno) | Üretim | Bileşen tüketimi / teyit storno |
| 131 / 132 | + / − (storno) | Üretim | Mamul girişi / storno |
| 601 / 602 / 603 | − / ... | Satış | Teslimat çıkışı / iade |
| 301–304 | ± | Stok (transfer) | Depolar arası transfer (iki bacak) |
| 711 / 712 | − / + | Stok | Malzeme→malzeme transfer (aynı depo) |
| 562 | ± | Stok | Sayım/sıfırlama |

> Manuel stok hareketi ekranı yalnız `is_manual` türleri kabul eder; 101/102 ve 301–304
> manuel girilemez (yalnız ilgili modül üretir). Bu, "stok ancak süreçten değişir" güvencesidir.

---

## 2. Kontrat matrisi — kim kimi tetikler / kim kimden okur

| Kaynak modül | Hedef modül | Kontrat (tetikleyici fonksiyon) | Senkron? | Notlar / risk |
|---|---|---|---|---|
| Satınalma | Stok | Mal kabul post → 101 (`post_goods_receipt_movement`) | ✅ aynı tx | Silme → 102 storno |
| Satınalma | Finans | Fatura kaydı → `register_supplier_purchase_invoice` → `SUPPLIER_PURCHASE_INVOICE` (PI) | ✅ atomik | **Mal kabul (101) finansı tetiklemez**; fatura ayrı adım |
| Satınalma | Malzeme | `assert_partner_usable(...,"purchase")` + `assert_material_usable` + `assert_uom_for_material` (PR/PO/standalone MAK) | ✅ | Birim üyelik guard'ı **VAR** (2026-07-18); dönüşüm/boyut hâlâ eksik (R-3) |
| Üretim | BOM | Emir açılışında etkin BOM `bom_header_id_snapshot` ile dondurulur | ✅ | Reçete sonradan değişse açık emir etkilenmez (snapshot) |
| Üretim | Stok | Teyit → 261 (bileşen −) + 131 (mamul +), tek `reference_id` | ✅ atomik | Yetersiz stok + negatife izin yok → 409 |
| Üretim | Satınalma | Release MRP → kritik bileşeni `create_draft+submit` ile **otomatik SAT** | ✅ | Çoklu depo körlüğü → gereksiz SAT |
| Satış | Stok (rezerv) | Sipariş create/update → `apply_reservation_delta(enforce_available=False)` | ✅ | **Talep rezervasyonu**, eldekini aşabilir |
| Satış | Stok (hareket) | Teslimat → 601 (`_consume_reservation_for_line`) | ✅ aynı tx | Teslimatta "available" 409 kapısı (X-4) |
| Satış | Finans | Fatura POSTED → `CUSTOMER_SALES_INVOICE` (SF) otomatik fiş | ✅ atomik | Marker ile idempotent; kasa tahsilatı finans modülünde |
| Satış | Satınalma/Üretim | Sipariş onayı → ihtiyaç planı → PURCHASE kovası SAT, PRODUCTION kovası PLANNED emir | ✅ | **Tek seviye MRP** (ÜR-4 çok seviye eksik) |
| Satış | Malzeme/Cari | `assert_partner_usable` (müşteri+blok), `assert_material_usable`, `assert_uom_for_material` | ✅ | Satışta birim guard **var** (tek modül) |
| Tüm modüller | Stok | Hareket → bakiye (`on_hand`/`reserved` güncelle) | ✅ | Bakiye asla doğrudan yazılmaz |
| Finans | (diğerleri) | `gl_account_mapping` | ❌ ÖLÜ | Tanımlı ama posting'de okunmuyor; tam GL defteri yok |
| Çek | Cari/Kasa | — | ❌ YOK | Çek izole durum makinesi; tahsilde cari otomatik kapanmaz |
| Cari (Partners) | Satış/Satınalma | `assert_partner_usable` (ACTIVE + rol + blok) | ✅ | Yalnız satış sipariş + satınalma sipariş/mal kabulde. Talep satır-tedarikçisi ve **finans fişleri yalnız rolü** kontrol eder, blok/status'ü değil (asimetri) |
| Cari (Partners) | Finans | Cari bakiye = onaylı (`APPROVED`) fişlerin sorguyla taranması (`partner_voucher_balance_rows`) | ✅ türetilmiş | Kartta bakiye tutulmaz; kredi limiti yalnız satış `confirm`'de ve aynı para biriminde |
| POS | Finans | Kart/sanal POS tahsilatı → `VoucherEntryHeader(APPROVED)` **doğrudan** (CASH_RECEIPT + komisyon EXPENSE) | ✅ atomik | **Merkezi voucher doğrulamayı + belge-no üretimini baypas eder** (numarasız fiş); `assert_partner_usable` çalışmaz |
| POS | Stok / Satış | — | ❌ YOK | POS mal çıkışı doğurmaz, satış belgesi üretmez; perakende satış kasası DEĞİL, tahsilat/mutabakat defteri |
| Tenant | (tüm modüller) | `create_tenant` → yeni şema + seed (yalnız 9 birim, MAIN şube, admin kullanıcı) | ✅ | **Hesap planı + MAIN depo + kasa tipleri + tevkifat ilk açılışta seed EDİLMEZ**; bunlar `sync_existing_schemas` (sonraki uygulama açılışı) ile gelir → seed asimetrisi (R-13) |
| Admin (destek) | (tüm tablolar) | `admin_tables` ham SQL CRUD (`X-System-API-Key`) | ⚠️ guard'sız | Bakiye/durum yeniden hesaplanmaz, guard'lar çalışmaz → elle düzeltme kalıcı sapma yaratır (R-12) |

---

## 3. Uçtan-uca senaryo zincirleri (entegrasyon testleri buradan üretilir)

### Zincir A — Satınalma → Stok → Finans (tedarik)
1. Tedarikçi (partner, `is_supplier`) + malzeme (aktif) → satınalma siparişi (SAS).
2. Mal kabul (MAK) post → **stok 101 girişi** + MAP maliyet güncellenir.
3. Tedarikçi faturası kaydı → **finans PI fişi** (cari borç) otomatik.
- **Çapraz kontroller:** kabul sonrası `on_hand` arttı mı; MAP doğru mu; fiş tutarı = fatura tutarı mı; idempotency (aynı faturayı iki kez kaydet → tek fiş).
- **Negatif:** over-delivery (kabul > sipariş) sessizce geçer mi (bilinen açık); tedarikçi olmayan partnerle SAS reddediliyor mu (X-3 kapalı).

### Zincir B — Satış → Stok → Finans (talep)
1. Müşteri (partner, `is_customer`, blok yok) → satış siparişi → **rezervasyon** (`reserved` artar, hareket yok).
2. Teslimat → **stok 601 çıkışı** + rezervasyon tüketimi (FIFO).
3. Fatura POSTED → **finans SF fişi** (cari alacak) otomatik.
- **Çapraz kontroller:** rezervasyon `reserved`'a yansıdı mı; teslimat `available` kapısını uyguluyor mu; fatura sonrası cari bakiye değişti mi; çoklu sipariş tek fatura lockstep kuralları (partner/currency/warehouse aynı).
- **Negatif:** bloklu müşteriye satış (X-1/2 kapalı, doğrula); negatif-stoğa izinli malzemede çift tahsis (açık risk); teslim > sipariş; locale parse (1.500,00).

### Zincir C — Satış → İhtiyaç planı → Üretim/Satınalma → Stok (üret-sat)
1. Mamul satış siparişi onayı → ihtiyaç planı → PRODUCTION kovası **PLANNED üretim emri** + PURCHASE kovası **SAT**.
2. Üretim emri release → BOM snapshot + bileşen MRP (alt emir / SAT).
3. Teyit → **261 bileşen çıkış + 131 mamul giriş**.
4. Mamul stoğu → satış teslimatı (Zincir B'ye bağlanır).
- **Çapraz kontroller:** ihtiyaç planı miktarı = sipariş miktarı mı; release sonrası bileşen yeterliliği; teyit sonrası bileşen `on_hand` düştü + mamul arttı mı.
- **Negatif:** **çoklu depo körlüğü** (bileşen başka depoda → gereksiz 409/SAT); sipariş iptalinde **RELEASED emir + bağlı SAT orphan** kalır mı; çok seviyeli MRP eksikliği (uzun temin hammadde planlanmaz).

### Zincir D — Reçete değişikliği regresyonu (geliştirme avı)
1. Açık üretim emri varken BOM patch/aktivasyon → emir **etkilenmemeli** (snapshot).
2. Yeni emir → yeni reçeteyi almalı.
- **Çapraz kontrol:** snapshot izolasyonu hâlâ çalışıyor mu (geliştirme bunu bozabilir).

---

## 4. Modüller-arası sistemik / çapraz-kesen riskler

Bunlar tek modüle ait olmayıp zincirin birden çok halkasını etkiler — deploy öncesi öncelikli avlama listesi.

| # | Risk | Etkilenen modüller | Durum |
|---|---|---|---|
| R-1 | **Eşzamanlılık koruması yok** — stok hareket/bakiye satır kilidi ve belge-no unique kısıtı yok. Paralel teslimat/teyit/belge oluşturma → çift hareket, numara çakışması, stok eksiye düşme. | Stok, Satınalma, Satış, Üretim | AÇIK (yapısal) |
| R-2 | **Rezervasyon "tavsiye" niteliğinde** (`enforce_available=False`); gerçek koruma yalnız teslimat anında ve negatif-stok kapalı malzemede. Negatif-stoğa izinli malzemede çift tahsis. | Satış ↔ Stok ↔ Üretim | KISMİ (X-4 teslimat kapısı var) |
| R-3 | **Birim çapraz-doğrulama — KISMİ (2026-07-18):** `assert_uom_for_material` üyelik guard'ı artık satış + satınalma (PR/PO/standalone MAK) + BOM bileşende çağrılıyor. **Kalıntı (AÇIK):** dönüşüm tablosu (`unit_of_measure_conversions`) hiçbir serviste tüketilmiyor → 4 tanımlı birim kendi arasında boyut-uyumsuz olabilir; üretim 261 (`production_service.py:1489`) BOM birimini dönüşümsüz kullanır → boyut-uyumsuz birim hâlâ MAP/stok hesabına sızabilir. | Malzeme, Satınalma, Üretim, BOM, Stok | KISMİ (X-5 üyelik kapandı; dönüşüm açık) |
| R-4 | **Sipariş iptalinde orphan** — `_cancel_planned_production_for_sales_order` yalnız PLANNED+teyitsiz emri iptal eder; RELEASED emir/alt-emir/bağlı SAT temizlenmez. | Satış → Üretim → Satınalma | AÇIK |
| R-5 | **Çoklu depo körlüğü** — üretim bileşen yeterlilik/261 hesabı yalnız `order.warehouse_id`'de; başka depodaki stok görülmez. | Üretim ↔ Stok | AÇIK |
| R-6 | **Tam GL defteri yok / `gl_account_mapping` ölü** — finans diğer modüllere GL kontratı sağlamaz; mizan/defter-i kebir üretilemez. Çek tamamen izole (cari kapanmaz). | Finans ↔ tümü | AÇIK (yapısal) |
| R-7 | **Over-delivery / over-receipt sessiz** — kabul>sipariş, (satışta da teslim>sipariş kapısı doğrulanmalı) üst sınır zorlanmıyor. | Satınalma, Satış | AÇIK |
| R-8 | **Çok seviyeli MRP eksik** — ihtiyaç planı yalnız mamul seviyesi; uzun temin hammadde release'e kadar planlanmaz. | Satış → Üretim → Satınalma | ERTELENDİ (ÜR-4) |
| R-9 | **Yetkilendirme yok (KRİTİK güvenlik)** — backend iş uçlarında rol/izin reddi yok; her tenant kullanıcısı tüm iş işlemlerini yapabilir. `permissions`/`row_acl`/katalog `required` ölü. (R-9b: guard'lar yetki değil, yalnız veri-geçerlilik kontrolüdür.) | Auth ↔ tümü | AÇIK (yapısal) |
| R-10 | **POS finans fişlerini doğrulamasız+numarasız üretir** — merkezi `create_posted` hattını baypas eder; `assert_partner_usable` çalışmaz, döviz terminalde `fx_rate=1` sabit. | POS → Finans | AÇIK |
| R-11 | **Cari blok/status zorlaması asimetrik + public ayar sızıntısı** — `assert_partner_usable` yalnız satış sipariş + satınalma sipariş/mal kabulde; finans fişleri ve talep satır-tedarikçisi yalnız rol bakar. `partner_code_settings` public → çapraz-tenant ayar etkisi. | Partners ↔ Satış/Satınalma/Finans/Tenant | KISMİ |
| R-12 | **Admin destek aracı ham SQL** — `admin_tables` PUT/DELETE guard'sız ve bakiye yeniden hesaplamadan yazar → stok/cari kalıcı sapma. Tek paylaşılan `SYSTEM_API_KEY` (rol/audit yok). | Admin ↔ tümü | AÇIK |
| R-13 | **Tenant şema sürümlenmiyor + seed asimetrisi** — yeni şema `create_all` ile, eski şemalar elle `ADD COLUMN IF NOT EXISTS` ile; migration sync'e eklenmezse şema drift→500. Taze tenant'ta MAIN depo/kasa tipleri/hesap planı ilk açılışa kadar eksik → mal kabul/kasa akışı kırılabilir. | Tenant ↔ tümü | AÇIK (yapısal) |
| R-14 | **Global e-posta tekilliği + seat limiti eşzamanlılık/coercion** — paralel signup aynı e-postayı iki tenant'a yazıp login'i kalıcı `AmbiguousEmail` ile kilitleyebilir; `seat_limit=0 → 999` falsy-coercion ile lisans fiilen zorlanmıyor. | Tenant ↔ Auth | AÇIK (DOĞRULANMALI) |

---

## 5. Platform / kesişen katman (cari, auth, tenant, pos, admin)

İş zincirini dik kesen, hemen her testin arka planında olan katman:

- **Cari (Partners):** İş zincirinin müşteri/tedarikçi/personel kimliği. Tek kart + 3 rol bayrağı.
  Bakiye finanstan türetilir. Blok/status zorlaması **asimetrik** (R-11) — test ederken hangi
  güzergahtan girildiği belirleyicidir.
- **Auth/Yetki:** Kimlik + tenant izolasyonu gerçek ve sağlam; **iş-seviyesi yetkilendirme yok**
  (R-9). Her güvenlik testinin temel varsayımı: "yetki backend'de zorlanmıyor".
- **Tenant:** Schema-per-tenant'ın provizyon tarafı. Yeni tenant testi yaparken **seed asimetrisine**
  (R-13) dikkat — taze şema ile sync sonrası şema farklı davranır.
- **POS:** Satışın değil **finansın** alt-defteri (kart tahsilat/mutabakat). Stok/satış bağı yok;
  finans doğrulamasını baypas eder (R-10). Satış zinciriyle karıştırılmamalı.
- **Admin:** İki yüz — tenant-içi ayar ekranları (JWT) ve sistem destek aracı (`X-System-API-Key`,
  ham SQL, guard'sız, R-12). Destek aracıyla yapılan değişiklik veri bütünlüğünü bozabilir.

## 6. Test öncelik sırası (deploy öncesi)

1. **Çekirdek zincir doğruluğu** (Zincir A/B/C as-is) — temel akış bozulmamış mı.
2. **Çapraz-kesen riskler** (R-1…R-14) — özellikle değiştirilen modülün dokunduğu zincir halkaları;
   güvenlik için R-9 (yetki) ve R-12 (admin) her zaman değerlendir.
3. **Platform katmanı izolasyonu** — çapraz-tenant erişim, public-tablo sızıntısı, yetkisiz uç erişimi.
4. **Modül-içi durum makineleri** — her belgenin geçiş kuralları (ilgili modül dosyasındaki tablo).
5. **Negatif/edge girdiler** — her modül dosyasının "7. Test Girdileri & Edge Case'ler" bölümü.

> Geliştirme sonrası regresyon için: değişen dosyaların hangi modüle ait olduğunu belirle →
> o modülün `knowledge/<modül>.md` "5. Modüller-Arası Kontratlar" bölümündeki **giden** oklarını
> izle → etkilenen hedef modüllerin zincir testlerini koştur.
