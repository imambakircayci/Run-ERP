# 02 · Malzeme, Reçete (BOM) & Stok

> **Malzeme**, aldığınız/sattığınız/ürettiğiniz her kalemin kartıdır: hammadde, yarı mamul, mamul, ticari mal ve hizmet. **Reçete (BOM)** bir mamulün hangi bileşenlerden üretildiğini; **Stok** ise her malzemenin depolardaki bakiyesini ve hareket geçmişini tutar. Bu üçü birlikte, tüm operasyonun (satınalma, üretim, satış) üzerine oturduğu ikinci ana veri katmanıdır — carilerden sonra ilk tanımlamanız gereken şey malzemelerinizdir.

İlgili menü: **Malzeme & BOM**. Malzeme listesi ekran yolu: `/dashboard/materials/liste`.

---

## Ne işe yarar?

Bu modül üç birbirine bağlı işi yürütür:

| Alt-modül | Ne demek | Nerede kullanılır |
|---|---|---|
| **Malzeme** | Alım/satım/üretim yapılan her kalemin ana verisi (kod, birim, fiyat, vergi, bayraklar) | Satınalma, satış, üretim, stok — her belge bir malzeme satırına dayanır |
| **Reçete (BOM)** | Bir mamulün bileşen listesi (ürün ağacı) | Üretim emri açılışında; dinamik paket satışında |
| **Stok** | Malzeme + depo bazlı bakiye ve hareket defteri | Tüm fiziksel giriş/çıkışlar (mal kabul, teslimat, üretim, transfer) buraya yazılır |

Her malzeme, tek bir **tür** (hammadde/yarı mamul/mamul/ticari mal/hizmet) ile açılır. Bu tür, malzemenin hangi süreçlerde kullanılabileceğini ve numara önekini belirler.

> **Önemli:** Malzeme **bakiyesi ve son alış maliyeti kartta elle tutulmaz** — bakiye stok hareketlerinden, ortalama maliyet ise mal kabullerden türetilir. Kart yalnızca "tanım"ı taşır; sayılar süreçten doğar.

---

## Ekranlar

| Ekran | Menü yolu | Ne için |
|---|---|---|
| Malzemeler | `/dashboard/materials/liste` | Tüm malzemeleri görme, arama, filtreleme |
| Malzeme Yarat | `/dashboard/materials/yeni` | 5 adımlı sihirbazla yeni malzeme kartı |
| Gruplar ve Birimler | `/dashboard/materials/gruplar` | Malzeme grupları, ölçü birimleri ve birim dönüşümleri |
| Depo yönetimi | `/dashboard/materials/depolar` | Depoların tanımı ve düzenlenmesi |
| Paket / Set malzeme | `/dashboard/materials/paketler` | Bileşenlerden oluşan paket/set kartları |
| Ürün ağacı (BOM) | `/dashboard/bom/liste` | Tanımlı reçetelerin listesi |
| Reçete Oluştur | `/dashboard/bom/yeni` | Yeni reçete (mamul + bileşenler) |
| Stok bakiyeleri | `/dashboard/stock/bakiyeler` | Eldeki / rezerve / kullanılabilir bakiye |
| Hareket listesi | `/dashboard/stock/hareketler` | Stok hareket defteri (kodlu) |
| Yeni hareket | `/dashboard/stock/hareket-yeni` | Manuel stok hareketi (giriş/çıkış/sayım/fire/transfer) |
| Depolar arası transfer | `/dashboard/stock/depo-transfer` | Bir depodan diğerine taşıma |
| Stok sıfırlama / sayım | `/dashboard/stock/sifirlama` | Bakiyeyi sıfıra çekme / sayım düzeltmesi |

---

## Malzeme listesi

Liste, tüm malzeme kartlarını tek yerde gösterir. Satırlarda malzeme numarası, ad, tür, temel birim ve durum görünür; arama kutusundan koda/ada göre süzebilirsiniz. Türe, tedarik tipine veya paket olup olmadığına göre de filtrelenebilir.

![Malzemeler listesi](screenshots/20-malzeme-liste.png)

> **ℹ️ Süreç notu — liste filtresiz gelir.** Malzeme listesi pasif veya bloklu malzemeleri de içerebilir; bunları belgeye eklemenizi engelleyen asıl kontrol, belge satırına eklerken devreye girer (aşağıya bkz. *Süreç kuralları*). Listede bir malzemeyi görmek, onun her belgeye eklenebileceği anlamına gelmez.

---

## Adım adım: Yeni malzeme nasıl açılır?

**Malzemeler → "Malzeme Yarat"** ile 5 adımlı sihirbaza girilir (`/dashboard/materials/yeni`). Adımlar: **Genel → Stok & Fiyat → Vergi & Muhasebe → Tedarikçi → Diğer**. İstediğiniz adıma üstteki adım çubuğundan atlayabilirsiniz; kayıt her adımdan yapılabilir.

![Malzeme Yarat (sihirbaz)](screenshots/21-malzeme-yeni.png)

**1) Genel**
- **Malzeme Türü** (zorunlu): Hammadde, Yarı mamul, Mamul, Ticari mal veya Hizmet. Seçtiğiniz tür, otomatik numara önekini belirler (aşağıdaki kutu).
- **Malzeme No** (zorunlu): Varsayılan olarak otomatik atanır. Elle girmek isterseniz *"Numarayı manuel gir"* kutusunu işaretleyin; karıştırma (öner) düğmesi türe uygun sıradaki numarayı getirir.
- **Tedarik Tipi** (zorunlu): Satınalma / Üretim / Her ikisi / Yok. Malzemenin nereden temin edildiğini söyler.
- **Malzeme Adı** (zorunlu): Kartın ana adı.
- **Kısa Ad, Malzeme Grubu, Marka, GTIN/Barkod, Açıklama**: opsiyonel tanım alanları.
- **Temel Birim** (zorunlu): Stok ve işlemlerde kullanılan ölçü birimi. Bu sürümde tek birim kullanılır — stok birimi de bu temel birimdir.
- **Şube Kapsamı**: "Tüm şubeler" açık gelir; kapatırsanız malzemenin geçerli olduğu şubeleri tek tek seçersiniz.
- **Varsayılan Depo** ve **ABC Sınıfı**: opsiyonel.

**2) Stok & Fiyat**
- **Alış / Satış Fiyatı** ve **Para Birimi** (TRY/USD/EUR).
- **Stok yönetimi** bayrakları: Stok yönetimi (hareketler bakiyeyi etkiler), Negatif stoğa izin, Parti (lot) takibi, Seri no takibi.
- **Seviye eşikleri**: Min / Kritik / Maks stok, Yeniden Sipariş Miktarı, Tedarik Süresi (gün).

**3) Vergi & Muhasebe**
- **KDV Oranı** (zorunlu; %0/1/10/20), opsiyonel Alış/Satış KDV, ÖTV (%), Tevkifat Kodu.
- **Muhasebe Hesap Kodu** ve **GTİP** (gümrük tarife no).

**4) Tedarikçi**
- Bu malzemeyi tedarik eden carileri (tedarikçi rollü) ekleyebilir, birini "birincil" yapabilirsiniz. Opsiyoneldir; eklenen tedarikçiler malzeme kaydıyla birlikte oluşturulur.

**5) Diğer**
- Fiziksel özellikler (ağırlık, hacim, ölçüler, paket tipi, koli içi adet) ve kalite/saklama bayrakları (kalite muayenesi, sertifika, tehlikeli madde, SKT/raf ömrü, menşe ülke, saklama koşulu).

Sağ üstteki **Kaydet** her adımdan çalışır. Doğrulama geçerse kart oluşur ve listeye yönlendirilirsiniz.

> **📌 Malzeme numarası kuralı.**
> Numarayı boş bırakırsanız sistem türe göre önekli, 6 haneli bir sıra numarası atar:
> `HM-` Hammadde, `YM-` Yarı mamul, `M-` Mamul, `TM-` Ticari mal, `H-` Hizmet (paket/set için `SP-`/`DP-`). Örn. ilk hammadde `HM-000001`. Elle girdiğiniz numara **benzersiz** olmalıdır; aynı numara ikinci kez kullanılamaz.

---

## Alan alan: zorunluluklar ve kurallar

Aşağıdakiler kayıtta doğrulanır:

- **Adı ve Temel Birim** olmadan kayıt yapılmaz (sihirbazın kesin engellediği iki alan bunlardır; Malzeme No boşsa otomatik üretilir).
- **Malzeme türü** şu beş değerden biri olmalı: *hammadde, yarı mamul, mamul, ticari mal, hizmet*. **Tedarik tipi** ise *satınalma, üretim, her ikisi, yok*.
- **Hizmet** türü seçilirse sistem stok takibini zorla kapatır: stok yönetimi, parti/seri takibi ve negatif stok kapanır, varsayılan depo atanmaz. Hizmet kalemleri stokta izlenmez.
- **KDV oranları** geçerli aralıkta olmalı; oran ve fiyat alanlarında çok büyük değerler (üst sınır aşımı) reddedilir.
- **Şube kapsamı**: "Tüm şubeler" işaretliyken ayrıca tek tek şube seçemezsiniz (ikisi birlikte gönderilemez).
- **Fiyat değişikliği fiyat geçmişine yazılır.** Kartta alış veya satış fiyatını değiştirdiğinizde bir fiyat geçmişi satırı oluşur; değer değişmediyse yazılmaz.
- **Silme yoktur.** Kullanmadığınız malzemeyi **pasif** (`is_active=false`) yaparsınız; kart ve geçmişi korunur, ama yeni belgeye eklenemez. Aynı şekilde gruplar ve birimler de silinmez, yalnızca pasifleştirilir.

---

## Gruplar, birimler ve birim dönüşümü

**Gruplar ve Birimler** (`/dashboard/materials/gruplar`) ekranından:

![Gruplar ve Birimler](screenshots/22-malzeme-gruplar.png)

- **Malzeme grupları**: Hiyerarşik olabilir (bir grubun alt grubu olabilir). Grup kodu benzersizdir, ad zorunludur.
- **Ölçü birimleri**: Kod (ör. `KG`, `M`, `LT`) benzersizdir. Yeni firma açıldığında 9 sistem birimi hazır gelir (ADET, KG, G, M, M², M³, LT, PK, KOLİ). **Sistem birimleri salt-okunurdur** — düzenlenemez ve aynı koddan yeni birim oluşturulamaz.
- **Birim dönüşümü**: İki birim arasında pay/payda oranı (ör. 1 KOLİ = 12 ADET) tanımlanabilir; global ya da malzemeye özel olabilir.

> **⚠️ Dikkat — birim dönüşümü otomatik uygulanmaz.** Birim dönüşüm tanımı bu sürümde saklanır ama süreçlerde **miktar otomatik dönüştürülmez**. Bir belgede farklı birim girerseniz sistem bunu kendiliğinden çevirmez. Pratik kural: bir malzemenin tüm hareketlerini **tek ve aynı birimle** girin. Ayrıca stok hareketinde kullanılan birim, o malzemenin bakiye birimiyle **birebir aynı** olmalıdır (aksi halde hareket reddedilir).

**Depo yönetimi** (`/dashboard/materials/depolar`) ile depoları tanımlarsınız. Merkez (varsayılan) depo sistem tarafından yönetilir; "MAIN" kodu ayrılmıştır ve varsayılan depo elle değiştirilemez.

![Depo yönetimi](screenshots/23-malzeme-depolar.png)

---

## Paket / Set malzeme

**Paket / Set malzeme** (`/dashboard/materials/paketler`), birden çok malzemeden oluşan satış paketleri içindir.

![Paket / Set malzeme](screenshots/24-malzeme-paketler.png)

İki tür vardır:
- **Statik paket (`SP-`)**: Paketin kendi stoğu tutulur; sabit bileşenli set.
- **Dinamik paket (`DP-`)**: Paketin kendi stoğu tutulmaz; satışta bileşenler reçeteden patlatılıp tek tek stoktan düşülür.

> **ℹ️ Süreç notu — dinamik paket stokta izlenmez.** `DYNAMIC` (dinamik) paket malzemeleri için doğrudan stok hareketi, transfer veya rezervasyon tutulmaz; bunlar reddedilir. Dinamik paketin bileşen listesi reçete (BOM) mantığıyla tanımlanır ve satışta "patlatılarak" bileşen stoklarından düşülür.

---

## Reçete (BOM — Ürün Ağacı)

Reçete, bir **mamulün** hangi **bileşenlerden** ve ne miktarda üretildiğini tanımlar. Tanımlı reçeteler **Ürün ağacı (BOM)** listesinde görünür (`/dashboard/bom/liste`).

![Ürün ağacı (BOM) listesi](screenshots/25-bom-liste.png)

### Reçete oluşturma

**Reçete Oluştur** (`/dashboard/bom/yeni`) ekranında:

![Reçete Oluştur](screenshots/26-bom-yeni.png)

1. **Üretim malzemesi** seçilir (yarı mamul veya mamul; üretim tedarikli, paket olmayan bir kalem). Seçim sonrası **reçete kodu** ve **adı** malzeme kartından otomatik türetilir (kod ör. `M-000001-R1`), **baz birim** de malzemenin temel biriminden gelir.
2. **Durum**: Yeni reçete varsayılan olarak **Aktif** açılır; isterseniz Taslak/Pasif seçebilirsiniz. **Versiyon** ve **Baz miktar** (reçetenin kaç birim mamul için tanımlandığı) girilir.
3. **Geçerlilik başlangıç/bitiş** ve **Revizyon notu** opsiyoneldir.
4. **Bileşenler** tablosuna satırlar eklenir: her satırda bileşen malzeme, **miktar**, **birim**, **fire %**, birim fiyat, kritik bayrağı ve not bulunur. Sağ panelde tahmini malzeme maliyeti (fire dahil) hesaplanır.
5. **Oluştur ve aç** ile kayıt yapılır; düzenleme ekranında ürün ağacı, stok kontrolü ve üretim sekmeleri açılır.

### Reçete kuralları

- **Bileşen mamul ile aynı olamaz**; aynı **satır numarası** iki kez kullanılamaz; miktar `> 0`, fire oranı `0–100` aralığında olmalıdır.
- **Döngü engeli**: Bir bileşen, mamule geri dönen bir zincir oluşturuyorsa (A→B, B→A gibi) reçete reddedilir. Bu kontrol hem kayıtta hem üretim patlatmasında çalışır.
- **Tek aktif reçete**: Bir mamulü etkinleştirdiğinizde, aynı mamulün diğer aktif reçeteleri otomatik pasifleşir. Üretim ve satış her zaman tek aktif reçeteyi kullanır.
- **Satır güncelleme tam-değişimlidir**: Bir reçeteyi düzenlerken satırları değiştirirseniz, tüm bileşen satırları silinip yeniden yazılır (kısmi satır güncellemesi yoktur).
- **Revizyon geçmişi**: Revizyon günlüğü sürüm numarası, not, kim ve ne zaman bilgisini tutar; ancak **eski bileşen/miktarların anlık görüntüsünü saklamaz** — geçmiş bir sürümün tam içeriği geri getirilemez.

> **ℹ️ Süreç notu — reçete üretim emrinde dondurulur (snapshot).** Bir üretim emri açıldığında, o anki aktif reçete emre **kopyalanır (snapshot)**. Reçeteyi sonradan değiştirseniz veya pasifleştirseniz **açık emir etkilenmez** — emir kendi dondurulmuş kopyasından çalışır. Yeni açılan emirler ise güncel reçeteyi alır. Bu, üretim ortasında maliyet/bileşen değişmesini önler.

> **⚠️ Dikkat — bileşende blok kapısı zayıftır.** Reçete başlığındaki **mamul** için pasif/bloklu kontrolü uygulanır, ancak **bileşen** satırlarına pasif veya üretime-kapalı bir malzemeyi eklemek her durumda engellenmeyebilir. Reçeteye bileşen eklerken malzemenin aktif ve uygun olduğunu kendiniz teyit edin.

---

## Stok bakiye & hareketleri

### Bakiyeler

**Stok bakiyeleri** (`/dashboard/stock/bakiyeler`), her malzeme+depo için üç sayı gösterir:

![Stok bakiyeleri](screenshots/27-stok-bakiyeler.png)

- **Eldeki (on hand)**: Fiziksel stok.
- **Rezerve**: Onaylı satış siparişlerince ayrılmış miktar.
- **Kullanılabilir**: `Eldeki − Rezerve` (türetilir, ayrı bir kolon değildir).

Bir malzemenin her depoda en fazla bir bakiye satırı olur. **Bakiye asla doğrudan yazılmaz** — her değişim önce bir hareket olarak basılır, ardından bakiye güncellenir.

### Hareket defteri

**Hareket listesi** (`/dashboard/stock/hareketler`), her giriş/çıkışı SAP tarzı 3 haneli **hareket kodu** ile gösterir. Kod, hareketin hangi süreçten geldiğini ve yönünü belirtir:

![Stok hareket listesi](screenshots/28-stok-hareketler.png)

| Kod | Yön | Kaynak | Olay |
|---|:---:|---|---|
| 101 / 102 | + / − | Satınalma | Mal kabul / iptali |
| 122 / 123 | − / + | Satınalma | İade / iade geri alma |
| 261 / 262 | − / + | Üretim | Bileşen tüketimi / iptal |
| 131 / 132 | + / − | Üretim | Mamul girişi / iptal |
| 601 / 602 | − / + | Satış | Teslimat çıkışı / iptali |
| 603 / 604 | + / − | Satış | Satış iadesi / iptali |
| 301 / 303 | − / + | Stok | Depolar arası transfer (çıkış / giriş) |
| 711 / 712 | − / + | Stok | Malzeme→malzeme transfer (aynı depo) |
| 501 / 502 | + / − | Stok (manuel) | Siparişsiz mal girişi / iptali |
| 561 / 562 | + / − | Stok (manuel) | Açılış/sayım (+) / sayım düzeltme (−) |
| 551 / 552 | − / + | Stok (manuel) | Hurda / fire çıkışı / iptali |
| 201 / 202 | − / + | Stok (manuel) | Maliyet merkezine çıkış / iptali |

### Yeni manuel hareket

**Yeni hareket** (`/dashboard/stock/hareket-yeni`) ekranı beş hareket türünü tek yerde toplar:

![Yeni stok hareketi](screenshots/29-stok-hareket-yeni.png)

| UI türü | Ne yapar | Arka plandaki kod |
|---|---|---|
| **Giriş** | Siparişsiz mal girişi (stok +) | 501 |
| **Çıkış** | Maliyet merkezine sarf/çıkış (stok −) | 201 |
| **Transfer** | Depolar arası taşıma | 301 + 303 |
| **Sayım / Düzeltme** | Fiili sayıma göre fark düzeltme | 561 (+) / 562 (−) |
| **Fire / Zayi** | Hurda, imha, kayıp (stok −) | 551 |

Aynı ekranda birden çok malzeme satırı ekleyip **tek seferde** kaydedebilirsiniz; işlem **ya tümü ya hiç** (all-or-nothing) uygulanır — bir satır reddedilirse hiçbiri yazılmaz.

> **⚠️ Dikkat — yalnızca belirli türler elle girilebilir.** Manuel hareket ekranı yalnızca *manuel* türleri kabul eder (501/502, 561/562, 551/552, 201/202). Satınalma mal girişi (101/102) yalnızca mal kabul belgesi üzerinden, depolar arası hareketler (301–304) yalnızca transfer akışıyla oluşturulur; bunlar manuel uçtan reddedilir. Böylece "stok ancak süreçten değişir" güvencesi korunur.

### Depolar arası transfer

**Depolar arası transfer** (`/dashboard/stock/depo-transfer`), bir depodan diğerine taşımadır. Çoklu depo modu açık olmalı; kaynak ve hedef farklı, her iki depo aktif olmalı. İşlem tek bir referansla **301 (çıkış) + 303 (giriş)** çift hareketi basar.

![Depolar arası transfer](screenshots/2a-stok-depo-transfer.png)

### Stok sıfırlama / sayım

**Stok sıfırlama** (`/dashboard/stock/sifirlama`), bir malzemenin eldeki stoğunu 562 hareketiyle sıfıra çeker (sayım/açılış düzeltmesi).

![Stok sıfırlama / sayım](screenshots/2b-stok-sifirlama.png)

> **⚠️ Dikkat — rezerveli stok sıfırlanamaz.** Malzemede açık rezerv (satış siparişince ayrılmış miktar) varsa sıfırlama reddedilir. Önce ilgili siparişleri teslim edin veya iptal edin; aksi halde "hayalet" rezervasyon oluşurdu.

---

## Süreç kuralları ve doğrulamalar

Bu bölüm teknik başvuru niteliğindedir; günlük operasyonu etkileyen davranışsal kuralları toplar.

- **Pasif/bloklu malzeme kapısı.** Bir malzeme pasif (`is_active=false`), kullanımdan kaldırılmış (`discontinuation_date` bugün veya geçmiş) ya da ilgili bağlamda bloklu (`sales_blocked`/`purchase_blocked`/`production_blocked`) ise, ilgili belge satırına **eklenmesi reddedilir** (400). Bu kapı satış siparişi, serbest satış faturası, satınalma talebi/siparişi/mal kabulü ve üretim/reçete satır-kabulünde çalışır. Ön yüz filtresini atlasanız bile arka uç tutar.
- **Mevcut belge istisnası.** Bir malzemeyi pasifleştirmek, o malzemenin **açık siparişini** engellemez — mevcut taahhüt teslim edilebilir; yalnızca **yeni** belgeye eklenmesi durur.
- **Negatif stok kapısı.** Bir çıkış hareketi eldeki stoğu eksiye düşürüyorsa ve malzemede "negatif stoğa izin" kapalıysa hareket reddedilir (409 "Yetersiz stok"). İzin açıksa stok eksiye düşebilir.
- **Birim = bakiye birimi.** Stok hareketinin birimi, o malzemenin depodaki bakiye birimiyle birebir aynı olmalıdır; farklı (ama eşdeğer) birim otomatik dönüştürülmez.
- **İptal hareketleri birebir eşleşir.** Bir hareketi iptal eden storno (102, 262, 132, 602 vb.) orijinal hareketin türü, malzemesi ve **miktarıyla** eşleşmelidir; aynı orijinal ikinci kez iptal edilemez. (Sayım 562 istisnadır — orijinalsiz de girilebilir.)
- **Reçete etkinliği üretimin ön koşuludur.** Üretim emri açmak için mamulün **aktif reçetesi** gerekir; yoksa emir açılmaz.

> **⚠️ Dikkat — birim çapraz-doğrulama her modülde aynı değil.** Satır biriminin malzemenin tanımlı birimlerinden biri olduğunu doğrulayan kontrol en sıkı **satış** tarafında uygulanır. Satınalma, üretim ve reçete satırlarında bu ek kontrol aynı katılıkta çalışmayabilir. Operasyonel kural: malzemeyi her belgede kendi temel/stok birimiyle işleyin.

---

## Diğer süreçlere etkisi

Malzeme, reçete ve stok, iş zincirinin merkezinde durur:

| Nereye | Nasıl |
|---|---|
| **Satınalma** | Yalnızca aktif ve satınalmaya-açık malzeme sipariş/mal kabule eklenir. Mal kabul stoğa **101 girişi** yazar ve ortalama alış maliyetini günceller. |
| **Üretim** | Emir açılışında aktif reçete **dondurulur (snapshot)**. Teyit, bileşenleri **261 (−)** ile düşer, mamulü **131 (+)** ile ekler. |
| **Satış** | Yalnızca aktif ve satışa-açık malzeme satılabilir; birim kontrolü burada en sıkıdır. Sipariş onayı stoğu **rezerve** eder; teslimat **601 (−)** çıkışı yazar. |
| **Stok defteri** | Tüm modüllerin fiziksel hareketleri buraya kodlu yazılır; bakiye her hareketle güncellenir, elle yazılmaz. |
| **Finans** | Malzeme kartındaki KDV/tevkifat oranları fatura hesaplamasına; fiyatlar teklif/sipariş satırlarına taşınır. |

---

## Sık karşılaşılan durumlar

- **"Malzeme adı zorunludur." / "Temel birim zorunludur.":** Genel adımındaki bu iki alanı doldurun; sihirbaz bunlar olmadan kaydetmez.
- **"… pasif (aktif değil); belgeye eklenemez.":** Malzeme pasifleştirilmiş. Kullanmak istiyorsanız düzenleme ekranından yeniden aktif edin.
- **"… satışa/satınalmaya/üretime kapalı; belgeye eklenemez.":** İlgili blok bayrağı açık. Kartı düzenleyip bloğu kaldırın.
- **"Yetersiz stok; negatif stok bu malzeme için kapalı." (409):** Çıkış/transfer eldeki stoğu aşıyor. Miktarı düşürün, önce giriş yapın veya (uygunsa) negatif stoğa izni açın.
- **"Stok sıfırlanamaz: … açık rezerv…" (409):** Malzemede rezerve miktar var; önce ilgili satış siparişlerini teslim edin veya iptal edin.
- **Manuel hareket ekranında 101 veya 301'i göremiyorum:** Bunlar manuel girilemez; mal kabul belgesi ve transfer akışı üzerinden oluşur.
- **Birim numarası/dönüşümü beklediğim gibi çevrilmiyor:** Birim dönüşümü otomatik uygulanmaz; malzemeyi tek birimle işleyin.
- **Reçeteyi değiştirdim ama açık üretim emri değişmedi:** Doğru davranış — emir kendi snapshot'ından çalışır; değişiklik yalnızca yeni emirlere yansır.
