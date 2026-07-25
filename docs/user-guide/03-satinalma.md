# 03 · Satınalma

> **Satınalma**, ihtiyacın belirlenmesinden malın depoya girişine ve tedarikçi borcunun finansa yazılmasına kadar tüm tedarik zincirini yönetir. Zincir tek yönde akar: **Talep → (onay) → Sipariş → Mal Kabul → Tedarikçi Faturası**, gerektiğinde **İade** ile geri döner. Her belge bir öncekinden bilgi taşır; mal kabul stoğu artırır ve maliyeti günceller, fatura ise cariye borç yazar.

İlgili menü: **Satınalma**. Hub yolu: `/dashboard/procurement` (doğrudan talep listesine yönlenir).

---

## Ne işe yarar?

Satınalma modülü üç ana belge tipini ve onları çevreleyen fatura/iade adımlarını tek zincirde birleştirir:

| Belge | Ne demek | Ne üretir |
|---|---|---|
| **Talep (SAT)** | Bir personelin/birimin “şu malzemeye ihtiyaç var” bildirimi | Onaylanınca siparişe hazır hâle gelir |
| **Sipariş (SAS)** | Tedarikçiye verilen resmi sipariş | Mal kabulün beslendiği açık sipariş |
| **Mal Kabul (MAK)** | Fiziksel mal girişi | **Stok 101 girişi + maliyet (MAP) güncellemesi** |
| **Tedarikçi Faturası (SAF)** | Gelen faturanın kaydı | **Finansta cari borç fişi** (tedarikçi alacaklanır) |
| **İade Faturası (SAFI)** | Faturalanmış mala karşı iade | Stok 122 çıkışı + ters cari fişi |

> **ℹ️ Süreç notu — zincir esnektir.** Talep zorunlu değildir; siparişi talebe bağlamadan da açabilirsiniz, mal kabulü siparişe bağlamadan da yapabilirsiniz (siparişsiz/talepsiz giriş). Zincirin tamamını kullanmak izlenebilirliği artırır ama sistem her adımı bağımsız da destekler.

Belge durumları ve tutarlar **elle yazılmaz, satırlardan türetilir**: siparişin “açık/kısmi/kapalı” durumu teslim edilen miktarlardan, cari bakiyesi finanstaki onaylı fişlerden hesaplanır.

---

## Ekranlar

| Ekran | Menü yolu | Ne için |
|---|---|---|
| Satınalma süreçleri (belge listesi) | `/dashboard/procurement` | Talep/sipariş/mal kabul/fatura/iade sekmeli liste + KPI kartları |
| Satınalma talepleri | `/dashboard/procurement/talepler` | Talep listesi, durum ve tarihe göre süzme |
| Yeni talep | `/dashboard/procurement/talep/yeni` | İhtiyaç talebi girişi |
| Satınalma siparişleri | `/dashboard/procurement/siparisler` | Sipariş listesi (açık/kapalı/iptal) |
| Yeni sipariş | `/dashboard/procurement/siparis` | Tedarikçiye sipariş girişi |
| Mal kabuller | `/dashboard/procurement/mal-kabuller` | Mal kabul belgeleri (stoğa girmiş/bekleyen/faturalı) |
| Yeni mal kabul | `/dashboard/procurement/mal-kabul/yeni` | Mal girişi + stok/maliyet güncelleme |
| Satınalma faturaları | `/dashboard/procurement/faturalar` | Tedarikçi alış faturası kayıtları |
| Yeni fatura | `/dashboard/procurement/fatura/yeni` | Mal kabule tedarikçi faturası bağlama |
| İade faturaları | `/dashboard/procurement/iadeler` | Satınalma iade kayıtları (SAFI) |
| e-Fatura eşleştirme | `/dashboard/procurement/e-fatura-eslestirme` | Gelen e-faturayı satınalma belgesiyle eşleme |
| Raporlar | `/dashboard/procurement/raporlar` | Trend, mutabakat, açık borç, tedarikçi ve malzeme analizleri |

![Satınalma süreçleri](screenshots/30-sa-surecler.png)

Üst şeritte belge türü sekmeleri (Talep · Sipariş · Mal kabul · Fatura · İade), her sekmede o türe özel KPI kartları, arama, durum çipleri ve tarih/tedarikçi filtresi bulunur.

---

## Süreç zinciri

Aşağıdaki adımlar tipik bir tedarik turunu belge belge anlatır. Her belge bir sonrakini nasıl beslediğini de gösterir.

### 1) Satınalma Talebi (SAT)

Talep, bir ihtiyacın kaydıdır: hangi malzeme, ne kadar, hangi şube/depo için. Talebi genellikle ihtiyacı olan birim açar.

![Satınalma talepleri](screenshots/31-sa-talepler.png)

**Yeni talep** ekranında (`/dashboard/procurement/talep/yeni`) önce **öncelik** (normal/acil vb.) kartından seçim yapılır; sonra **şube**, isteğe bağlı **talep eden** (personel), **para birimi** girilir. Satır bölümünde her ihtiyaç için **malzeme, depo, birim, miktar** ve isteğe bağlı **birim fiyat** eklenir. Alt kısımda kaliteye/teslimata dair serbest **açıklama** yazılabilir.

![Yeni talep girişi](screenshots/32-sa-talep-yeni.png)

- **Talep eden** alanı seçilirse, seçilen cari kartında **personel** rolü işaretli olmalıdır; tedarikçi/müşteri kartı talep eden olamaz.
- Talep kaydedilince **Hazırlanıyor** durumundadır; **Onaya ilet / hazırla** ile **Siparişe hazır** hâline gelir.
- Talep satırında birim fiyat boş bırakılırsa (özellikle üretim/ihtiyaç planından otomatik gelen taleplerde) malzeme kartındaki alış fiyatı devralınır.

> **ℹ️ Süreç notu — onay tek aşamalıdır.** Talebi “onaya ilet” dediğinizde belge doğrudan **Siparişe hazır (approved)** olur; ayrı bir ikinci onay makamı adımı yoktur. Tek kullanıcılı bir kurulumda ayrı bir onay basamağı görmeyi beklemeyin.

### 2) Satınalma Siparişi (SAS)

Sipariş, tedarikçiye verilen resmi belgedir. Onaylı bir talepten üretilebilir (bilgiler taşınır) veya sıfırdan açılabilir.

![Satınalma siparişleri](screenshots/33-sa-siparisler.png)

**Yeni sipariş** ekranında (`/dashboard/procurement/siparis`) **tedarikçi**, **şube**, **sipariş tarihi**, **para birimi** ve satırlar (malzeme, depo, miktar, birim fiyat, KDV/ÖTV) girilir.

![Yeni sipariş girişi](screenshots/34-sa-siparis-yeni.png)

- Siparişe eklenecek **tedarikçi**, cari kartında **tedarikçi rolü** taşımalı, **aktif** olmalı ve **satınalmaya kapalı** olmamalıdır (aşağıdaki kurallar kutusu).
- Sipariş bir talep satırına bağlanıyorsa, talebin **Siparişe hazır** olması ve satır **malzeme + birim**inin talep satırıyla eşleşmesi gerekir.
- Yeni sipariş oluşturulur oluşturulmaz **Açık** durumdadır; teslim aldıkça **Kısmi**, tamamı teslim alınınca **Kapalı** olur. Bu durum elle değil, mal kabullerden türetilir.

### 3) Mal Kabul (MAK)

Mal kabul, fiziksel girişin yapıldığı ve **stoğun/maliyetin gerçekten değiştiği** adımdır. Açık bir siparişe bağlı yapılabilir (satırlar siparişten çekilir) veya siparişsiz girilebilir.

![Mal kabuller](screenshots/35-sa-mal-kabuller.png)

**Yeni mal kabul** ekranında (`/dashboard/procurement/mal-kabul/yeni`) **tedarikçi**, **şube**, **mal kabul tarihi**, satırlarda **malzeme, depo, miktar, birim fiyat, KDV, ÖTV** girilir. Belge **post edildiğinde** (kesinleştiğinde) şunlar olur:

![Yeni mal kabul](screenshots/36-sa-mal-kabul-yeni.png)

- Her satır için ilgili depoya **101 stok girişi** yazılır; malzemenin eldeki miktarı artar.
- Malzemenin **hareketli ağırlıklı ortalama maliyeti (MAP)** net birim fiyat (KDV hariç) üzerinden yeniden hesaplanır; **son alış fiyatı** ve **son alış tarihi** güncellenir.
- Bağlı sipariş satırının teslim edilen miktarı birikir; sipariş durumu buna göre **Kısmi/Kapalı** olur.

> **⚠️ Dikkat — mal kabul finansı tetiklemez.** Mal kabulün post edilmesi stoğu ve maliyeti günceller ama **cari borç/fatura oluşturmaz**. Tedarikçiye borç, ayrı bir adım olan **tedarikçi faturası kaydı** ile doğar. Mal girdi diye cari bakiyenin değişmesini beklemeyin.

### 4) Tedarikçi Faturası (SAF)

Tedarikçiden gelen fatura, post edilmiş bir mal kabule bağlanarak kaydedilir. Bu adım finansı besler.

![Satınalma faturaları](screenshots/37-sa-faturalar.png)

**Yeni fatura** ekranında (`/dashboard/procurement/fatura/yeni`) kaynak mal kabul seçilir; **fatura no, fatura tarihi, vade**, gerekiyorsa satır bazında birim fiyat/KDV/ÖTV düzeltmeleri girilir ve kaydedilir.

![Yeni satınalma faturası](screenshots/38-sa-fatura-yeni.png)

- Kayıt sırasında **finansta cari borç fişi** (tedarikçi alış faturası, PI serisi) otomatik oluşur; tutar KDV+ÖTV dâhil brüt üzerinden hesaplanır, döviz faturada kur çözülür ve vade tarihi belirlenir.
- Fatura satır fiyatı mal kabuldeki fiyattan farklı olabilir; **fatura ayrı bir snapshot olarak saklanır ve stok maliyetini (MAP) değiştirmez**. Ekran, fiyat/miktar/KDV/ÖTV mal kabulden saparsa uyarı rozeti gösterir.
- Aynı tedarikçi + para birimi + tek şube koşuluyla **birden çok mal kabul tek faturada** birleştirilebilir.

> **⚠️ Dikkat — aynı faturayı iki kez kaydetmeyin.** Bir mal kabul grubuna fatura kaydı yapıldıktan sonra tekrar kayıt denemesi engellenir (idempotent). Yine de mükerrer borç yazılmaması için fatura no ve tutarı kaydetmeden önce kontrol edin.

### 5) İade Faturası (SAFI)

Faturalanmış bir mal kabule karşı iade, tek adımda oluşturulup kesinleşir.

![İade faturaları](screenshots/39-sa-iadeler.png)

- Kaynak olarak **faturalanmış** bir satınalma faturası seçilir; iade edilebilecek kalan tavan (faturalanan − önceden iade edilen) sistemce sunulur.
- Kesinleşince **122 stok çıkışı** (stok azalır) ve **ters yönlü cari fişi** (tedarikçi alacağı azalır, PRI serisi) birlikte üretilir; maliyet fiyat geçmişinden yeniden hesaplanır.
- İade miktarı kalan tavanı aşamaz; aşan istek reddedilir.

### e-Fatura eşleştirme

Gelen elektronik faturayı satınalma belgesiyle örtüştürmek için ayrı bir eşleştirme ekranı vardır (`/dashboard/procurement/e-fatura-eslestirme`).

![e-Fatura eşleştirme](screenshots/3a-sa-e-fatura-eslestirme.png)

- İki yönde çalışır: **gelen e-faturadan** yola çıkıp mevcut mal kabul/fatura ile eşleme, ya da **mevcut faturadan** yola çıkıp gelen e-faturayı bulma.
- Her satır **Birebir**, **Sapma** (fiyat/miktar tutmuyor) veya **Yeni satır** olarak işaretlenir. Eşleşen belgeye mutabakat uygulanabilir ya da e-faturadan yeni bir satınalma belgesi oluşturulabilir. Yeni satırlarda **malzeme ve depo** seçimi zorunludur.

---

## Adım adım: bir satınalma turu

1. **Talep aç.** `/dashboard/procurement/talep/yeni` → öncelik, şube, (isteğe bağlı) talep eden, satırlarda malzeme/miktar. Kaydet → **Onaya ilet** → *Siparişe hazır*.
2. **Sipariş ver.** `/dashboard/procurement/siparis` → tedarikçiyi seç, talebi bağla (ya da serbest), satırları doğrula, kaydet. Sipariş **Açık** olur.
3. **Malı kabul et.** `/dashboard/procurement/mal-kabul/yeni` → siparişi seç, gerçekte gelen miktarı gir, **post et**. Stok artar, maliyet güncellenir; sipariş **Kısmi/Kapalı** olur.
4. **Faturayı kaydet.** `/dashboard/procurement/fatura/yeni` → mal kabulü seç, fatura no/tarih/vade gir, kaydet. **Finansta tedarikçi borcu** oluşur.
5. **Gerekirse iade et.** `/dashboard/procurement/iadeler` → faturalanmış belgeyi kaynak seç, iade miktarını gir. Stok çıkışı + ters cari fişi oluşur.

---

## Süreç kuralları ve doğrulamalar

Aşağıdakiler arka uçta uygulanır; hatalı girişte belge kaydedilmez veya kesinleşmez:

- **Tedarikçi kapısı.** Sipariş oluşturmada ve mal kabul taslağında tedarikçi cari: **aktif** olmalı, **tedarikçi rolü** taşımalı ve **satınalmaya kapalı** olmamalıdır; aksi hâlde belgeye eklenemez. Tedarikçi faturası kaydında da tedarikçi rolü ayrıca doğrulanır.
- **Talep eden = personel.** Talebe “talep eden” eklenirse yalnızca **personel** rollü cari seçilebilir; talep eden alanı boş da bırakılabilir.
- **Onaylı talep şartı.** Bir siparişi talep satırına bağlamak için talebin **Siparişe hazır (approved)** olması gerekir; ayrıca satır malzeme ve birimi talep satırıyla eşleşmelidir.
- **Malzeme uygunluğu.** Talep/sipariş/mal kabulde malzeme **aktif**, **satınalmaya kapalı değil** ve ilgili **şubede tanımlı** olmalıdır. Mal kabulde ek olarak malzemenin **stok takibi açık** olması gerekir; dinamik paket (bundle) malzemesine mal kabul satırı eklenemez.
- **Depo/şube uyumu.** Seçilen depo aktif olmalı ve siparişin/belgenin şubesine ait olmalıdır.
- **Miktar ve fiyat.** Miktar sıfırdan büyük, birim fiyat negatif olamaz.
- **Silme yerine akış.** Belgeler genelde silinerek geri alınır: açık ve teslimsiz sipariş silinebilir; post edilmiş mal kabul silinince **102 storno** ile stok geri alınır (fatura/iade bağlıysa silinmez). Tedarikçi faturası olan veya teslim görmüş sipariş silinemez.

> **⚠️ Dikkat — sipariş fazlası kabul katı zorlanmayabilir.** Mal kabulde teslim miktarının sipariş miktarını aşmasına (over-delivery) sistem izin verir; üst sınır kesin olarak dayatılmaz ve fazla teslim sessizce kabul edilir. Fiilen geleni yansıttığınızdan emin olmak için **kabul miktarını girmeden önce kontrol edin**.

> **ℹ️ Süreç notu — birim çapraz-doğrulama satınalmada yapılmaz.** Satır biriminin malzemenin tanımlı birimlerinden biri olduğu kontrolü şu an yalnızca satışta uygulanır; satınalma belgelerinde uygulanmaz. Bu nedenle malzemeyle uyumsuz bir birim seçmemeye dikkat edin (yanlış birim, maliyet ve stok miktarını bozar).

---

## Diğer süreçlere etkisi

| Nereye | Nasıl |
|---|---|
| **Stok** | Mal kabul post → **101 giriş** (eldeki artar); mal kabul silme → **102 storno**; iade → **122 çıkış**, iade silme → **123 geri alma**. Stok yalnızca bu belgelerden değişir, elle yazılmaz. |
| **Malzeme (maliyet)** | Mal kabul post, net birim fiyattan **hareketli ağırlıklı ortalama maliyeti (MAP)**, son alış fiyatını ve tarihini günceller. Mal kabul/iade silme sonrası maliyet fiyat geçmişinden kronolojik yeniden hesaplanır. |
| **Finans / Cari** | Tedarikçi faturası kaydı → **cari borç fişi (PI)**; iade → **ters fiş (PRI)**. Mal kabulün kendisi finansı tetiklemez. Cari bakiyesi bu fişlerden türetilir. |
| **Cari (kart)** | Tedarikçi rolü/aktiflik/blok, sipariş ve mal kabul kapısında kontrol edilir. |
| **Üretim & Satış (ihtiyaç planı)** | Üretim emri serbest bırakma ve satış ihtiyaç planı (MRP), eksik malzemeler için **otomatik satınalma talebi** üretir; bu taleplerde birim fiyat malzeme kartından devralınır. |

---

## Sık karşılaşılan durumlar

- **“…tedarikçi rolü tanımlı değil / satınalmaya kapalı / pasif” hatası:** Cari kartında tedarikçi rolünü işaretleyin, kartı aktifleştirin veya “satınalmaya kapalı” bayrağını kaldırın (bkz. [01 · Cari Yönetimi](01-cari-yonetimi.md)).
- **“Talep için yalnızca personel rollü kayıt seçilebilir”:** Talep eden alanına personel rollü bir cari seçin ya da alanı boş bırakın.
- **Siparişi talebe bağlayamıyorum:** Talep **Siparişe hazır** değildir (önce onaya iletin) ya da satır malzeme/birim talep satırıyla uyuşmuyordur.
- **Mal kabul post edildi ama cari borç görünmüyor:** Bu beklenen davranıştır; borç ancak **tedarikçi faturası** kaydıyla oluşur. Fatura ekranından mal kabulü faturalandırın.
- **Stok/maliyet değişmedi:** Mal kabul büyük olasılıkla hâlâ **taslak**tır; stok ve MAP yalnızca **post** edilince güncellenir.
- **Faturada tutar mal kabulden farklı:** Bu geçerlidir; fatura fiyatı ayrı saklanır ve stok maliyetini değiştirmez. Sapma varsa ekran uyarı rozetiyle gösterir.
- **Fazla teslim girdim:** Sistem fazlaya izin verdiği için otomatik durdurmaz; mal kabul miktarını düzeltin veya belgeyi silip (post edilmişse 102 storno olur) yeniden girin.
- **İade miktarı reddedildi:** Kalan iade tavanını (faturalanan − önceden iade edilen) aşıyorsunuz; miktarı düşürün.
