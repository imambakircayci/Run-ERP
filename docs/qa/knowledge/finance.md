# QA Bilgi Tabanı — Finans (Finance)

> Kaynak: yalnızca kod okunarak doğrulandı (2026-06-29). Emin olunmayan yerler **DOĞRULANMALI** ile işaretlidir.
> Çok kiracılı (multi-tenant): tüm finans tabloları `TenantBase`'ten türer; şema-başına-tenant modeli, çalışma anında `SET search_path` ile yönlenir (`app/db/base.py`). Yani finans verisi tenant şemasıyla izole; kayıtlarda ayrıca `tenant_id` kolonu yoktur, izolasyon şema seviyesindedir.

---

## 1. Genel Bakış

Finans modülü bir **KOBİ tek-fiş muhasebesidir**, tam çift-taraflı GL defteri değildir. Çekirdek bileşenler:

- **Kasa defteri (cash_journal)** — şube + şirket kodu + kasa no + para birimi bazında; çok para birimli satırlar (currency line).
- **Banka hesabı (bank_account)** — şube bazında; isteğe bağlı GL hesabı bağlı.
- **Çek (check)** — alınan/verilen çekler; portföy/ibraz/tahsil/karşılıksız/ciro durum makinesi. **İzole modül**: voucher veya cari bakiyeye bağlı değil (bkz. §5/§6).
- **Fiş / Voucher (voucher_entry)** — SAP FI BKPF/BSEG benzeri **başlık + kalem**; tüm cari/kasa/banka/gider/virman hareketlerinin tek kayıt yeri. Cari bakiyeler, kasa/banka bakiyeleri hep onaylı (`APPROVED`) fişlerden **hesaplanır** (materialize edilmiş bakiye tablosu yok).
- **GL hesap planı (gl_account) + hesap eşleme (gl_account_mapping)** — hesap planı master; eşleme tablosu **tanımlı ama posting'de KULLANILMIYOR** (bkz. §3, §5, §6).
- **Belge numarası sayacı (document_number_sequence)** — mali yıl başına tek artan 10 haneli sayaç.
- **Kur (TCMB), KDV oranları** — kur TCMB XML servisinden çekilir; KDV oranları sabit listeden gelir.

Kritik mimari gözlem: Fiş kalemleri (`VoucherEntryLine`) gerçek borç/alacak **GL hesabı taşımaz** — sadece tutar + açıklama tutar. Borç/alacak yönü `voucher_type` + `dc_indicator` üzerinden raporlama (SQL `CASE`) ile türetilir. **Defter-i kebir kaydı oluşturulmaz.**

---

## 2. Veri Modeli

Klasör: `ERP-Backend/backend/app/models/finance/`

### cash_journals (`cash_journal.py`)
- `branch_id` (RESTRICT), `company_code` (4), `journal_number` (32), `currency_code` (3, vars. TRY), `name`, `gl_account_id` (nullable, RESTRICT), `is_active`.
- Benzersizlik iş kuralı: şirket kodu + kasa no + para birimi (servis seviyesinde kontrol; tabloda explicit UniqueConstraint yok — DOĞRULANMALI: migration'da var mı).

### cash_journal_currency_lines (`cash_journal_currency_line.py`)
- Kasa başına para birimi satırı (çok para birimli kasa uyarlaması). UniqueConstraint `(cash_journal_id, currency_code)`.
- `gl_account_id` **zorunlu** (RESTRICT), `para_sira`, `journal_text`. CASCADE: kasa silinince satırlar silinir.

### kasa_currency_adaptations (`kasa_currency_adaptation.py`)
- Ayrı bir uyarlama tablosu (KASA, ŞİRKET, PARA KODU, ACCOUNT, PARA ETİKETİ). `account_number` burada **metin** (GL id yok). UniqueConstraint `(kasa_code, company_code, currency_label)`.

### bank_accounts (`bank_account.py`)
- `branch_id` (RESTRICT), `code` (unique), `name`, `gl_account_id` (nullable, RESTRICT), `iban`, `bank_name`, `bank_branch_*`, `account_number`, `swift_bic`, `currency_code`, `is_active`.

### voucher_entry_headers / voucher_entry_lines (`voucher_entry.py`) — çekirdek
**Header (BKPF benzeri):**
- `branch_id`, `voucher_type` (40, index), `status` (DRAFT/APPROVED/CANCELLED), `series_code` (4 — CB/KB/SF/PI/…), `document_number_10` (10 haneli, atanınca), `fiscal_year`.
- `document_date`, `currency_code`, `fx_rate` (18,6 vars. 1), `amount_local` (23,2 — **belge para biriminde**, TRY değil).
- Cari: `partner_id`, `counterparty_partner_id` (virman alacak tarafı).
- Kasa/banka: `cash_journal_id`, `bank_account_id`, `counter_bank_account_id`, `expense_settlement_type`, `virman_from_bank`.
- Kasa türü: `cash_trans_type_num` (4), `dc_indicator` (B/A) — bakiye yönünü belirler.
- Kullanıcı banka anahtarı (5 alan): `user_bank_company_code/bankcode/bank/branch/acc_num`.
- **Satınalma faturası (PI) alanları** (yalnız `SUPPLIER_PURCHASE_INVOICE`/`..._RETURN_INVOICE` türlerinde dolu, diğerlerinde NULL'lanır): `supplier_invoice_no/date/doc_kind`, `payment_term_days`, `due_date`, `taxable_amount`, `vat_rate`, `otv_rate` (oran %), `gross_amount`, `linked_purchase_receipt_id`.
- `header_text` — otomatik fişlerde marker taşır (örn. `AUTO_SALES_INVOICE:<id>`, `AUTO_SUPPLIER_PURCHASE_INVOICE:<receipt_id>`).

**Line (BSEG benzeri):** `header_id` (CASCADE), `line_no` (UniqueConstraint header+line_no), `description`, `vat_rate`, `amount_local`, `maturity_date`. **GL hesabı / borç-alacak göstergesi yoktur.**

### gl_accounts (`gl_account.py`)
- `code` (unique), `name`, `account_type`, `account_class`, `normal_balance` (B/A 1 char), `is_reconciliation`, `reconciliation_kind`, `parent_id` (self-FK), `is_postable`, `currency_restriction` (3), `is_active`.

### gl_account_mappings (`gl_account_mapping.py`)
- `mapping_type` (index), `partner_role`, `bank_account_id`, `cash_journal_id`, `debit_account_id`, `credit_account_id`, `priority`, `is_active`, `note`. → **Sadece CRUD; posting'de okunmuyor** (bkz. §5/§6).

### document_number_sequences (`document_number_sequence.py`)
- `(fiscal_year, series_code)` unique. Fiş numarası **yalnız `series_code='0000'`** satırından üretilir (mali yıl başına tek sayaç; başlıktaki görünen seri CB/KB sıfırlamaz). İlk değer 1000000000 (last_value 999999999'dan +1).

### cash_transaction_types (`cash_transaction_type.py`)
- `cash_trans_type_num` (PK 4), `cash_trans_type` (ad), `dc_indicator` (B/A). Kasa/banka işlem türü kataloğu.

### branch / pos_terminal / user_bank_code
- Şube master; POS terminal; kullanıcı banka uyarlaması (para birimi doğrulamasında kullanılır).

---

## 3. İş Kuralları & Doğrulamalar

### 3.1 Fiş tutar/para kuralları (`voucher_entry_service.py`)
- **Denge kuralı (borç=alacak) YOKTUR.** Fiş tek `amount_local` üzerine kuruludur; kalemler arası borç=alacak eşitliği kontrol edilmez. Sentetik kalemler (`_synthetic_voucher_lines`) bilgi amaçlı 1–2 satır üretir ve her satıra **aynı tutar** yazar (örn. "Kasa tarafı"/"Cari tarafı" ikisi de tam tutar). Bu çift-taraflı muhasebe değil, **tek-bacak hareket** modelidir.
- Kesin kayıtta (`_commit_posted`): `amount_local > 0` zorunlu; belge no atanır; `status='APPROVED'`.
- Para birimi: 3 harfli ISO; `TRY` ise `fx_rate=1` zorunlu, döviz ise `fx_rate>0`.
- Kaynak para tutarlılığı (`_validate_currency_against_sources`): seçilen kasa para birimi = fiş para birimi; banka GL hesabının `currency_restriction`'ı varsa = fiş para birimi; kullanıcı banka uyarlamasındaki para = fiş para birimi.

### 3.2 Kasa tahsilat doğrulaması (son eklenen kontrol — commit `1be5173`)
`_validate_voucher_rules` içinde `CASH_RECEIPT` için cari (partner) zorunluluğu yeniden tanımlandı:
- **Eski davranış:** 0001/0002 hariç neredeyse tüm türlerde partner zorunluydu (`else` dalı her şeyi yakalıyordu).
- **Yeni davranış:** cari **yalnız** `0003` (satıcıya ödeme), `0004` (müşteri tahsilat), `0005` (müşteri avans), `0006` (satıcı avans), `0013` (müşteri mahsup), `0014` (satıcı iade alımı), `0021` (satıcı mahsup) türlerinde zorunlu. `0008` (perakende satış tahsilatı), `0009–0012` (gelir), `0015–0020` (gider) gibi türler **carisiz** geçebilir.
- Ne doğruluyor: işlem türü cari-bağlıysa partner seçimini garanti eder; perakende/gelir/gider gibi cari-bağsız kasa hareketlerinin gereksiz yere partner istemesini engeller. (Test: 165 passed.)
- `BANK_PAYMENT` için ayrı, daha sıkı kurallar var: 0001/0002 banka satırı; 0003-0006 cari+banka; 0007 karşı banka hesabı; default partner+banka zorunlu.
- Cari rol doğrulaması (`_ensure_partner_roles_for_fis`): PI/CASH_RECEIPT/BANK_PAYMENT 0003/0006 → partner `is_supplier`; 0004/0005 → `is_customer`; satış faturası fişi → `is_customer`; satınalma faturası fişi → `is_supplier`.

### 3.3 Çek yaşam döngüsü (durum makinesi — `check_service.py`)

| Geçiş | Kaynak durum | Hedef durum | Kontroller / set edilen alanlar |
|---|---|---|---|
| Oluştur | — | `portfoy` | `verilen` çek için `partner_id` veya `payee` zorunlu; `code` tenant'ta unique |
| `deposit` (ibraz) | `portfoy` | `ibrazda` | `deposit_bank`, `deposit_date` set |
| `collect` (tahsil) | `ibrazda` | `tahsil` | `collected_date` set |
| `bounce` (karşılıksız) | `ibrazda` | `karsiliksiz` | `partial_paid ≤ amount` kontrolü; `protested`, `partial_paid`, `note` set |
| `endorse` (ciro) | `portfoy` | `ciro` | **yalnız `type='alinan'`**; `endorsed_to` set |
| `patch` | açık durumlar | (aynı) | `tahsil`/`karsiliksiz`/`ciro` (kapalı) çeklerde alan güncelleme reddedilir |

- Durumlar tek yönlü; geri alma (revert) yok. Kısmi tahsilden tam tahsile geçiş yok.
- **Önemli:** çek geçişleri hiçbir voucher/kasa/banka/cari kaydı üretmez — tamamen kendi tablosunda kalır.

### 3.4 Hesap eşleme (gl_account_mapping) nasıl kullanılıyor?
**KULLANILMIYOR.** `GlAccountMapping` yalnızca: model, schema, repository, `gl_account_service.create_mapping/list_mappings`, `gl_accounts` API ve `admin_tables` içinde geçer. Fiş oluşturma/post etme (`voucher_entry_service`) bu tabloyu hiç okumaz. Yani işlem türü → borç/alacak GL hesabı otomatik atanmıyor; eşleme tablosu şu an **dekoratif/ileride kullanım için**. (Doğrulama: `voucher_entry_service.py` içinde `GlAccount` yalnız `currency_restriction` okumak için get edilir, mapping import edilmez.)

### 3.5 Döviz kuru & çok para birimli yapı
- Kur kaynağı: `tcmb_exchange_rate_service.py` → TCMB XML (`ForexBuying`), tarih bazlı; fallback tarih aralığı taraması; `exchange_rates` API GET ile sunulur.
- Fiş başlığı tutarı `amount_local` **belge para biriminde** tutulur; cari/kasa TRY toplamı için raporlamada `amount_local × fx_rate` (TRY ise ×1) hesaplanır (`_voucher_header_amount_try_expr`).
- KDV oranları sabit listeden (`app/core/turkey_vat_rates.TURKEY_KDV_RATE_OPTIONS`), `vat_rates` API ile sunulur — DB tablosu değil.

---

## 4. API Yüzeyi

`ERP-Backend/backend/app/api/v1/`

- **accounting_setup.py** — `GET/POST /branches`, `PATCH /branches/{id}`; `GET/POST /bank-accounts`; `GET /bank-accounts/voucher-balance-summary`; `GET/POST /cash-journals`; `GET /cash-journals/voucher-balance-summary`. (Bakiyeler onaylı fişlerden hesaplanır.)
- **gl_accounts.py** — `GET/POST ""`, `POST /import`, `GET /{id}`; `GET/POST /mappings` (mapping CRUD; tüketen yok).
- **voucher_entries.py** — meta uçları: `cash-transaction-types`, `kasa-currency-adaptations` (POST/PUT/DELETE), `general-bank-codes`, `user-bank-codes` (GET/POST/PUT/DELETE), `bank-branches`. Fiş uçları: `GET ""` (liste, filtreli), `POST /draft`, `GET /{id}`, `POST ""` (taslak+kesin tek adım = `create_posted`), `PUT /{id}` (taslak güncelle+post), `PATCH /{id}/draft`, `PATCH /{id}/header` (onaylı/iptal başlık düzeltme), `POST /{id}/cancel`, `DELETE /{id}` (yalnız DRAFT/CANCELLED).
- **checks.py** — `GET ""`, `GET /summary`, `GET /{id}`, `POST ""`, `PATCH /{id}`, `POST /{id}/deposit|collect|bounce|endorse`.
- **vat_rates.py** — `GET ""` (sabit Türkiye KDV oranları).
- **exchange_rates.py** — `GET ""` (TCMB kurları).

Not: Onay için ayrı bir HTTP "post/approve" ucu yok — kesin kayıt `POST ""` veya `PUT /{id}` ile tek adımda olur (`create_posted` / `update_draft_and_post`).

---

## 5. Modüller-Arası Kontratlar

### GELEN: Satış / Satınalma → Finans — **OTOMATİK** (kritik cevap)

**EVET, otomatik fiş kaydı vardır.** Manuel değildir. Doğrulama:

- **Satış faturası → finans (cari borç):** `sales_invoice_service.py`, faturayı `POSTED` yaparken `_auto_post_partner_debit_voucher` çağırır → `VoucherEntryService.create_posted` ile **`CUSTOMER_SALES_INVOICE`** türünde, `series_code="SF"` onaylı fiş basar. Cari borçlanır. (Satırlar: matrah + KDV/ÖTV ayrı kalemler.)
- **Satış iade faturası → finans (cari alacak):** `_auto_post_partner_credit_voucher` → **`CUSTOMER_SALES_RETURN_INVOICE`**, `series_code="SI"`.
- **Satınalma mal kabul/fatura kaydı → finans (tedarikçi alacak):** `purchase_receipt_service.py` → `RegisterSupplierPurchaseInvoice` akışında `create_posted` ile **`SUPPLIER_PURCHASE_INVOICE`**, `series_code="PI"`, `linked_purchase_receipt_id` set. Şubeye göre gruplanıp birden çok fiş basılabilir (çoklu kaynak).
- **Satınalma iade → finans:** `_register_supplier_return_voucher` → **`SUPPLIER_PURCHASE_RETURN_INVOICE`** (`series_code="PRI"`), borç yönü (tedarikçi alacağını azaltır).

Detaylar:
- **Idempotency marker:** otomatik fişler `header_text` / `bank_counterparty_label` içinde `AUTO_*:<kaynak_id>` marker taşır; tekrar post'ta var-mı kontrolü ile çift kayıt engellenir.
- **Geri uyumluluk:** eski kayıtlar `PARTNER_DEBIT`/`PARTNER_CREDIT` türünde basılmış; sorgular hem yeni hem eski türü tarar.
- **Geri alma:** kaynak belge silinince ilgili voucher `cancel` + `delete_voucher` ile temizlenir; silinmiş tedarikçi faturasını kaldırmak voucher iptal/sil yapar.
- **Hata davranışı:** voucher üretimi `ValueError` atarsa satış/satınalma akışı `ERPException 400` ile **patlar** (fatura post'u başarısız olur) — finans kaydı fatura ile aynı DB işleminde, atomik.

### GİDEN: GL hesap eşleme diğer modüllere açılıyor mu?
**HAYIR.** `gl_account_mapping` hiçbir modülde tüketilmiyor (§3.4). GL hesapları kasa/banka kartlarına `gl_account_id` ile bağlanabilir ama bu bağ yalnızca **para birimi kısıtı doğrulamasında** kullanılır; otomatik defter kaydı üretmez. Yani finans, diğer modüllere "şu işlem şu GL hesabına gider" şeklinde bir kontrat **sağlamıyor**.

### Çek → Finans
**Bağ yok.** Çek tablosu hiçbir voucher/kasa/banka/cari hareketi üretmez; tahsil edilen çek cari bakiyeyi otomatik düşürmez. Tamamen ayrı kayıt (§6).

---

## 6. Bilinen Zayıf Noktalar / Açık Bulgular

> `docs/qa/sistem-zayif-yonler.md` ağırlıklı olarak planlı üretime odaklı; finans için doğrudan madde içermiyor. Aşağıdakiler **bu turda kod okunarak tespit edildi**.

1. **Tam GL defteri yok / çift-taraflı denge yok.** (`voucher_entry_service.py` — denge kontrolü yok, kalemde GL hesabı yok.) Fişler tek-bacak; klasik mizan/defter-i kebir üretilemez. ERP-sınıfı muhasebe için yapısal eksik. Kaynak: §1, §3.1.
2. **gl_account_mapping ölü tablo.** Tanımlı, CRUD'u var, ama posting'de okunmuyor (§3.4). İşlem türü→hesap otomasyonu yok; UI'da eşleme kurulsa bile etkisiz. Kaynak: `gl_account_service.py`, `voucher_entry_service.py` (import yok).
3. **Çek tamamen izole.** Çek tahsili/karşılıksızlığı cari bakiyeye veya kasa/bankaya yansımıyor. Müşteriden alınan çek tahsil edilince cari alacak otomatik kapanmaz — manuel fiş gerekir. Mutabakat riski. Kaynak: §5, `check_service.py`.
4. **Bakiyeler her sorguda yeniden hesaplanıyor** (materialize yok). Cari/kasa/banka bakiyesi tüm onaylı fişler taranarak SQL `CASE` ile çıkar (`partner_voucher_balance_rows`, `cash_journal_voucher_balance_rows`, `bank_account_voucher_balance_rows`). Hacim büyüdükçe performans riski. Kaynak: §2, voucher servisi.
5. **Borç/alacak yönü `dc_indicator`'a bağımlı.** Kasa/banka/gider fişinde cari varsa yön `dc_indicator` (B/A) ile belirlenir. `dc_indicator` **kasa/banka hesabının** yönüdür (B=para girişi/tahsilat, A=para çıkışı/ödeme); cari bacak bunun **AYNASIDIR** (zıt işaret): tahsilat (B) → cari ALACAK, ödeme (A) → cari BORÇ.
   - **2026-06-30 FIX (KRİTİK):** Cari bakiye/ekstre/yaşlandırma sorgularının üçü de cari bacağı kasa bacağıyla **aynı işaretle** sayıyordu → her müşteri tahsilatı/satıcı ödemesi cari bakiyeyi **ters yöne** hareket ettiriyordu (tahsilat borcu 2× yapıyordu). `voucher_entry_service.py` üç sorguda da cari-bacak dc eşlemesi tersine çevrildi (borç=`dc=="A"`, alacak=`dc=="B"`); kasa/banka bacakları değişmedi. Canlı doğrulama: `ofu_finance_verify.py` B3a/B3b.
   - **2026-06-30 FIX (guard):** `dc_indicator=null` CASH_RECEIPT/BANK_PAYMENT (0007 hariç) artık **400** ile reddedilir (`_validate_voucher_rules`); önceden APPROVED olup hem kasa hem cari bakiyede 0 katkı veriyordu (para kayıtlı, defterde görünmez).
   - **AÇIK (B-1, B-2):** MAP rebuild tüketimi yok sayıyor (`purchase_receipt_service.py:934-1000`) + çok-depolu MAP global yerine depo-bazlı ağırlık → iade/mal-kabul-silmede maliyet sapması. Bkz. `docs/qa/ofu-e2e-gece-2026-06-30.md §5`.
6. **Çek tutar para birimi karışımı.** `bounce` içinde `partial_paid ≤ amount` kontrolü var ama para birimi eşleşmesi kontrol edilmiyor; çek `currency_code` taşır, kısmi ödeme aynı para varsayılır (DOĞRULANMALI).
7. **`cash_journals` tablo seviyesinde UniqueConstraint görünmüyor**; benzersizlik yalnız servis kontrolünde. Eşzamanlı oluşturmada yarış durumu olası (DOĞRULANMALI: migration'da DB constraint var mı).
8. **Otomatik fiş para/kur seçimi:** satış iade/fatura otomatik fişinde döviz faturada `exchange_rate` yoksa `fx_rate=1`'e düşülür (`sales_invoice_service` post_fx mantığı). Yanlış kurla cari TRY bakiyesi sapabilir.

---

## 7. Test Girdileri & Edge Case'ler

- **CASH_RECEIPT cari zorunluluğu:** `0004` (müşteri tahsilat) partner olmadan → ValueError beklenir; `0008` (perakende) partner olmadan → **geçmeli** (yeni kural, commit 1be5173).
- **BANK_PAYMENT 0007:** karşı banka hesabı (`counter_bank_account_id`) yoksa → hata.
- **Para birimi:** TRY + `fx_rate≠1` → hata; döviz + `fx_rate≤0` → hata; kasa para birimi ≠ fiş para birimi → hata.
- **Cari rol:** PI fişine `is_supplier=False` partner → hata; satış faturası fişine `is_customer=False` → hata.
- **Belge no:** aynı mali yılda art arda kesin kayıt → 10 haneli numara +1; seri (SF/PI) değişse de numara sıfırlanmaz.
- **Fiş yaşam döngüsü:** DRAFT dışı güncelleme → `update_draft` reddeder; APPROVED silme → reddedilir (önce cancel); CANCELLED tekrar cancel → no-op.
- **Çek:** `portfoy` dışı çeki `deposit` → hata; `verilen` çeki `endorse` → hata; kapalı çeki `patch` → hata; `partial_paid > amount` → hata.
- **Otomatik fiş idempotency:** aynı faturayı iki kez post → ikinci seferde marker bulunur, çift fiş **basılmaz**.
- **Atomiklik:** voucher post `ValueError` atarsa fatura post'u 400 ile geri alınmalı (aynı transaction) — regresyon adayı.
- **Virman (PARTNER_VIRMAN / VIRMAN_CASH_BANK):** iki BSEG aynı tutar; bakiye raporunda başlık TRY tek sayılmalı (satır toplamı 2× olmamalı) — `partner_voucher_balance_rows` virman özel dalı.
- **Negatif/sıfır tutar:** `_commit_posted` `amount_local ≤ 0` → hata.

---

## 8. Kaynak Dosyalar

**Modeller** (`ERP-Backend/backend/app/models/finance/`): `cash_journal.py`, `cash_journal_currency_line.py`, `kasa_currency_adaptation.py`, `cash_transaction_type.py`, `bank_account.py`, `check.py`, `voucher_entry.py`, `gl_account.py`, `gl_account_mapping.py`, `document_number_sequence.py`, `pos_terminal.py`, `user_bank_code.py`, `branch.py`

**Servisler** (`ERP-Backend/backend/app/services/`): `voucher_entry_service.py` (çekirdek, 1550 satır), `check_service.py`, `accounting_setup_service.py`, `gl_account_service.py`, `tcmb_exchange_rate_service.py`, `tcmb_bank_branch_service.py`, `general_bank_code_service.py`, `user_bank_code_service.py`
**Entegrasyon (otomatik fiş):** `sales_invoice_service.py` (`_auto_post_partner_debit_voucher`, `_auto_post_partner_credit_voucher`), `purchase_receipt_service.py` (`RegisterSupplierPurchaseInvoice`, `_register_supplier_return_voucher`)

**API** (`ERP-Backend/backend/app/api/v1/`): `accounting_setup.py`, `gl_accounts.py`, `voucher_entries.py`, `checks.py`, `vat_rates.py`, `exchange_rates.py`

**Frontend**: `ERP-Frontend/src/features/finance/services/` (`accountingSetupApi.ts`, `fiLedgerApi.ts`, `voucherEntryApi.ts`), `ERP-Frontend/src/features/cek/services/checkApi.ts`; ekranlar: `dashboard/finance`, `dashboard/finance-management`, `dashboard/accounting`, `dashboard/fis-giris`, `dashboard/cek`

**Altyapı:** `app/db/base.py` (TenantBase / search_path), `app/core/turkey_vat_rates.py`
**İlgili commit:** `1be5173` — kasa tahsilat doğrulaması (CASH_RECEIPT cari zorunluluğu daraltıldı).
