# Satış süreci — test notları ve davranış özeti

Bu doküman; teklif → sipariş → teslimat → fatura akışı, **1 sipariş – çoklu teslimat – çoklu fatura** senaryosu, **601 stok çıkışı** ve **cari borç fişi** kayıtları için kod incelemesi + otomatik test sonuçlarını özetler.

## Otomatik testler (backend)

- Çalıştırma: `cd backend && python -m pytest tests/ -q`
- Durum: birim testler geçer; entegrasyon testleri `INTEGRATION_DATABASE_URL` yoksa atlanır (skip).
- Sadece birim: `python -m pytest tests/ -m "not integration" -q`
- **Serbest satış faturası:** `tests/test_sales_standalone_invoice_post.py` — taslak → `post_standalone_invoice` sonrası `post_sales_delivery_601` ve `_auto_post_partner_debit_voucher` çağrısının (sahte oturumla) doğrulanması.
- **Entegrasyon iskeleti:** `tests/integration/` — ayrıntı ve “tam entegrasyon nedir?” için bkz. `tests/integration/README.md`. Ortam: `INTEGRATION_DATABASE_URL=postgresql+asyncpg://...`

## İş kuralları (koddan doğrulanan)

### Teslimat (irsaliye zorunlu)

- **Stok hareketi:** Malzeme stok yönetimliyse `StockService.post_sales_delivery_601` ile **601** çıkışı; referans `reference_type=SALES_DELIVERY`, `reference_id=teslimat_header_id`.
- **Rezerv:** `_consume_reservation_for_line` ile sipariş rezervinden tüketim.
- **Sipariş durumu:** Teslimat kaydı sonrası durum, stok yönetilen satırlar üzerinden `order_status_from_stock_managed_lines` ile hesaplanır:
  1. Herhangi bir faturalama varsa → `PARTIALLY_INVOICED` / `INVOICED`
  2. Aksi halde teslimat → `PARTIALLY_DELIVERED` / `DELIVERED`
  3. Hiçbiri → `CONFIRMED`  
  Böylece **kısmi fatura sonrası ek teslimat** yapıldığında sipariş yanlışlıkla yalnızca `PARTIALLY_DELIVERED` olmaz (önceki hata giderildi).
- Stok yönetilmeyen satırlar için yedek olarak tüm `NORMAL` / `PACKAGE_COMPONENT` satırları aynı formülle değerlendirilir.

### Fatura

- **İrsaliyeli sipariş:** Fatura satırı üst sınırı `delivered_quantity - invoiced_quantity`. İsteğe bağlı `sales_delivery_ids` ile seçilen **POSTED** teslimatların satır toplamları ayrıca üst sınır oluşturur.
- **İrsaliyesiz sipariş (`NOT_USED`):** 601 çıkışı fatura anında; referans `SALES_INVOICE`.
- **Serbest fatura (sipariş yok):** `sales_order_id` / `sales_order_line_id` boş; taslak `DRAFT` iken stok ve cari yok. **Onay** (`POST /sales/invoices/{id}/post`, yalnız serbest taslak) ile stok yönetilen satırlar için 601 (`SALES_INVOICE`) ve `_auto_post_partner_debit_voucher` ile `PARTNER_DEBIT` (meta’da sipariş yok). UI: `/dashboard/sales/fatura/serbest`.
- **Cari fişi:** `SalesInvoiceService._auto_post_partner_debit_voucher` → `VoucherEntryService.create_posted`, tür `PARTNER_DEBIT`. `bank_counterparty_label` içinde `AUTO_SALES_INVOICE:{fatura_id}` işaretçisi; çoklu teslimatta bağlantı ID’leri meta alanında birleştirilir. Silmede bu işaretçi ile fiş bulunup silinir.

### Çoklu teslimat → tek fatura

- `sales_invoice_delivery_links` ara tablosu; yanıt ve meta’da bağlı teslimatlar listelenir.
- Eski tek alan `sales_delivery_id` yalnızca tek teslimatlı uyumluluk için doldurulabilir.

## Manuel doğrulama önerisi (ortamınızda)

1. İrsaliyeli sipariş oluştur, onayla, rezerv + stok uygunluğunu sağla.
2. **Teslimat 1:** kısmi miktar → 601 ve rezerv kontrolü (stok raporu / hareket listesi).
3. **Teslimat 2:** aynı siparişten kalan → sipariş durumu `PARTIALLY_DELIVERED` / `DELIVERED` ve fatura yoksa `PARTIALLY_INVOICED` olmamalı.
4. **Fatura 1:** yalnızca teslimat 1’e istinaden veya iki teslimatı birlikte seçerek → cari borç fişi tutarı satır toplamlarıyla uyumlu mu.
5. **Fatura 2:** kalan teslim edilmiş miktar → sipariş `INVOICED` olana kadar devam.
6. Kısmi fatura sonrası **ek teslimat:** sipariş durumunun `PARTIALLY_INVOICED` kalması (veya teslim tamamlanınca uygun şekilde güncellenmesi).
7. **Serbest fatura:** `/dashboard/sales/fatura/serbest` üzerinden taslak kayıt → onay; stok ve cari fişin oluştuğunu muhasebe / stok hareket ekranlarından doğrulayın.

## Bilinen sınırlar

- Tam satış API akışı (auth + tenant header + servis çağrıları) için `tests/integration/test_http_api_skeleton.py` yalnızca yönlendirme içerir; gerçek assert’ler eklenecek.
- Frontend (Belge listesi, teslimat / fatura ekranları) için `npm run build` ve kritik akışların UI üzerinden kontrolü ayrıca yapılmalıdır.

## Belge listesi — fatura satırlarında teslimat numarası

- **`GET /api/v1/sales/orders/flow-summary`:** `SalesOrderFlowSummaryItem` içinde son POSTED fatura için `latest_posted_invoice_document_no` yanında **`latest_posted_invoice_delivery_document_nos`** (sıralı irsaliye belge no listesi). Kaynak: faturanın `sales_invoice_delivery_links` + gerekirse legacy `sales_delivery_id` (siparişin yüklenen teslimat başlıklarından çözülür). İrsaliyesiz (`NOT_USED`) siparişte fatura doğrudan stok çıkışıyla kesildiyse liste boş olabilir.
- **`GET /api/v1/sales/invoices`:** `SalesInvoiceListItem` içinde **`linked_delivery_document_nos`** — aynı mantık (link sırası + tek alanlı teslimat için ek sorgu ile belge no).

## Değişiklik günlüğü (bu çalışma)

- `app/services/sales_order_flow_status.py`: durum hesaplama tek yerde toplandı.
- `sales_delivery_service` / `sales_invoice_service`: teslimat ve fatura sonrası sipariş durumu bu yardımcı ile güncelleniyor; fatura silme (irsaliyeli) aynı mantıkla hizalandı.
- `tests/test_sales_order_flow_status.py`: öncelik tablosu birim testleri eklendi.
- Akış özeti ve fatura listesi yanıtlarına irsaliye belge numarası alanları eklendi (`latest_posted_invoice_delivery_document_nos`, `linked_delivery_document_nos`); repo `selectinload` ile fatura–teslimat linkleri yüklenir.
- Serbest satış faturası (nullable sipariş, taslak + onay API’leri ve `/dashboard/sales/fatura/serbest` ekranı); liste ve hub’da `sales_order_id` boş POSTED faturalar.
