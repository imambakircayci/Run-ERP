# Satış Modülü — Mockup'a Birebir Uyarlama (geliştirme takip dosyası)

> Bu dosya satış ekranlarının Claude-design mockup'ına uyarlanması çalışmasının canlı kaydıdır.
> Yeni geliştirmeler bu dosya üzerinden devam eder. Bir adım bitince **TAMAMLANAN**'a taşı, **SIRADAKİ**'yi güncelle.

## Hedef
Kullanıcının Claude design'da yaptırdığı satış mockup'ını gerçek satış ekranlarına **birebir** uyarlamak.
- Mockup (tek dosya HTML): `C:\Users\X1 CARBON\Downloads\Satış - RUN ERP (tek dosya) (1).html` (kaynak `gzip+base64` bundle; decode tekniği aşağıda).
  - Asset eşlemesi: `asset_13` = Kokpit, `asset_08` = Teklif, `asset_07` = Sipariş, `asset_05` = Teslimat, `asset_11` = Fatura, `asset_06` = İade, `asset_10` = Rapor, `asset_04` = primitives, `asset_03` = mock veri.
- **YENİ split format (2026-05-23):** En güncel mockup `C:\Users\X1 CARBON\Downloads\Satış - RUN ERP (2).html` artık tek-dosya değil; harici `sales/*.jsx` dosyalarına `<script src>` ile bağlanıyor: `data.js, primitives.jsx, shell.jsx, screen-{teklif,kokpit,siparis,teslimat,fatura,list,iade,akis-raporu}.jsx, app.jsx`. Sidebar = `shell.jsx`'teki `SCREENS` dizisi.
  - **`screen-list.jsx` (belge listesi) bu sürümde YENİ** ve eski tek-dosya bundle'larda yok; `sales/` klasörü de diskte bulunamadı. Liste ekranını uygulamak için kullanıcıdan `screen-list.jsx` (veya liste ekranını içeren güncel tek-dosya bundle) gerekiyor → **SIRADAKİ #9**.
- **NOT:** `ERP-Frontend/.claude/design_extract/` klasörü **artık yok**. Pratikte **onaylanmış Teklif ekranı (`SalesQuoteWorkspace.tsx`) gerçekleşmiş mockup referansıdır** — diğer ekranlar buna birebir hizalanır.
- Ekranlar: Kokpit · Teklif · Sipariş · Teslimat · Fatura · İade · Belge akış raporu.
- İlke: mevcut alan/işlevi koru, eksikse backend'den ekle; görüntü mockup'la birebir olsun.

## Proje / ortam notları
- Monorepo: `ERP-Backend/backend/` (FastAPI + SQLAlchemy async + PostgreSQL + Redis), `ERP-Frontend/` (Next.js 16 + React 19 + **lucide-react 1.7** — özel sürümler). Çok kiracılı.
- **DİKKAT:** Frontend standart Next.js değil. Kod yazmadan önce `ERP-Frontend/node_modules/next/dist/docs/` ve `ERP-Frontend/AGENTS.md` okunmalı.
- CSS token'ları (globals.css): `--primary, --primary-strong, --primary-soft, --primary-glow, --text-heading/body/muted, --border, --border-soft`; sınıflar `.page-banner, .surface-panel, shadow-soft`.

## TAMAMLANAN (canlıda)
- **Sidebar SATIŞ grubu** mockup sırasına getirildi (Kokpit/Teklif/Sipariş/Teslimat/Fatura/İade/Belge akış raporu); İade girişi eklendi.
  - `ERP-Backend/backend/app/core/navigation_catalog.py` (kaynak) + `ERP-Frontend/src/features/authorization/staticNavigationCatalog.generated.json` (yeniden üretildi) + `navigationCatalog.ts`'e `receipt` ikonu.
  - **GÜNCEL (2026-05-24) — Satış grubu artık SABİT/HER ZAMAN AÇIK** (mockup `shell.jsx` `SCREENS` listesi: her süreç sidebar'da kendi ikonuyla sürekli görünür, başka sayfadayken bile). Kullanıcı isteği: "her bir süreç için sidebara birer icon ekle … bu ikonları sabit tutup süreçleri direkt buradan başlatacağız". Sadece `RunErpSidebar.tsx`'te (katalog/back-end değişmedi — rotalar zaten vardı, tek eksik görünürlüktü):
    - `FIXED_OPEN_GROUPS = new Set(['/dashboard/sales'])` → `isGroupOpen` bu grup için daima `true`, `toggleGroup` no-op (katlanamaz).
    - `GROUP_LABEL_OVERRIDE = { '/dashboard/sales': 'Satış' }` → grup başlığı "Satış Kokpiti" yerine mockup'taki gibi **"Satış"** (kök satır yine "Satış Kokpiti" linki).
    - Sabit grupta katlama **chevron'u gizli** + başlık butonu `disabled` (`cursor-default`).
    - Sonuç satırlar (mockup ile birebir): Satış Kokpiti · Teklif · Sipariş · Teslimat · Fatura · İade yönetimi · Belge akış raporu — her biri kendi lucide ikonuyla. `npx tsc --noEmit` temiz.
- **Paylaşılan primitive'ler** (`src/features/sales/components/workspace/`): `WorkspaceTopbar` (eyebrow + statusPills + üst aksan + "Belge akışı" şeridi), `WorkspaceFooter` (üst aksan şeridi) + `SalesFooterMetric` çipi, `SummaryCard`, `SalesFlowLinks`/`salesFlowNavClasses.ts` pill'leri.
- **Kokpit:** yeni `src/features/sales/components/SalesCockpitScreen.tsx` (hero + dönem pill'leri + 4 KPI + hızlı eylemler + akış tablosu). `/dashboard/sales` bunu render eder; eski hub `/dashboard/sales/teklif-listesi`'nde. `getSalesHubKpiSummary` + `listSalesOrdersFlowSummary` ile wired.
- **İade:** `src/features/sales/components/SalesReturnsScreen.tsx` (sekmeler + KPI strip + tablolar).
  - Backend: `SalesInvoiceListItem`'a `return_reason` + `source_invoice_document_no` (DB migration gerekmedi). Dosyalar: `app/schemas/sales.py`, `app/api/v1/sales_invoices.py`, frontend `salesApi.ts`.
- **Rapor:** `SalesDocumentFlowReportsPanel.tsx` — gradient başlık + KPI şeridi + Başlık/Kalem mod geçişi.
- **Teklif** (`src/features/sales/components/SalesQuoteWorkspace.tsx`) — büyük ölçüde mockup'a getirildi:
  - Header tek **4 sütunlu Field-grid** (`display:contents` ile akıtıldı).
  - Sağ kolon **340px sticky**: `PartnerInsightCard` + "Toplam" kartı.
  - Not & Adres yan yana hizalı.
  - Belge akışı şeridi **yerinde-açık** (modal kaldırıldı); adım durumuna göre tıklanabilir/pasif.
  - Header **Görüntüle (gözlük) + Değiştir (kalem)** ikonları → global görüntü/düzenleme kipi.
  - **Kalemler tablosu** kolonları: `# · MALZEME · MİKTAR · BİRİM · BİRİM FİYAT · İSKONTO · KDV · SATIR TOPLAM`. Satır tutarı **KDV hariç (net)**. ÖTV ve sipariş-takip kolonları kaldırıldı.
  - Malzeme: **SH → büyüteç ikonu**, **3+ karakter livesearch** açılır listesi (`salesMaterialCombo.ts`: `filterMaterialsByComboInput`, `MATERIAL_COMBO_MIN_CHARS=3`). Görüntü kipinde kod+ad display; paket/bileşen ağaç görünümü.
  - **Paket bileşenleri varsayılan AÇIK** (effect package root'ları açar; kullanıcı kaparsa korunur).
  - **Düzenlenebilir alanlar belirgin:** edit kipinde beyaz zemin+kenarlık, view kipinde şeffaf düz-metin.
  - Yerel stil sabitleri (mockup'a hizalı): `qField, qLabel, qCard, qCardHead, qCardHeadTitle`.
- **Paket/BOM alt bileşen detay butonu — tüm satış ekranlarında birleşik** (kalem satırında ▸ buton → genişletme detay paneli; primary stil, başlık `Paket/BOM alt bileşen detayı`):
  - Görünürlük gate'i: satır **paket-kök (alt kalemli)** VEYA malzeme `bundle_type` dolu VEYA malzemenin BOM kaydı var. `materialBomPresence` cache'i ile tek seferlik `listBomsByMaterial` taraması (paketler `bundle_type` ile senkron, API'siz).
  - **Teklif / Sipariş / Serbest Fatura** (malzeme seçilen ekranlar): genişletme butonu var; Sipariş'te eski "her satır" butonu paket/BOM ile sınırlandı.
  - **Teslimat / Fatura** (belge tabanlı): paket-kök zaten gerçek bileşen satırlarını açıyor; butona primary stil + her depth-0 satıra detay paneli eklendi (kart `getMaterial` ile lazy).
  - **GÜNCEL (sonradan):** Detay panelindeki BOM döküm kutusu **Teklif/Teslimat/Fatura/Serbest'te kaldırıldı**, **Sipariş'te geri getirilip adet+tutar düzenlemeli hale getirildi** (aşağıdaki maddeye bkz.).
  - **Not:** Sipariş'te satır iskonto **tutarı** yalnızca detay panelinde olduğundan, gate sonrası normal satırlarda gizli kalır (Teklif ile aynı davranış).
- **Sipariş ekranı mockup'a uyarlandı** (`SalesOrderWorkspace.tsx`, mockup `asset_07 = SiparisScreen` bundle'dan çözülerek):
  - **Başlık kartı** dikey bölümlerden Teklif'teki **4-kolon field-grid**'e çevrildi (`grid grid-cols-2 ... lg:grid-cols-4` + `contents` sarmalayıcılar + `col-span`; `qSep` ayraçları kaldırıldı).
  - Sağ sticky kolona **Akış durumu** kartı: teslimat/fatura ilerleme % bar'ları + teslim/faturalanan adetleri (`orderFlowProgress` memo; yalnız akış varken görünür).
  - ~~Kalem tablosu altına İhtiyaç planı kartı (`productionPurchasePlan` memo)~~ → **SONRADAN KALDIRILDI**, yerine gerçek plan accordion'u kondu (aşağıdaki maddeye bkz.).
  - Kaynak teklif kartı + 2-kolon `minmax(0,1fr)_340px` layout + PartnerInsightCard + Toplam kartı zaten mevcuttu, korundu.
  - **Mockup decode tekniği:** tek-dosya HTML'de kaynak `<script type="__bundler/manifest">` JSON'unda her dosya `gzip+base64`; Node `zlib.gunzipSync` ile çözülür. Asset'ler `/* RUN ERP — <Ekran> */` yorumu ile tanımlı.
  - **Kalem tablosu Teklif ile birebir:** kolonlar `# · Malzeme · Miktar · Birim · Birim fiyat · İskonto · KDV · Satır toplam`; **satır toplamı net (KDV hariç)**. Kullanıcı kararıyla Tür / ÖTV% / Sip.Mik / Teslim / Faturalanan / Açık kolonları kaldırıldı (bilgi sağdaki Akış durumu kartında + satır detay panelinde). İade modunda Kaynak/Ftr/İade/Kalan kolonları korunur. Miktar input + handler (`updateReturnPackageRootQuantity`) korundu.
  - **Genel notlar adres yanına alındı** (müşteri alt-grid'i 2-kolon: Müşteri | Kayıtlı adres seç, ardından Adres detayı | Genel notlar).
  - **Süreç akışı Teklif gibi:** `SalesWorkspaceFlowModalTrigger` sarmalayıcısı kaldırıldı; `SalesFlowLinks` üst şeritte yerinde-açık.
  - **Görüntüle (gözlük) + Değiştir (kalem) ikonları** topbar `utilityActions`'a eklendi (Eye→`?mode=view`, Pencil→`?editing=1`; `formLocked`/`orderEditableEligible` ile aktif/pasif); İhtiyaç planlaması butonu korundu.
- **Alt bileşen "Alt kalem adet/tutar düzenleme" BOM kutusu — ekran bazında ayrıştı:**
  - **Teklif & Sipariş** (malzeme listesi olan ekranlar): **düzenlenebilir kutu var** — kullanıcı alt bileşenleri görmek + **adet VE birim tutarı** düzenlemek istiyor. `bomComponentDraftsByLineKey` (`quantity` de string/editable), `loadBomForLine` draft doldurma, `updateBomComponentDraftField`/`blurBomComponentDraftField` (quantity|unit_price), `applyBomDraftToParentLine` (Σ adet×birim → üst kalem birim fiyatı). Kutu: BOM kodu + "Üst kalem fiyatına uygula" + tablo (Alt kalem · Adet[input] · Birim tutar[input] · Satır tutar). Yalnız `lineBom.status==='tree'` (aktif BOM) varken görünür; DYNAMIC/none/error mesajları da var. (Teklif'te disable=`dis`, Sipariş'te `rowDis`.)
  - **Teslimat / Fatura / Serbest:** kutu **kaldırıldı** (kullanıcı isteği — Teslimat belge tabanlı zaten gerçek bileşen satırlarını gösteriyor); detay paneli yalnızca malzeme bilgisi gösterir.
  - **Tarihçe:** Önce 5 ekrandan da kaldırılmıştı (yanlış kapsam); sonra Sipariş'e, ardından Teklif'e geri getirildi (adet+tutar düzenlemeli).
- **Kaydet doğrulamasında eksik alana oto-focus** (Teklif & Sipariş): zorunlu alan boşsa hata mesajıyla birlikte ilgili alan odaklanır/görünür yapılır.
  - Önceden var olan: şube/depo/müşteri (`branchSelectRef`/`warehouseSelectRef`/`partnerComboInputRef`).
  - Eklenen ref'ler: `deliveryPolicyRef` (İrsaliye politikası REQUIRED butonu — focus + `scrollIntoView`), `exchangeRateRef` (Kur input), `linesSectionRef` (kalemler kartı — "En az bir geçerli satır" hatasında `scrollIntoView`). Sipariş'te ayrıca `dueDateRef` (Termin).
  - **Sipariş** `saveOrder`: Termin, İrsaliye politikası, Kur, satır. **Teklif** `saveLocalQuote`: şube/depo/müşteri zaten; İrsaliye/Kur/satır doğrulaması yalnız `convertQuoteToOrder` (Siparişe aktar) içinde — focus oraya eklendi.
- **Sipariş — İhtiyaç planı accordion'u:** eski hatalı "tedarik tipine göre Üretim/Satınalma" iki-kolon paneli (procurement_type='both' satırı iki yerde çıkıyordu) kaldırıldı. Yerine **açılır/kapanır accordion**: açılınca `getSalesRequirementPlan(loadedOrderId)` ile sunucudaki gerçek plan lazy çekilip `lines_production` (üretim emirleri) + `lines_purchase` (satınalma talepleri) liste halinde, varsa `procurement_requisition_ids` link olarak gösterilir.
- **Sipariş malzeme hücresi Teklif ile birebir:** SH butonu → **büyüteç ikonu**; düz input → **3+ karakter live-search açılır liste** (`filterMaterialsByComboInput` + `MATERIAL_COMBO_MIN_CHARS`, `materialMenuOpenKey`). Kilitli/bileşen satırları **display kipinde** kod + Paket/Bileşen rozeti + ad gösterir; **bileşen satırlarına tüketim alt-metni** eklendi (`perUnit comp_birim / parent_birim × parent_qty`, ör. "1.5 mt / AD × 60"). `findMaterialByComboInput` importu kaldırıldı.
- **Teslimat ekranı mockup'a uyarlandı** (`SalesDeliveryWorkspace.tsx`, mockup `asset_05 = TeslimatScreen`):
  - Sayfa rotası ince sarmalayıcı: `app/(dashboard)/dashboard/sales/teslimat/page.tsx` → `SalesDeliveryWorkspace`.
  - **Belge akışı yerinde-açık:** `SalesFlowLinks` topbar'da (modal trigger kaldırıldı); Teklif/Sipariş pattern'i.
  - Layout **2-kolon sticky sağ (340px):** `PartnerInsightCard` + `SummaryCard` (`SEVKİYAT ÖZETİ`, `ARAÇ / SÜRÜCÜ` — tahmini varış dahil).
  - Yerel stil sabitleri: `qField, qLabel, qCard, qCardHead, qCardHeadTitle, qCardSub`.
  - Sol kolon kartları: **Sipariş seçimi** (yeni irsaliye), **Sevkiyat başlığı** (4-kolon field-grid), **Sevkiyat detayı** (taşıma kartları + lojistik + **Tahmini varış**), **İrsaliye kalemleri**.
  - Kalem tablosu kolonları: `# · Malzeme · Birim · Sip. miktar · Önc. teslim · Bu sevkiyat · Kalan`; teslim/faturalanan bilgisi satır tooltip + genişletilmiş detay panelinde korunur.
  - Footer metrikleri: Toplam satır / birim / paket / ağırlık·hacim + Yeni teslimat + Teslimatı kaydet.
  - **Backend:** `estimated_arrival_at` teslimat başlığına eklendi (model, migration `20260523_02`, schema, service, API); create/patch/detail/list tipleri güncellendi.
  - Mevcut işlevler korundu: sipariş seçimi, kayıtlı irsaliye view/edit, iade teslimat, stok hareketi, fatura bağlantısı, paket/BOM bilgi detay paneli (düzenlenebilir BOM kutusu yok), satır PATCH.
  - **GÖRSEL REVİZYON (2026-05-24) — mockup `asset_05` ile birebir hizalama (kullanıcı "html ile birebir" istedi):**
    - **"Önc. teslim" sütunu** yanlışlıkla `detail.due_date` (termin) gösteriyordu → `prev_delivered` (bu sevkiyattan önce teslim edilen miktar). Kayıtlı/edit görünümde `delivered_quantity` bu belgeyi içerdiğinden belge miktarı düşülür; >0 koyu, 0 soluk.
    - **Sevkiyat detayı kartı:** büyük "Taşıma yöntemi" seçim kartları (3 buton) kaldırıldı → mockup'taki **4-kolon field-grid** (`Sevkiyat şekli` [select] · Araç plakası · Araç tipi · Sürücü · Sürücü telefon · Paket sayısı [adet] · Brüt ağırlık [kg] · Hacim [m³] · Tahmini varış). Suffix'ler mockup gibi input içinde sağda. `Truck`/transport-cards kaldırıldı.
    - **Sevkiyat başlığı:** alt başlık eklendi ("İrsaliye genel bilgileri ve teslim adresi"); başlıktaki "İrsaliye yazdır" butonu kaldırıldı (yazdırma footer'da); "Sevk tarihi *".
    - **İrsaliye kalemleri başlığı:** Kısmi/Tam toggle kaldırıldı → mockup sayaç metni (`{n} kalem · {p} paket · sipariş satırlarından seçildi`) + "Paketleri aç/kapat" toplu toggle (`toggleAllPackages`). `deliveryMode` state'i kaldırıldı.
    - **Kalem satırları:** paket-kök → mono kod + "Paket" rozeti (Package ikonu); bileşen → girinti + SVG bağlayıcı + "bileşen" etiketi; "Bu sevkiyat" inputu mockup primary stili (1.5px primary kenarlık + primary-soft zemin, mono, sağ hizalı); "Kalan" 0 ise yeşil + "tamamlandı" etiketi.
    - **Kalem kartı footer'ı:** "Tüm kalan miktarları getir" (fillAllOpen) + klavye ipucu.
    - **Backend:** mockup'taki tüm teslimat alanları (reference_no, transport_method, driver_name/phone, vehicle_plate/type, package_count, gross_weight_kg, volume_m3, estimated_arrival_at) zaten modelde/şemada/serviste mevcut — **ek backend alanı gerekmedi**.
- **Fatura ekranları mockup'a uyarlandı** (`SalesInvoiceWorkspace.tsx`, `StandaloneSalesInvoiceWorkspace.tsx`, mockup `asset_11 = FaturaScreen`):
  - Sayfa rotaları ince sarmalayıcı: `fatura/page.tsx` → `SalesInvoiceWorkspace`, `fatura/serbest/page.tsx` → `StandaloneSalesInvoiceWorkspace`.
  - **Belge akışı yerinde-açık:** `SalesFlowLinks` topbar'da (modal trigger kaldırıldı).
  - Layout **2-kolon sticky sağ (340px):** `PartnerInsightCard` + `SummaryCard` (`FATURA ÖZETİ`, `ÖDEME / E-FATURA`; iade modunda `İADE ÖZETİ`).
  - Yerel stil sabitleri: `qField, qLabel, qCard, qCardHead, qCardHeadTitle, qCardSub`.
  - **Siparişli/iade fatura** sol kolon: Belge seçimi, Kaynak fatura (iade), Fatura başlığı, Adresler, e-Fatura durumu, İrsaliye bağlantısı, Fatura kalemleri.
  - **Serbest fatura** sol kolon: Cari/serbest fatura, Fatura başlığı, Adresler, e-Fatura durumu, Fatura kalemleri.
  - Kalem tabloları mockup kolonları: `# · Malzeme · Birim · Miktar · Birim fiyat · İskonto · KDV · Satır toplam`; Sip/Tes/Fat/Açık/ÖTV/döviz bilgisi satır tooltip + detay panelinde korunur.
  - Mevcut işlevler korundu: satış/iade/serbest akışları, çoklu sipariş, irsaliye tavanları, kaynak faturadan iade, e-Fatura lock, taslak/onay, paket/BOM bilgi detay paneli.
  - **GÖRSEL REVİZYON (2026-05-24) — mockup `asset_11` ile tam yapısal eşleme (kullanıcı isteği):**
    - **Sağ kolon** mockup'a getirildi: `FATURA ÖZETİ`→**`TOPLAM`** (Brüt / Satır iskontosu / Ara toplam / [ÖTV] / KDV / GENEL TOPLAM); `ÖDEME / E-FATURA`→**`VADE / TAHSİLAT`** (Vade tarihi / Vadeye kalan[hesaplanan] / Tahsil durumu / Bağlı çek-ödeme). `vadeyeKalanLabel` eklendi.
    - **e-Fatura durum kartı** sol kolondan **sağ kolona** taşındı, mockup stili (GÖNDERİLDİ başlık + Tür/UUID/Gönderim/Yanıt kodu + "e-Fatura PDF görüntüle"). Yalnız `savedInvoice` varken.
    - **Fatura başlığı** kartı mockup alan setine genişletildi (4-kolon): Fatura no(mono) · Fatura tarihi* · Vade tarihi · Para birimi(görünüm) · Sipariş no(görünüm) · Fatura tipi(görünüm: Standart/İade) · İrsaliye referansı · Stok çıkış deposu. Çoklu-siparişteki ayrı vade inputu kaldırıldı (başlıktaki Vade kullanılıyor).
    - **Kalem satırları** Teslimat ile aynı mockup stiline getirildi (standart kip): mono kod + **Paket** rozeti / **bileşen** SVG bağlayıcı; ad alt satırda.
    - **Not:** Mockup'ta tek "Belge seçimi" kartı var; gerçek ekranda picker/iade/çoklu-sipariş işlevleri nedeniyle **Belge seçimi (picker) ayrı**, kapsamlı alanlar **Fatura başlığı**'nda, adresler **Adresler** kartında tutuldu (alan bütünlüğü tam; kart birleştirme yapılmadı).
    - **Serbest fatura** (`StandaloneSalesInvoiceWorkspace`): sağ kolon aynı şekilde `TOPLAM` + `VADE / TAHSİLAT`'a getirildi; kalem kolonları zaten mockup ile birebirdi.
    - **Backend:** tüm fatura alanları (due_date, invoice_kind, e_invoice_*, linked_deliveries, adres snapshot'ları) zaten mevcut — **ek backend alanı gerekmedi**.

## SATIŞ SÜRECİ — REVİZYON ÖZETİ (2026-05-25, konsolide)
> Aşağıdaki tur-tur kayıtların **son/güncel durum** özeti. Detay ve dosya/satır referansları ilgili turlarda.

**Belge akışı şeridi (tüm satış ekranları — `SalesFlowLinks`)**
- Renk semantiği: **yeşil** = yaratılmış belge (tıkla→görüntüle), **mavi** = üzerinde olunan belge, **renksiz** = bir sonraki (tıkla→oluştur), **gri** = erişilemez.
- **Satış iadesi** adımı yalnız **Fatura** ekranında ve **kayıtlı (numaralı) fatura** üzerinde + belge iade faturası değilken aktif; Teklif/Sipariş/Teslimat'ta pasif.
- **Doğrudan fatura** (irsaliyesiz, `delivery_note_policy != REQUIRED`) belgelerde **Teslimat** adımı pasif (gerçek teslimat yoksa).

**Liste ekranları & navigasyon**
- Tüm "… listesine dön" butonları **koşulsuz** ilgili listeye gider (returnTo'ya değil): Sipariş→siparis-listesi, Teslimat→teslimat-listesi, Fatura/Serbest→fatura-listesi, Teklif→teklif-listesi.
- Liste "İade faturası" hızlı eylemi → `/dashboard/sales/fatura?entry=credit` (iade yönetimi değil, doğrudan iade faturası kesme ekranı).

**Fatura listesi (`SalesInvoiceListScreen`)**
- `isCredit` artık `CREDIT_NOTE`'u tanıyor (eskiden `=== 'CREDIT'` ile hiç eşleşmiyordu) → İade sekmesi/KPI doğru.
- **DURUM = tek durum:** Kayıtlı / İade faturası / Kısmi iade / Tam iade (+ Taslak/İptal).
- **İade Faturası kolonu:** iade edilen standart faturayı iade eden kredi notunun belge no'su.
- FATURA NO hücresi sade (tür rozeti + kaynak ref kaldırıldı).

**Order-bazlı fatura ekranı (`SalesInvoiceWorkspace`)**
- **Birim fiyat düzenlenebilir** (normal tablo, paket-kök/iade/görüntüleme hariç); backend `SalesInvoiceLineInput.unit_price` override (verilmezse sipariş fiyatı).
- **Paket-kök satır toplamı** bileşenlerden hesaplanıp gösterilir (eski "Alt satırlar" yerine).
- Kalem satır toplamı **KDV hariç (net)**.
- Topbar: **gözlük/kalem** (görüntüle/değiştir) — kalem yalnız e-fatura gönderilmemiş **ve** iade faturası değilse aktif. **Ekranı temizle** yalnız yeni fatura kipinde. **Serbest satış** butonu kaldırıldı. **e-Fatura gönder** footer'da. Footer "Değiştir" kaldırıldı.

**Serbest fatura ekranı (`StandaloneSalesInvoiceWorkspace`)**
- Müşteri seçimi sipariş ekranı kalıbında (`PartnerQuickPickTable` + SH `PartnerPickModal`).
- "Taslak kaydedildi" popup butonları çalışır (stale closure + same-URL fix).
- Topbar: **gözlük/kalem** (previewMode). **e-Fatura gönder** footer'da. **Siparişli fatura** butonu kaldırıldı.
- **Siparişsiz iade faturası** (serbest fatura iadesi, `sales_order_id=null`) burada **salt-görüntüleme** açılır (eski dead-end hata kaldırıldı).

**Teklif/Sipariş kalem tablosu**
- Miktar & birim fiyat virgül sonrası **2 hane** (yükleme + blur + snapshot normalize; PACKAGE_COMPONENT hassasiyeti korunur).

## BİRİM FİYAT DÜZENLENEBİLİR + SERBEST FATURA POPUP/MÜŞTERİ (2026-05-25, altıncı tur)
Kullanıcı: (1) order-bazlı fatura ekranında birim fiyat düzenlenebilsin; (2) serbest fatura "Taslak kaydedildi" popup butonları çalışmıyor; (3) serbest fatura müşteri seçimi sipariş ekranı gibi (konum + search-help) olsun.
- **Birim fiyat override (order-bazlı `SalesInvoiceWorkspace`)** — backend + frontend:
  - **Backend:** `SalesInvoiceLineInput`'e `unit_price: Decimal | None = Field(default=None, ge=0)` eklendi. `sales_invoice_service.create_sales_invoice` döngüsünde `eff_unit_price = li.unit_price if li.unit_price is not None else ol.unit_price` → voucher breakdown, `SalesInvoiceLine.unit_price` ve fiyat olayında kullanılıyor (verilmezse sipariş fiyatı). Diğer akışlar (kredi/iade, standalone) dokunulmadı.
  - **Frontend:** `salesApi.SalesInvoiceLineInput`'e `unit_price?: number | null`. Yeni `unitPriceByLine` state + `lineUnitPrice(ln)` (override ?? sipariş fiyatı) + `setLineUnitPrice`. Normal fatura tablosunda birim fiyat hücresi **input** oldu (`!invoiceViewMode && !isPkgRoot && !returnOrderLockedCredit`; blur'da gruplandırmasız 2 ondalık). `lineUnitPrice` `totals`, `packageRootMoneyById` ve per-row `unitPrice`'a bağlandı; `linesForSubmit` override'ı gönderiyor. Görüntülemede yükleme akışı `unitPriceByLine`'ı kayıtlı fatura satırlarından dolduruyor (override edilmiş fiyat görünür). Reset noktalarında (4 yer) `setUnitPriceByLine({})`.
- **Serbest fatura popup (`StandaloneSalesInvoiceWorkspace`):** "Taslak kaydedildi" popup'ında "Taslağı aç" aynı URL'e gittiği için no-op'tu, "Onayla" ise stale `savedId=null` closure'ı ile "Önce taslak kaydedin" hatası veriyordu. Düzeltme: `onPost(idArg?)` opsiyonel id alır; popup "Onayla" `inv.id` geçer + popup'ı kapatır; "Taslağı aç" popup'ı kapatır (taslak zaten yüklü). Popup "Fatura listesi" linkleri `teklif-listesi?tab=invoice`→`fatura-listesi`.
- **Serbest fatura müşteri seçimi** sipariş ekranı kalıbına getirildi: `PartnerQuickPickTable` açılır liste + **SH gelişmiş arama** (`PartnerPickModal`, `partnerAdvPickOpen`) + `partnerQuickFilterRows`/`cariPartnerQuerySuffix` + "Listeyi genişlet" (`PARTNER_QUICK_INITIAL_LIMIT/STEP`). `branches=[]`, `currentBranchId=""` (serbestte şube yok). Konum aynı (ilk kart "Cari").
- **Ek liste-link düzeltmeleri:** Sipariş ekranı footer + sil-popup "Sipariş listesi" `teklif-listesi?tab=order`→`siparis-listesi`.
- **Fatura topbar gözlük/kalem toggle (ek istek):** `SalesInvoiceWorkspace` topbar `utilityActions`'a teklif/sipariş gibi **Eye (Görüntüle, aktif)** + **Pencil (Değiştir)** ikonları eklendi; yalnız kayıtlı fatura görüntülenirken (`invoiceViewMode && savedInvoice`). Pencil yalnız **iade edilmemiş** (`!savedStandardInvoiceReturnLocksEditDelete`) **ve e-fatura gönderilmemiş** (`!savedInvoiceEInvoiceLocked`) ise aktif → mevcut `leaveInvoiceViewHref` (siparişi yeniden faturalama) akışına gider; kilitliyse pasif/gri (tooltip sebep). Footer'daki mevcut "Değiştir" linki korundu.
- **Fatura listesinde iade akışı takibi (ek istek + revizyon):** `SalesInvoiceListScreen`.
  - **Kök fix:** `isCredit` `=== 'CREDIT'` kontrol ediyordu, backend `'CREDIT_NOTE'` döndürüyor → hiç eşleşmiyor, iade faturaları "Standart" görünüp İade sekmesi/KPI hep 0'dı. `startsWith('CREDIT')` yapıldı.
  - **DURUM = TEK durum** (`rowStatusMeta`): **İade faturası** (CREDIT_NOTE) · **Tam iade** (standart POSTED + return_coverage FULL) · **Kısmi iade** (PARTIAL) · **Kayıtlı** (POSTED) · Taslak/İptal. (İlk denemede DURUM'a çift pill + "↩ İade faturası" alt-metni eklenmişti; kullanıcı "iki durum yazma, görünümü bozma" deyince tek pill'e indirildi.)
  - **Yeni "İade Faturası" kolonu** (e-Fatura ile Durum arası): standart faturayı iade eden kredi notu/notlarının **belge no'su** (`creditsBySourceId`: kredi notu `source_invoice_id` → kaynak fatura id). Yoksa "—".
  - **FATURA NO hücresi sadeleşti (son revizyon):** kullanıcı isteğiyle "İade faturası/Standart" tür rozeti + "↩ kaynak no" referansı kaldırıldı (artık tür bilgisi DURUM'da, iade no'su ayrı kolonda). Hücre yalnız belge no gösterir; kolon başlığı "Fatura No / Tür" → **"Fatura No"**; kullanılmayan `credit` değişkeni temizlendi.
  - Tüm veri (`invoice_kind`, `return_coverage`, `source_invoice_id`, `source_invoice_document_no`) listede zaten serileşiyor — ek backend gerekmedi.
- **Serbest fatura iadesi dead-end fix (ek istek):** Liste "İade faturası" → `/dashboard/sales/fatura?entry=credit`; serbest fatura kaynak seçilince `directReturnInvoiceMode` ile iade faturası kesilir (oluşturma zaten çalışıyordu). Sorun: serbest faturanın iade faturasının `sales_order_id`'si **NULL** (backend `create_return_order_draft_from_invoice` serbest faturada iade *siparişi* açmayı reddeder, 537-541) → order-bazlı ekran siparişsiz kredi notunu **serbest'e** yönlendiriyor → serbest ekran CREDIT_NOTE'u **reddedip** boş form+hata veriyordu. **Fix (`StandaloneSalesInvoiceWorkspace`):** load akışındaki CREDIT_NOTE reddi kaldırıldı → siparişsiz iade faturası serbest'te **salt-görüntüleme** açılır; `editableEligible`'a `!loadedIsCreditNote` (kredi notu düzenlenemez), footer Onayla/Taslağı sil kredi notunda pasif/gizli; eyebrow/title/flow "Serbest iade faturası". Sipariş-bağlı fatura reddi (`sales_order_id` varsa) korundu.
- **Order-bazlı fatura topbar/footer rötuş (ek istek):** `SalesInvoiceWorkspace`: (1) **"Ekranı temizle"** yalnız `!invoiceViewMode` (yeni fatura yaratılırken; görüntüleme/değiştirme kipinde gizli). (2) **"Serbest satış"** butonu topbar'dan kaldırıldı. (3) **e-Fatura gönder** topbar'dan **footer primary**'ye taşındı (tüm senaryolarda footer). (4) Footer'daki **"Değiştir"** linki kaldırıldı (`SALES_FOOTER_PRIMARY_LINK` importu da). (5) **Kalem (Değiştir) gate** yeni `invoiceEditableEligible` = `leaveInvoiceViewHref && !e-Fatura kilidi && !iade-faturası(CREDIT_NOTE) && !iade-ile-kilit`. Görüntüleme kipinde gözlük aktif + kalem (uygunsa) link/değilse gri. Topbar'daki çift-ayraç düzeltildi.
- **Serbest fatura topbar düzeni (ek istek):** `StandaloneSalesInvoiceWorkspace` topbar'a **gözlük/kalem** eklendi (yeni `previewMode` state; `canEdit = editableEligible && !previewMode`, `editableEligible = !readOnly && !e-Fatura kilidi`). Gözlük→`previewMode=true` (salt-görüntüleme), `!canEdit` iken aktif; Kalem→`previewMode=false`, yalnız `editableEligible` iken tıklanabilir (posted/e-fatura'da gri/pasif). **e-Fatura gönder** butonu topbar'dan **footer primary**'ye taşındı. **"Siparişli fatura"** butonu + `boundInvoiceHref` + kullanılmayan `next/link` importu kaldırıldı. Load akışında `setPreviewMode(false)`.
- `tsc --noEmit` (exit 0) + `eslint` temiz + backend `ast.parse` OK. Canlı test edilmedi — kullanıcı deploy edip kontrol edecek (backend de değişti → tam yığın build gerekir).
  - **NOT (kalan, ayrı iş):** Kokpit/hub/iade metriklerinde hâlâ `teklif-listesi?tab=...` linkleri var (`salesHubMetrics.ts`, `TeklifSiparisHubScreen.tsx`, `SalesReturnsScreen.tsx`, `SalesFlowStepsRow.tsx`) — bunlar ayrı bir temizlik turunda ilgili listelere yönlendirilebilir.

## TESLİMAT — Kaydet/Güncelle buton metni (2026-05-25)
`SalesDeliveryWorkspace.tsx` footer submit butonu: mevcut/kayıtlı bir irsaliye **düzenleniyorsa** (`isDeliveryLineEditMode` = `queryDeliveryId` + `mode=edit` + `recordCanEdit` + sipariş eşleşmesi → submit PATCH'liyor, satır 1234) **"Teslimatı güncelle"**; yeni irsaliyede (POST, satır 1291) **"Teslimatı kaydet"**. Buton metni gerçek aksiyonla (update/create) hizalandı. `tsc` + `eslint` temiz.

## FATURA YARAT EKRANI — 4 DÜZELTME (2026-05-25)
`SalesInvoiceWorkspace.tsx` (sipariş bazlı fatura) + `SalesInvoiceCreditDocumentPickerDialog.tsx`. `tsc` + her iki dosyada `eslint` temiz.
1. **Kalem satır toplamı KDV hariç (net):** standart tablo hücresi `fmt(total)` (=net+ÖTV+KDV) → `fmt(afterLineDiscount)` (net, iskonto sonrası, vergi öncesi — Teklif ile aynı). Yalnız normal fatura tablosu (`isReturnTableMode=false`); footer genel toplam KDV'li kalır.
2. **Belge seç — ön-seçim + mükerrer fix:** (a) `mergedDetail`'de dedup — birincil sipariş (`detail.id`) ve tekrar eden id'ler ek listeden çıkarıldı → satır mükerrerliği kökten önlendi. (b) Picker'a `initialSelectedOrders` prop'u: açılışta mevcut seçim (birincil + ek siparişler) **ön-seçili** gelir; kaldırılıp devam edilebilir; `onPickSalesOrders` zaten REPLACE ettiği için her onayda liste tam yeniden kurulur. (c) `confirmSelectedOrders` fetch listesinde olmayan ön-seçili siparişleri `initialSelectedOrders`'tan tamamlar (düşmeyi önler).
3. **Parçalı faturada mükerrer no fix:** Backend `_next_auto_document_no` yalnız `document_no` boşken sıradaki numarayı atıyor; doluysa aynen kullanıyor. Hata: kayıtlı fatura görünümünden (`documentNo`=eski no) yeni faturaya geçince state'te kalan no tekrar gönderiliyordu. Fix: `queryInvoiceId` truthy→falsy (görünüm→oluştur) geçiş effect'ine `setDocumentNo('')` eklendi → her yeni kaydet boş no gönderir → backend sıradaki numarayı atar. Manuel no girişi korunur (alan boş başlar).
4. **Miktarı 0 olan kalemleri gizle (parçalı):** `visibleRowsForInvoiceTable` normal-fatura dalına filtre: görüntülemede `thisQty>0`; düzenleme kipinde (`!invoiceViewMode`) `thisQty>0 || open>0` (faturalanacak açık miktarı olan 0-miktarlı kalemler "Değiştir"de görünür). Paket bileşenleri üst köke göre tutulur/gizlenir (`openQtyForInvoiceCapped`/`rootPackageOpenInvoicePkgUnits` inline; `lineOpenQty` memo'dan sonra tanımlı olduğu için).
- Kapsam: yalnız sipariş-bazlı `SalesInvoiceWorkspace` (Serbest/`Standalone` ve iade tabloları dokunulmadı). Tarayıcıda canlı test edilmedi (tam yığın+giriş gerekir) — kullanıcı deploy edip kontrol edecek.

## BELGE AKIŞI RENK SEMANTİĞİ + İADE KISITI + PAKET SATIR TOPLAMI (2026-05-25, beşinci tur)
Kullanıcı: (1) belge akışında yaratılan belgeler **yeşil**, üzerinde olunan **mavi**, bir sonraki **renksiz** (tıklanabilir) olsun; (2) satış iadesi **yalnız fatura ekranında ve fatura no dolu ise** seçilebilsin; (3) fatura ekranında **üst (paket) malzemelerde satır toplam** görünsün.
- **Akış renk semantiği** (`SalesFlowLinks.tsx` + `salesFlowNavClasses.ts`):
  - `SALES_FLOW_NAV_LINK_CLASS` (primary kenarlıklı beyaz) kaldırıldı; yerine **`CREATED`** (yeşil — emerald) ve **`NEXT`** (renksiz/nötr beyaz, tıklanabilir) eklendi. `CURRENT` (mavi) ve `DISABLED` (gri) korundu.
  - `SalesFlowNavMode` `href` varyantına `state?: 'created' | 'next'` eklendi; `renderStep` `state==='created'`→yeşil, aksi halde renksiz. Varsayılan (state'siz) = renksiz.
  - Her workspace akış kurgusu, belgenin var olup olmadığına göre `state` ile işaretlendi: Teklif/Sipariş/Teslimat/Fatura. Var olan belge (linkedQuote, loadedOrder, `latest_posted_invoice_id`, `orderFlowFirstDeliveryId`/`posted_delivery_count>0`, `firstDel`) → `created` (yeşil); var olmayan ama gidilebilir (oluştur) → `next` (renksiz). Erişilemeyen adımlar zaten `disabled` (gri).
- **Satış iadesi kısıtı** (Task 2): İade (credit) adımı **Teklif/Sipariş/Teslimat'ta disabled** yapıldı (title: "yalnızca fatura ekranından, kayıtlı fatura üzerinden"). **Fatura ekranında** (`SalesInvoiceWorkspace`) yalnızca `savedInvoice.document_no` dolu **ve** belge iade faturası değilken (`!invoiceIsCreditUi`) `next` (tıklanabilir); aksi halde disabled. Serbest fatura (`Standalone`) zaten disabled. Sipariş'teki kullanılmayan `standardPostedInvoiceIdForReturn` memo'su temizlendi.
- **Paket-kök satır toplamı** (Task 3, `SalesInvoiceWorkspace`): paket-kök satırlarda `qtyForMoney=0` olduğundan satır toplam yerine "Alt satırlar" yazıyordu. Yeni `packageRootMoneyById` memo'su her PACKAGE_ROOT için bileşenlerinin (`invoiceQtyMap` ile) tutarını toplar (`net`=KDV hariç, `total`=KDV dahil). Normal tabloda **net**, iade tablosunda **total** gösterilir (>0 ise tutar, değilse '—'); tutar varsa hücre kalın/renkli. Görüntü kipinde de `invoiceQtyMap` savedInvoice'tan beslendiği için paket toplamı görünür.
- **"Listeye dön" her zaman doğrudan ilgili listeye** (ek istek): Teslimat/Fatura/Serbest fatura geri butonu `returnTo || liste` idi → `returnTo` varsa **önceki sayfaya** gidiyordu. Üçü de **koşulsuz** sabit listeye çevrildi: Teslimat→`teslimat-listesi`, Fatura & Serbest→`fatura-listesi` (Sipariş→`siparis-listesi`, Teklif→`teklif-listesi` zaten sabitti). `returnTo` değişkeni akış linkleri/kayıt-sonrası yönlendirmede hâlâ kullanılıyor (unused değil). Fatura'da `backHref` ayrıca footer "Fatura listesi" linki + başarı modalı + kayıt sonrası `router.replace` için de kullanılıyor; hepsi artık listeye gider.
- **Doğrudan fatura → Teslimat adımı pasif** (ek istek): "Doğrudan fatura" (irsaliyesiz, `delivery_note_policy !== 'REQUIRED'`) ilişkili belgelerde akıştaki **Teslimat** adımı seçilemez olmalı. Fatura (`SalesInvoiceWorkspace`) ve Teklif (`SalesQuoteWorkspace`) teslimat adımı yeniden kurgulandı: teslimat **gerçekten varsa** (firstDel / `posted_delivery_count>0`) → yeşil (görüntüle); **REQUIRED ama yok** → renksiz (next, oluştur); **direkt fatura (NOT_USED) ve yok** → **disabled** ("Doğrudan fatura: teslimat kullanılmaz"). Sipariş ekranı `teslimatPolicyHookEligible` ile bunu zaten yapıyordu (NOT_USED'da pasif).
- `tsc --noEmit` + ilgili dosyalarda `eslint` temiz. Tarayıcıda canlı test edilmedi (tam yığın+giriş gerekir) — kullanıcı deploy edip kontrol edecek.

## MİKTAR/BİRİM FİYAT 2 ONDALIK + "LİSTEYE DÖN" ROTALARI (2026-05-25, dördüncü tur)
Kullanıcı: Teklif/Sipariş kalem tablosundaki miktar & birim fiyat çok karmaşık (çok ondalık) → virgül sonrası 2 hane yap; ayrıca Sipariş/Teslimat/Fatura ekranlarındaki "… listesine dön" butonu yanlışlıkla **teklif listesini** açıyor → doğru listelere yönlendir.
- **Miktar/birim fiyat 2 ondalık** (kalem tabloları):
  - **Sipariş yükleme** (`SalesOrderWorkspace.tsx` ~1139): backend'den ham geliyordu (`String(ln.quantity)` = "60.00000000", `unit_price.replace('.', ',')`); artık `formatDecimalInput(.., 2)` / `(.., 2, 2)`. **Asıl "karmaşık" görünümün kaynağı buydu.**
  - **Miktar blur** Sipariş (`commitReturnLineQuantityBlur`: 4× `formatDecimalInput(raw, 3)` + cap) ve Teklif (`SalesQuoteWorkspace.tsx` kalem blur) **3→2** ondalığa indirildi. Birim fiyat zaten `(2,2)` idi.
  - **Snapshot yükleme** (`quoteSnapshotApply.ts` — teklif yükleme + tekliften-sipariş): yeni `parseSnapshotNum`+`format2Decimals` ile miktar→`(max 2)`, birim fiyat→`(2,2)` normalize. **PACKAGE_COMPONENT satırları dokunulmadı** (BOM hassasiyeti korunur; bileşenler API payload'una gitmez).
- **"Listeye dön" rotaları düzeltildi** (hepsi `…/teklif-listesi?tab=…`'e gidiyordu):
  - Sipariş → `/dashboard/sales/siparis-listesi` (`SalesOrderWorkspace.tsx`).
  - Teslimat → `/dashboard/sales/teslimat-listesi` (`SalesDeliveryWorkspace.tsx` `backHref` fallback).
  - Fatura → `/dashboard/sales/fatura-listesi` (`SalesInvoiceWorkspace.tsx` + `StandaloneSalesInvoiceWorkspace.tsx` `backHref` fallback). `returnTo` query'si varsa o öncelikli kalır.
  - Not: liste ekranlarının sekmesi (`tab`) yerel `useState`, query param değil → eski `?tab=…` zaten işlevsizdi, kaldırıldı.
- `tsc --noEmit` + 6 dosyada `eslint` temiz. Tarayıcıda canlı test edilmedi (tam yığın+giriş gerekir) — kullanıcı deploy edip kontrol edecek.

## LİSTE EKRANLARINI BİRİNCİL HALE GETİRME (2026-05-25, üçüncü tur)
Kullanıcı: tüm süreçleri teklif kalıbına getir — yaratma ekranlarını sidebar'dan kaldır, liste ekranları birincil giriş olsun + adlandır; liste hızlı eylemlerini düzenle.
- **Sidebar (Satış) son hali = mockup SCREENS:** Satış Kokpiti · **Satış teklifleri** · **Satış Siparişi** · **Satış teslimat** · **Satış Faturası** · İade yönetimi · Belge akış raporu. Yaratma rotaları (`dashboard-sales-orders`/`-delivery`/`-invoice`/`-quote`) `section_root=None` (gizli, route'lar duruyor; listelerdeki "+ Yeni …" ile açılır). Liste id'leri yeniden adlandırıldı: order-list→"Satış Siparişi", delivery-list→"Satış teslimat", invoice-list→"Satış Faturası", quote-list→"Satış teklifleri" (py+JSON).
- **Sipariş listesi hızlı eylemler:** "+ Teslimat" ve "+ Fatura" kaldırıldı; **"İade siparişi"** (→ `/dashboard/sales/iade`, RotateCcw) eklendi. Kalan: +Yeni sipariş · İade siparişi · Satış kokpiti.
- **Teslimat listesi hızlı eylemler:** "+ Fatura" kaldırıldı. Kalan: +Yeni teslimat · Satış kokpiti.
- **Fatura listesi hızlı eylemler:** **"İade faturası"** (→ `/dashboard/sales/iade`, RotateCcw) Serbest fatura ile Satış kokpiti arasına eklendi. Sıra: +Yeni fatura · Serbest fatura · İade faturası · Satış kokpiti.
- Ekran başlıkları (h1 + toolbar) sidebar adlarıyla hizalandı. `tsc` + `eslint` temiz. (Not: İade siparişi/faturası şimdilik İade yönetimi ekranını açar; özel "yeni iade" akışı sonra.)
- **Sidebar ikonları ayrıştırıldı (2026-05-25):** 4 liste girişi de aynı `list-ordered` idi → süreç ikonları verildi: Satış teklifleri=`file-text`, Satış Siparişi=`shopping-cart`, Satış teslimat=`truck`, Satış Faturası=`receipt` (py+JSON; hepsi `iconRegistry`'de kayıtlı). Grup ikon dizisi: trending-up · file-text · shopping-cart · truck · receipt · rotate-ccw · file-spreadsheet (7 farklı).

## LİSTE EKRANLARI (2026-05-25, ikinci tur)
Kullanıcı: Teklif listesinden "+ Sipariş" kaldır; teklif listesi adı **"Satış teklifleri"** olsun; sipariş listesi (yüklenmiyordu — sadece frontend redeploy gerekiyordu) teklif listesi ile aynı görünümde, base = html kokpit sipariş akış tablosu, hızlı eylemler kurgulu; teslimat & fatura için de sidebara liste ikonu + html teslimat/fatura ekranlarına göre liste tasarımı. "Geliştir, işlemlere sonra bakarız."
- **Satış teklifleri** (`SalesQuoteListScreen`): "+ Sipariş" hızlı eylemi kaldırıldı (ShoppingCart importu da); başlık/eyebrow/toolbar "Satış teklifleri". Sidebar label `dashboard-sales-quote-list` "Teklif listesi"→**"Satış teklifleri"** (py+JSON).
- **Sipariş listesi** (`SalesOrderListScreen`, `/dashboard/sales/siparis-listesi`): placeholder yerine tam ekran. Kokpit sipariş tablosu idiomu (Belge no/Tarih/Cari/Referans/Akış[5 nokta+meter]/İrsaliye/Fatura/Tutar/Durum) + 4 KPI (Toplam/Açık/Teslimat bekleyen/Fatura bekleyen) + hızlı eylemler (+Yeni sipariş, +Teslimat, +Fatura, Kokpit) + sekmeler (Tümü/Açık/Teslimat bekleyen/Fatura bekleyen/Taslak). Veri: `listSalesOrdersFlowSummary` + `getPartners`. Satır → `/dashboard/sales/siparis?id=…`.
- **Teslimat listesi** (`SalesDeliveryListScreen`, `/dashboard/sales/teslimat-listesi`): kolonlar İrsaliye no / Sipariş-Müşteri / Tarih(+tah. varış) / Kalem(+miktar) / Taşıma(yöntem+plaka+sürücü) / Açık fatura(miktar) / Durum. KPI: Toplam/Kayıtlı/Faturalanmamış/Taslak. Sekme: Tümü/Kayıtlı/Taslak/Faturalanmamış. Veri: `listSalesDeliveries`. Satır → `teslimat?orderId=…&deliveryId=…`.
- **Fatura listesi** (`SalesInvoiceListScreen`, `/dashboard/sales/fatura-listesi`): kolonlar Fatura no/Tür(Standart/İade) / Sipariş / Cari / Tarih(+vade) / Tutar / e-Fatura(durum pill) / Durum. KPI: Toplam(+tutar)/Kayıtlı/e-Fatura gönderilen/İade faturaları. Sekme: Tümü/Kayıtlı/Taslak/İade. Veri: `listSalesInvoices`. Satır → `fatura?invoiceId=…`.
- **Sidebar:** `dashboard-sales-delivery-list` ("Teslimat listesi", order 64, Teslimat'ın ardında) + `dashboard-sales-invoice-list` ("Fatura listesi", order 65, Fatura'nın ardında) eklendi (py+JSON). Satış grubu sırası: Kokpit · Satış teklifleri · Sipariş · Sipariş listesi · Teslimat · Teslimat listesi · Fatura · Fatura listesi · İade · Belge akış raporu.
- 3 liste ekranı = `SalesQuoteListScreen` ile birebir kalıp (self-contained; ortak helper'lar tekrar — repo konvansiyonu). Satır aksiyonları (aç linki) var; gelişmiş işlemler sonraya bırakıldı. `tsc` + 7 dosyada `eslint` temiz.
- **Not:** "Sipariş listesi yüklenmiyor" sorunu route guard değildi (dashboard layout rota engellemiyor); placeholder route yeni eklendiği için **frontend redeploy** gerekiyordu. Tam ekran + redeploy ile çözülür.

## TEKLİF / SİPARİŞ AKIŞ YENİDEN YAPILANDIRMASI (2026-05-25)
Kullanıcı: "Teklif yaratma ekranını sidebardan kaldır; Teklif butonu listeyi açsın, teklif yaratma listeden açılsın; teklif ekranındaki sipariş oluşturma butonunu kaldır. Sipariş listesini de (teklif listesi gibi) yapacağız — şimdilik sidebara ekle."
- **Teklif (yaratma) sidebar'dan kaldırıldı:** `dashboard-sales-quote` (`/dashboard/sales/teklif`) `section_root` `/dashboard/sales`→`None` (route korunur; "Teklif listesi"ndeki "+ Yeni teklif"ten açılır). Sidebar'da artık tek teklif girişi **"Teklif listesi"** (liste ekranı).
- **Teklif ekranında "Sipariş oluştur" / "Siparişe aktar" kaldırıldı:** `SalesQuoteWorkspace.tsx`'te `convertQuoteToOrder` handler'ı (~140 satır), `convertingOrder` state'i, `canConvertToOrder`/`hasLinkedSalesOrder`/`showConvertToOrderButton` türev bool'ları, akış şeridindeki "Sipariş oluştur" buton dalı (artık disabled adım: "Sipariş, Sipariş listesi ekranından oluşturulur") ve kaydet-sonrası popup'taki "Siparişe aktar" aksiyonu silindi. Orphan importlar temizlendi (createSalesOrderFromQuote, buildSalesOrderFromQuotePayload, normalizeSalesCurrencyCode, reserveNextOrderNumber, getAxiosErrorMessage, AxiosError).
  - **DİKKAT (lint):** Bu temizlik, React Compiler'ın bileşeni tam analiz etmesini açtı; **önceden bail-out ile gizlenen 12 latent hata** yüzeye çıktı (11× `set-state-in-effect` + 1× `preserve-manual-memoization` = `lossRows` useMemo; hepsi DOKUNULMAYAN mevcut effect'ler). HEAD'de 0 error/1 warning idi. Çözüm: dosya başına `/* eslint-disable react-hooks/set-state-in-effect, react-hooks/preserve-manual-memoization */` + açıklama eklendi (davranış değişmedi). Kalıcı düzeltme ayrı görevde (effect'leri setState-in-effect'siz hale getir). `tsc --noEmit` + 4 dosyada `eslint` temiz.
- **Sipariş listesi (iskelet):** sidebar girişi `dashboard-sales-order-list` (`/dashboard/sales/siparis-listesi`, "Sipariş listesi", order 63 — Sipariş'in hemen ardında); route `siparis-listesi/page.tsx` şimdilik **placeholder** (page-banner + "hazırlanıyor" + hızlı linkler). Tam ekran (teklif listesi muadili) onay sonrası yapılacak → SIRADAKİ #10.

## SİPARİŞ NOTES TEMİZLİĞİ — ADRES/BAŞLIK/ÖZEL DURUM AYRI KOLONLAR (2026-05-25)
Kullanıcı: siparişte "Genel notlar" alanında teslimat adresi görünüyor (kayıtlı siparişi açınca). **Teşhis:** render bug'ı değil — sipariş modelinde adres/başlık/özel durum için kolon yoktu, kaydederken `notes`'a birleştiriliyordu (`SalesOrderWorkspace` ~1443), yüklemede `setNotes(o.notes)` blob'u olduğu gibi gösteriyordu. **Karar:** backend'e ayrı alanlar (kalıcı/temiz).
- **Backend:** `SalesOrderHeader` modeline `ship_to_address_snapshot`, `order_title`, `special_case_code`, `special_case_note` (hepsi nullable). Migration `20260525_01` (multi-tenant, ADD COLUMN IF NOT EXISTS). Şema: `SalesOrderCreate` + `SalesOrderHeaderResponse` (`SalesOrderUpdate`/`...FromQuote` miras). Servis create/update'te persist, detay response'unda döndür. (py_compile OK)
- **Frontend kaydet:** `SalesOrderWorkspace.saveOrder` artık adres/başlık/özel durumu `notes`'a BİRLEŞTİRMİYOR; ayrı alanlar olarak gönderiyor, `notes = saf kullanıcı notu`. `salesApi.SalesOrderCreatePayload`/`Response` + `buildSalesOrderFromQuotePayload`'a 4 alan eklendi.
- **Frontend yükle:** `applyOrderHeader` alanları dedicated kolonlardan yükler. **Geriye dönük:** dedicated alan boşsa (eski kayıt) `parseLegacyOrderNotes` (`utils/salesOrderLegacyNotes.ts`) ile notes blob'u ayrıştırılır → Genel notlar temiz görünür, adres/başlık/özel durum kendi alanına döner; re-save'de yeni biçime geçer, veri kaybı yok.
- **Not:** Eski kayıtlar için DB veri-migration yapılmadı (riskli); fallback ayrıştırma yükleme anında çalışır, re-save kalıcılaştırır. Sipariş listesi `orderDescriptionFromNotes` zaten temiz açıklama gösteriyor (yeni kayıtlarda notes zaten temiz → no-op).

## SİPARİŞ LİSTESİ — "REFERANS" KOLONU → "AÇIKLAMA" (2026-05-25)
Kullanıcı: sipariş listesinde teklif/referans alanı yerine **açıklama** gelsin; teklif→sipariş açıklama aktarımı olsun, siparişte revize edilebilsin. **Kararlar:** "Referans" kolonu → "Açıklama"; açıklama = siparişin mevcut **`notes` (Genel notlar)** alanı.
- **Zaten çalışıyor (değişiklik gerekmedi):** Teklif→sipariş açıklama aktarımı (`applyQuoteSnapshot` → `setNotes(s.notes)`), sipariş ekranında "Genel notlar" düzenlenebilir.
- **Backend:** `SalesOrderFlowSummaryItem` şemasına `notes: str | None` eklendi (`schemas/sales.py`); `sales_order_service.py` flow-summary kurulumuna `notes=header.notes`. (py_compile OK)
- **Frontend:** `salesApi.SalesOrderFlowSummaryItem`'a `notes?`. `SalesOrderListScreen`: "Referans" başlığı → **"Açıklama"**; hücre `reference_no` yerine `orderDescriptionFromNotes(r.notes)` (kaydederken `notes`'a eklenen "Teslimat adresi:/Başlık:/Özel durum:" bloklarını **görüntülemede ayıklar**, yalnız kullanıcı açıklamasını gösterir; truncate + title tooltip). Arama filtresine açıklama eklendi, placeholder "…açıklama ara".
- **Not:** Kaydetme mantığı (notes'a adres/başlık birleştirme, `SalesOrderWorkspace` ~1443-1450) **değiştirilmedi** (riskli); temizlik yalnız liste görüntüsünde. `quote_reference` (↩) Belge No alt-metninde + Akış "Teklif" noktası korundu (teklif bağlantısı görünür kalır).

## FATURA YERİNDE DÜZENLEME (REVİZYON) + SİLME POLİTİKASI (2026-05-25)
Kullanıcı: (1) sistem fatura revizyonuna izin vermiyor; iade siparişi/serbest faturasına girince kalem aktif gelmiyor; (2) satış faturası iade edilmemişse düzenlenebilir+silinebilir, silme ikonu footer'da olsun; (3) iade faturası yalnız e-Fatura gönderilmişse kilitli, e-faturasız iade faturaları düzenlenebilir+silinebilir.
**Kullanıcı kararları (AskUserQuestion):** Düzenleme modeli = **yerinde güncelleme (backend gerekir)**; tek sert kilit = **e-Fatura gönderilmiş VEYA standart faturaya iade kesilmiş** (iade faturaları yalnız e-Fatura ile kilitli).

**Faz 1 — TAMAM (silme + kilit politikası, doğrulandı tsc+eslint exit 0):**
- **Order-bazlı (`SalesInvoiceWorkspace`):** `canDeleteSavedInvoice` zaten doğru (e-Fatura veya return_coverage'lı standart → kilitli; iade faturası e-Fatura yoksa silinebilir). Silme ikonu (Trash2 "Sil") footer'da mevcut.
- **Standalone (`StandaloneSalesInvoiceWorkspace`):** footer silme yalnız taslaktaydı → `canDeleteInvoice` (e-Fatura yok + standart-iade-edilmiş değil → taslak/posted/iade dahil) ile genelleştirildi; `onDeleteDraft`→`onDeleteInvoice` (posted'ta stok+cari geri alma uyarısı); Trash2 "Sil" footer'da. `postedStandardSalesInvoiceReturnLocksMutation` import edildi.
- **Oluşturma akışı doğrulandı:** create'te satır input'ları zaten aktif (`disabled = lineDisabled || invoiceViewMode`); "kalem aktif gelmiyor" → kayıtlı belgeyi düzenleyememe (Faz 2).

**Faz 2 — Backend TAMAM (AST OK):** `sales_invoice_service.py`'ye atomik **replace** (tek transaction'da `delete_and_rollback` + mevcut create + **aynı belge no**): `_assert_invoice_replaceable` (e-Fatura / standart-iade-edilmiş kilidi), `replace_and_post` (order standart), `replace_standalone`, `replace_credit_note`. `sales_invoices.py`'ye 3 PUT endpoint: `/{id}/replace`, `/{id}/standalone/replace`, `/{id}/credit-note/replace`. `salesApi.ts`'ye `replaceSalesInvoice/replaceStandaloneSalesInvoice/replaceSalesCreditNote`. **Not:** atomik replace yeni invoice id üretir (rollback+recreate), belge no korunur; FE kayıt sonrası yeni id'ye yönlenir.

**Faz 2 — Frontend: Standalone (serbest) yerinde düzenleme TAMAM (tsc+eslint exit 0):**
- `StandaloneSalesInvoiceWorkspace`: yeni `reviseMode` state + `canRevisePosted` (posted standart serbest, e-Fatura yok, iade-edilmiş değil). Kalem (Pencil) posted'ta `reviseMode`'u açar → input'lar aktif (`canEdit` revise'i içerir); göz (Eye) revise'den çıkar. `onReplaceInvoice` → `replaceStandaloneSalesInvoice(savedId, payload)`, kayıt sonrası yeni id'ye yönlen + görüntüleme. Footer: revise'de submit "Değişiklikleri kaydet", "Onayla" gizli.

**Faz 2 — Frontend: KALAN (backend hazır):** Order-bazlı `SalesInvoiceWorkspace` yerinde düzenleme (satış faturası **ve** iade faturası):
- `invoiceEditMode` state + `formInputsLocked = invoiceViewMode && !invoiceEditMode`; ~7 input sitesinde (`invoiceViewMode` → `formInputsLocked`: 2768/2793 başlık, 3559/3739/3759/3866/3886 miktar) ve `isSubmitDisabled`'da düzenleme açılır.
- Kalem (Değiştir): `leaveInvoiceViewHref`'e gitmek yerine `setInvoiceEditMode(true)`; `invoiceEditableEligible`'dan `!isSavedCreditNote` kaldır (iade faturası e-Fatura yoksa düzenlenebilir).
- `onSubmit`: editMode+savedInvoice ise create yerine **replace**: standart → `replaceSalesInvoice(savedInvoice.id, postSalesInvoice-payload)`; iade (directReturn/return-order) → `replaceSalesCreditNote(savedInvoice.id, credit-payload)`. Kayıt sonrası yeni invoice id'ye yönlen.
- Riskli (4363 satır, karmaşık iade akışı) — view-mode'da `detail`/qtyByLine'ın payload'ı yeniden kurabildiği doğrulanmalı.

## REACT-HOOKS TEMİZLİĞİ — `SalesQuoteWorkspace.tsx` (2026-05-25, güvenli karma)
Kullanıcı kararı: "güvenli karma" — net türetilmiş-state'i gerçekten düzelt, meşru senkronizasyon effect'lerini gerekçeli SATIR-bazlı disable'a indir; dosya-başı geniş disable kalksın, risk minimum. (Davranış birebir korunur; `tsc --noEmit` + `eslint` exit 0.)
- **İncelenen ihlaller (dosya-başı disable kaldırılınca):** 11× `react-hooks/set-state-in-effect` (satır ~424/518/529/535/571/626/658/681/761/993/1408) + 1× `react-hooks/preserve-manual-memoization` (`lossRows` memo). Build zaten geniş disable ile temizdi; bu salt kod-kalitesi.
- **Gerçek düzeltme (1):** **Sayaç** (`partnerQuickVisibleCount` — arama metni değişince başa al). Effect yerine React'in dokümante ettiği **render-sırasında önceki-değer** kalıbı: yeni `prevPartnerQuery` state + `if (partnerQuery !== prevPartnerQuery) { setPrevPartnerQuery(...); setPartnerQuickVisibleCount(INITIAL) }` (bileşen gövdesi üst düzeyinde, hook içermez). Mount'ta no-op; flicker/cascading render yok. Effect tamamen silindi.
- **Neden diğerleri düzeltilmedi (gerekçeli satır-disable):** İnceleme sonucu **şube/depo/termin** "net türetilmiş" değil, **reaktif senkronizasyon** çıktı → davranış-koruyan biçimde türetilemiyor:
  - **Varsayılan şube (518):** branch select'in **boş seçeneği** var; kullanıcı boşa düşürünce effect varsayılanı geri yazıyor (async yüklenen `branches`'e bağlı).
  - **Varsayılan depo (529):** şube değişince + **geç gelen `warehouses` prop'u** geldiğinde o şubenin varsayılan deposunu seçer.
  - **Termin (681):** sipariş tarihi + cari vade gün sayısı; vade **async yüklenen `partnerDetail`**'den gelir, elle düzenleme (`dueDateManual`) korunur.
  - **Async-reset (424/535/571/626):** geçersiz girişte (boş cari/tarih/ref) async ile dolan akış/kur/cari/bakiye state'ini temizler — türetilemez.
  - **Döviz/kur senkronizasyonu (761):** TRY'de sıfırla, aksi halde async genel kuru otomatik uygula (manuel korunur).
  - **Yükleme (993):** id (URL) değişince yerel kayıttan teklif yükle / yeni taslağa sıfırla (dış veri → state).
  - **Paket-aç (1408):** yeni gelen paket köklerini varsayılan AÇIK işaretle (funct. updater ile birleştirme).
  - Her biri `// eslint-disable-next-line react-hooks/set-state-in-effect` (tek setState) veya `/* eslint-disable … */ … /* eslint-enable */` (çok setState'li reset cluster'ları) + **Türkçe gerekçe** ile işaretlendi.
- **`lossRows` memo:** React Compiler transform build'de **kapalı** (`next.config.ts`'de `experimental.reactCompiler` yok) → manuel `useMemo` gerçek memoization yapıyor (kaldırılırsa dialog prop'una her render yeni dizi kimliği gider). Memo **korundu** + `// eslint-disable-next-line react-hooks/preserve-manual-memoization` + gerekçe (compiler `filter`'ın dep dizisinden eleman alias'lamasını çözemiyor; çalışma zamanında doğru).
- **Kazanım:** Dosya-başı 2987-satırlık geniş disable kalktı → bundan sonra dosyanın **başka yerinde** oluşacak YENİ `set-state-in-effect` hatası eslint'e yakalanır; her bastırma artık gerekçeli ve lokal.
- Canlı test edilmedi (görünür değişiklik yok; tek davranış-etkili değişiklik sayaç ve birebir korunur). `tsc` + `eslint` temiz.

## SIRADAKİ
1. ~~**Sipariş**~~ — **TAMAM** (yukarı bkz.).
2. ~~**Fatura**~~ — **TAMAM**; ek olarak **2026-05-24 görsel revizyonu** ile mockup `asset_11`'e tam hizalama (sağ kolon TOPLAM + VADE/TAHSİLAT, e-Fatura kartı sağa, Fatura başlığı tam alan seti, kalem satırı stili) yapıldı + Serbest fatura sağ kolonu hizalandı (yukarı bkz.).
3. ~~**Teslimat**~~ — **TAMAM**; ek olarak **2026-05-24 görsel revizyonu** (Sevkiyat detayı 4-kolon grid, kalem satırı Paket/bileşen stili, Önc. teslim düzeltmesi) + **gözlük/kalem topbar ikonları** + **Sevkiyat notu, Teslim adresi yanında hizalı** (yukarı bkz.).
4. ~~Bileşen alt-metni "X / birim × adet"~~ — **TAMAM**.
5. (Opsiyonel — Fatura) Mockup'taki gibi tek **"Belge seçimi"** kartı: şu an picker/iade/çoklu-sipariş nedeniyle Belge seçimi (picker) + Fatura başlığı + Adresler üç ayrı kartta; istenirse tek kart altında toplanabilir.
6. (Opsiyonel — Fatura) **"Bağlı irsaliyeler"** listesi mockup'taki kamyon-ikonlu kart stiline getirilebilir (şu an sade liste).
7. (Opsiyonel) 13 önceden var olan backend test hatasını gider (bkz. aşağıda).
8. (Opsiyonel) Serbest'in arama yardımı (SH dialog) Teklif tarzı live-search'e geçirilebilir.
10. ~~**Sipariş / Teslimat / Fatura listesi tam ekranları**~~ — **TAMAM (2026-05-25)**: `SalesOrderListScreen` (placeholder→tam ekran), `SalesDeliveryListScreen`, `SalesInvoiceListScreen` yapıldı; sidebar'da listeler **birincil giriş** oldu (yaratma rotaları gizli; listeden "+ Yeni …" ile açılır), adlar **Satış teklifleri / Satış Siparişi / Satış teslimat / Satış Faturası**; hızlı eylemlere İade siparişi/faturası eklendi; süreç ikonları ayrıştırıldı. (Bkz. LİSTE EKRANLARI tur 2-3 + FATURA + TESLİMAT bölümleri.)
11. ~~**(TEMİZLİK) `SalesQuoteWorkspace.tsx` latent react-hooks hataları**~~ — **TAMAM (2026-05-25, güvenli karma)** (bkz. aşağıdaki bölüm). Dosya-başı geniş `eslint-disable` kaldırıldı; sayaç gerçek düzeltildi, meşru reaktif/async senkronizasyon effect'leri gerekçeli SATIR-bazlı disable'a indirildi, `lossRows` memo'su korunup tek-satır disable ile belgelendi.

9. **`screen-list.jsx` = "Teklif Listesi" ekranı — TAMAM (2026-05-25, tasarım dili):**
   - **Sidebar girişi:** `dashboard-sales-quote-list` rotası (`/dashboard/sales/teklif-listesi`) artık Satış grubunda görünür — `section_root` `None`→`/dashboard/sales`, label `"Belge Listesi"`→`"Teklif listesi"`, order 61 (Kokpit 60 ↔ Teklif 62 arası). Hem `navigation_catalog.py` hem `staticNavigationCatalog.generated.json` güncellendi (PY+JSON doğrulandı). Canlıda görünmesi için backend yeniden başlatma/deploy gerekir (katalog backend API'den geliyor).
   - **Yeni ekran:** `src/features/sales/components/SalesQuoteListScreen.tsx` — Satış Kokpiti (`SalesCockpitScreen`) idiomuyla birebir mockup tasarım dili: `page-banner` hero + 4'lü KPI grid (Toplam teklif / Açık / Kazanılan-dönüşen / Süresi geçen) + Hızlı eylemler paneli + tablo kartı (toolbar arama/süz/yenile · sekme Tümü/Açık/Kazanıldı/Kaybedildi/Süresi dolan · tablo · footer). Kolonlar: Teklif No(+ad+referans) · Tarih(+günc.) · Cari · Geçerlilik(`quoteValidityUi`: doldu/N gün/tarih) · Akış(4 nokta `getQuoteFlowDotStates`) · Kalem · Tutar(net+KDV `computeQuoteSnapshotTotals.grandIncVat`) · Durum(`StatusPill`+`QUOTE_STATUS_LABELS`) · aç (`/dashboard/sales/teklif?id=…` view/edit). Veri: yerel teklif index'i (`loadQuoteIndex`) + `getPartners`. `react-hooks/set-state-in-effect` kuralı için tüm setState async callback'lerde.
   - `teklif-listesi/page.tsx` artık `SalesQuoteListScreen` render ediyor (eski `TeklifSiparisHubScreen` import'tan çıktı ama dosya korunuyor — kullanıcı kararıyla sonra kaldırılacak). `tsc --noEmit` + `eslint` temiz.
   - **NOT (birebir):** `screen-list.jsx` kaynağına erişilemedi (claude.ai/design 403, bağlı tarayıcı yok, `sales/` klasörü diskte yok). Bu ekran **mockup tasarım dili + gerçek teklif verisi** ile kuruldu; spesifik kolon/KPI farkları için kullanıcının ekran görüntüsü/kaynağı ile ince ayar gerekebilir.

## DEPLOY & DOĞRULAMA (önemli)
- **Sadece frontend deploy:** `docker compose build frontend && docker compose up -d --no-deps frontend` → sonra `until healthy` bekle.
  - **`--no-deps` ŞART.** `--build frontend` (no-deps'siz) `depends_on` yüzünden backend'i yeniden başlatır; backend SIGTERM (143) alıp **"Created"** durumunda takılabilir → "docker hatası". Takılırsa: `docker compose up -d --remove-orphans`.
- Tam yığın: `docker compose up -d --build`.
- URL'ler: nginx **:8080**, frontend :3000, backend :8000. Test girişi: `claudeqa@gmail.com` / `Test1234!` (tenant JWT içinde).
- Her FE değişikliği sonrası: `cd ERP-Frontend && npx tsc --noEmit` + `npx eslint <dosya>`.
  - **Bilinen önceden var olan uyarı:** `convertQuoteToOrder` react-hooks/exhaustive-deps — göz ardı et.
- Backend testleri: `cd ERP-Backend/backend && python -m pytest tests -q -m "not integration"`.
  - **13 önceden var olan hata** (procurement/voucher/purchase-return — test-drift: `SimpleNamespace` mock'ları yeni servis alanlarını içermiyor, örn. `supplier_purchase_invoice_group_id`). Bu işle ilgisiz. `test_purchase_return_flow.py::_make_source_saf` kısmen düzeltildi; ~6 fixture'a yayılıyor.

## KULLANICI ÇALIŞMA BİÇİMİ
- Türkçe, hızlı iteratif geri bildirim, ekran görüntüsü paylaşır, **birebir** sadakat ister, docker'a deploy edip `:8080`'de tarayıcıda kontrol eder.
- İzin kipi: `.claude/settings.local.json` → `permissions.defaultMode: "auto"` (kritik/yıkıcı işlemler dışında onay sormaz).
