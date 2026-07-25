# 05 · Satış

> **Satış modülü**, müşteriye mal/hizmet satışının tüm belgelerini tek bir zincirde yönetir: **Teklif → Sipariş → Teslimat → Fatura**. Her belge bir öncekini besler; sipariş onaylanınca stok rezerve edilir, teslimatta mal fiilen çıkar, fatura onaylanınca cari (müşteri) alacağı oluşur. Ayrıca serbest (siparişsiz) fatura, iade yönetimi ve satıştan doğan ihtiyaç planı da buradadır.

İlgili menü: **Satış**. Kokpit ekran yolu: `/dashboard/sales`.

---

## Ne işe yarar?

Satış, ana verisi (müşteri cariniz + malzemeleriniz) hazır olduktan sonra çalışan operasyon modülüdür. Klasik akış dört belgeden oluşur; her biri bir sonrakine miktar ve tutar taşır:

| Belge | Ne yapar | Sonucu |
|---|---|---|
| **Teklif** | Müşteriye fiyat sunar (bağlayıcı olmayan taslak) | Onaylanınca siparişe aktarılır |
| **Sipariş** | Satış taahhüdü; kalemleri ve miktarları kilitler | Onayda stok **rezerve** edilir, ihtiyaç planı tetiklenir |
| **Teslimat (İrsaliye)** | Malı fiilen sevk eder | Stoktan **601 çıkışı** basar, rezervi tüketir |
| **Fatura** | Müşteriye borç doğurur | Onayda **cari alacak fişi** oluşur |

Bunların yanında:

- **Serbest satış faturası:** Sipariş ve irsaliye olmadan doğrudan kesilen fatura (stok çıkışını kendisi basar).
- **İade yönetimi:** Kesilmiş bir faturadan iade siparişi/iade faturası açma.
- **İhtiyaç planlaması:** Satış siparişinin karşılanması için gereken **satınalma** ve **üretim** ihtiyacını çıkarma.
- **Belge akış raporu:** Sipariş ↔ teslimat ↔ fatura ↔ iade miktarlarının dökümü.

> **ℹ️ Süreç notu — durum elle değişmez.** Belge durumu (Taslak/Onaylı/Kısmi teslim/Faturalandı) satırlardan **otomatik hesaplanır**. Bir belgeyi “kapandı” diye işaretlemezsiniz; ilgili işlemi (teslimat, fatura) yaparsınız, durum kendiliğinden ilerler.

---

## Ekranlar

| Ekran | Menü yolu | Ne için |
|---|---|---|
| Satış Kokpiti | `/dashboard/sales` | KPI kartları + tüm siparişlerin akış listesi, hızlı eylemler |
| Teklif | `/dashboard/sales/teklif` | Yeni teklif hazırlama, siparişe aktarma |
| Teklif Listesi | `/dashboard/sales/teklif-listesi` | Teklif/sipariş belgelerinin listesi |
| Sipariş | `/dashboard/sales/siparis` | Satış siparişi oluşturma, onaylama |
| Sipariş Listesi | `/dashboard/sales/siparis-listesi` | Siparişlerin listesi ve akış durumları |
| Teslimat | `/dashboard/sales/teslimat` | İrsaliye kesme (601 stok çıkışı) |
| Teslimat Listesi | `/dashboard/sales/teslimat-listesi` | Kesilen irsaliyeler |
| Fatura | `/dashboard/sales/fatura` | Sipariş/irsaliye bazlı satış faturası |
| Fatura Listesi | `/dashboard/sales/fatura-listesi` | Satış faturaları |
| Serbest Fatura | `/dashboard/sales/fatura/serbest` | Siparişsiz doğrudan satış faturası |
| İade Yönetimi | `/dashboard/sales/iade` | İade siparişleri ve iade faturaları |
| İhtiyaç Planlaması | `/dashboard/sales/ihtiyac-planlamasi` | Siparişten doğan satınalma/üretim ihtiyacı |
| Raporlar | `/dashboard/sales/raporlar` | Belge akış raporu (başlık / kalem) |

---

## Satış kokpiti

Kokpit, satışın tek bakışta özetidir. Üstte dönem seçilebilen (bugün/hafta/ay/çeyrek/yıl) **KPI kartları** bulunur: açık siparişler ve açık hacim, dönemde faturalanan tutar ve e-Fatura sayısı, **vadesi geçmiş** açık alacak, iadeler. Altında **belge akış listesi** her siparişi beş noktalı akışla (Teklif · Sipariş · Teslim · Fatura · e-Fatura) ve tamamlanma yüzdesiyle gösterir. “Tümü / Açık siparişler / Teslimat bekleyen / Fatura bekleyen / Taslak” sekmeleriyle süzebilir, satırdan ilgili belgeye atlayabilirsiniz. Sağ üstteki hızlı eylemlerden yeni Teklif/Sipariş/Teslimat/Fatura/İade açılır.

![Satış kokpiti](screenshots/50-satis-kokpit.png)

---

## Satış zinciri (belge belge)

### 1) Teklif

Teklif, müşteriye verdiğiniz **bağlayıcı olmayan fiyat önerisidir**. Müşteri, kalemler, miktarlar, fiyatlar ve geçerlilik tarihi girilir; yazdırılıp gönderilebilir. Müşteri kabul edince tek tuşla **siparişe aktarılır** — kalemler ve tutarlar sıfırdan yazılmadan sipariş ekranına taşınır; sipariş, teklif numarasını/tarihini referans olarak saklar.

![Teklif ekranı](screenshots/51-satis-teklif.png)

Teklif listesinden mevcut teklifleri görüntüler, düzenler veya siparişe aktarabilirsiniz.

![Teklif listesi](screenshots/52-satis-teklif-liste.png)

> **ℹ️ Süreç notu — teklif hafif bir belgedir.** Teklif, zincirin bağlayıcı olmayan ilk adımıdır; asıl taahhüt **sipariş** ile başlar. Bir teklif olmadan da doğrudan sipariş açabilirsiniz — teklif zorunlu değildir.

### 2) Sipariş

Sipariş, satışın **taahhüt** adımıdır. Müşteri, para birimi, depo ve kalemler seçilir. Sipariş kaydedilince (Taslak) stok yönetilen kalemler için **rezervasyon** oluşur: `stock_balances.reserved_quantity` artar ama **stok hareketi oluşmaz** (mal henüz çıkmaz). Kullanılabilir stok = eldeki − rezerve.

Sipariş başlığında seçtiğiniz **İrsaliye politikası**, malın nasıl çıkacağını belirler:

- **İrsaliye ile sevkiyat** (REQUIRED): Mal, ayrı bir **teslimat (irsaliye)** belgesiyle çıkar; fatura stok basmaz.
- **Doğrudan faturada stok çıkışı** (NOT_USED): İrsaliye kesilmez; stok çıkışını **fatura** basar.

![Sipariş ekranı](screenshots/53-satis-siparis.png)

Siparişi **Onayla** dediğinizde: kredi limiti kontrol edilir, durum **Onaylı**ya geçer, eksik rezervler tamamlanır ve **ihtiyaç planı otomatik onaylanır** (satınalma talepleri + planlı üretim emirleri doğar).

![Sipariş listesi](screenshots/54-satis-siparis-liste.png)

> **⚠️ Dikkat — sipariş rezervasyonu eldekini aşabilir.** Sipariş rezervasyonu bir **talep rezervasyonudur**; stokta yeterli mal olmasa bile sipariş açılır/onaylanır (eksik miktar ihtiyaç planına düşer). Gerçek stok yeterlilik kontrolü **teslimat** anında yapılır. Yani “sipariş girildi” demek “stok var” demek değildir.

### 3) Teslimat (İrsaliye)

Teslimat, malın **fiilen çıktığı** belgedir ve yalnızca **İrsaliye ile sevkiyat** politikalı siparişlerde kullanılır. Siparişten teslim edilecek miktarlar seçilir, taşıma bilgileri (araç, sürücü, koli/ağırlık/hacim) girilir. Kaydedilince irsaliye **601 stok çıkışı** basar, ilgili satırların **rezervini tüketir** (FIFO) ve siparişin `teslim edilen miktar`ını artırır.

![Teslimat ekranı](screenshots/55-satis-teslimat.png)

Bir sipariş birden çok irsaliyeyle **kısmi** teslim edilebilir (10 adetin önce 6’sı, sonra 4’ü). Her adımda sipariş durumu `Kısmi teslim → Teslim edildi` olarak kendiliğinden ilerler.

![Teslimat listesi](screenshots/56-satis-teslimat-liste.png)

> **⚠️ Dikkat — teslimatta gerçek stok kapısı.** Negatif stoğa izinli olmayan bir malzemede, teslim etmek istediğiniz miktar **kullanılabilir stoğu (eldeki − başka siparişlerin rezervi)** aşarsa sistem teslimatı reddeder. Ayrıca teslim miktarı **kalan sipariş miktarını** aşamaz.

### 4) Fatura

Fatura, müşteriye **borç doğuran** ve muhasebeye/cariye yansıyan belgedir. İki davranış vardır:

- **İrsaliyeli sipariş:** Fatura, kesilmiş irsaliye(ler)den türetilir ve **stok hareketi basmaz** (601’i teslimat bastı). Yalnız faturalanan miktarı ve cari alacağı yazar.
- **Doğrudan faturalı sipariş (irsaliyesiz):** Fatura **601 stok çıkışını kendisi** basar.

Fatura **onaylandığında (POSTED)**, otomatik olarak bir **cari alacak fişi** oluşur (müşteri bakiyesine yansır). Fatura numaraları `4` ile başlar; irsaliye numaraları `3` ile başlar.

![Fatura ekranı](screenshots/57-satis-fatura.png)

Bir fatura birden çok irsaliyeyi ya da birden çok siparişi kapsayabilir (aşağıdaki kural kutusuna bakın).

![Fatura listesi](screenshots/58-satis-fatura-liste.png)

> **ℹ️ Süreç notu — tahsilat satışta değil.** Satış faturası yalnız **cari alacak** oluşturur; **kasa/banka tahsilatı** satış ekranlarından yapılmaz. Müşteriden gelen ödemeyi **Finans** modülünde kaydedersiniz; cari bakiyesi orada kapanır. → [06](06-finans-cek-pos.md)

---

## Serbest satış faturası

Serbest fatura, **sipariş ve irsaliye olmadan** doğrudan kesilen satış faturasıdır (hızlı satış, hizmet faturası vb.). Müşteri, kalemler ve tutarlar doğrudan girilir; malzeme satırı yerine serbest satır da olabilir. Onaylandığında **601 stok çıkışını kendisi basar** ve **cari alacak fişi** oluşturur — yani irsaliyesiz siparişle aynı stok/finans etkisini tek belgede yapar.

![Serbest satış faturası](screenshots/59-satis-serbest-fatura.png)

---

## İade yönetimi

İade ekranı iki listeyi ve iki yolu bir arada tutar: **iade siparişleri** ve **iade faturaları (credit note)**.

- **İade siparişi yolu:** Kesilmiş, **onaylı ve siparişe bağlı** bir faturadan iade siparişi açılır (kaynak fatura zorunlu). İade irsaliyesi **603 stok girişi** basar; ardından **iade faturası** kesilir.
- **Doğrudan iade faturası yolu:** Kaynak faturadan doğrudan iade faturası (credit note) kesilir.

İade faturası onaylandığında **603 stok girişi** + **cari alacak düzeltme fişi** oluşur; iade nedeni belgede saklanır.

![İade yönetimi](screenshots/5a-satis-iade.png)

> **⚠️ Dikkat — iade tavanı.** Bir faturadan iade edilebilir miktar, **fatura miktarından daha önce iade edilenler düşülerek** sınırlanır. Bu tavanı aşan iade reddedilir. Serbest (siparişe bağlı olmayan) faturalarda iade siparişi açılmaz; doğrudan iade faturası yolu kullanılır.

---

## İhtiyaç planlaması

Satış siparişi onaylanınca, siparişi karşılamak için gereken malzemeler **ihtiyaç planına** düşer. Plan iki kovaya ayrılır:

- **Satınalma (PURCHASE):** Dışarıdan alınacak malzemeler → onayda **satınalma talebi (SAT)** oluşur. Satın alınacak miktar bu ekranda düzenlenebilir.
- **Üretim (PRODUCTION):** Üretilecek mamuller → onayda **planlı üretim emri** oluşur.

Bu ekrandan planı görüntüler, satınalma miktarlarını düzenler ve yeniden hesaplatabilirsiniz. Plan sipariş onayında otomatik onaylandığı için, çoğu zaman burada yalnız **izler/ayarlarsınız**.

![İhtiyaç planlaması](screenshots/5b-satis-ihtiyac.png)

> **ℹ️ Süreç notu — plan tek seviyelidir.** İhtiyaç planı mamulü satınalma veya üretime atar; **çok seviyeli** malzeme patlatması (mamulün bileşeninin bileşeni) yapmaz. Alt bileşen ihtiyaçları üretim emri açıldığında (release) hesaplanır. → [04](04-uretim.md)

---

## Belge akış raporu

Raporlar ekranı, satış belgelerinin **miktar akışını** döker: her sipariş için sipariş / teslim / faturalanan / iade edilen / açık teslim / açık fatura miktarları. İki kırılım vardır: **başlık raporu** (sipariş bazında özet) ve **kalem raporu** (satır bazında detay). Süreç (teklif/sipariş/teslimat/fatura/iade), cari ve durum filtreleriyle daraltılır; ara toplam ve sıralama alınabilir.

![Belge akış raporu](screenshots/5c-satis-raporlar.png)

---

## Adım adım: bir satış turu

Tipik bir irsaliyeli satış turu:

1. **(İsteğe bağlı) Teklif hazırla.** `/dashboard/sales/teklif` → müşteri + kalemler + geçerlilik. Müşteri kabul edince **Siparişe aktar**.
2. **Sipariş oluştur.** `/dashboard/sales/siparis` → müşteri, para birimi, depo, kalemler. İrsaliye politikası: **İrsaliye ile sevkiyat**. Kaydet → Taslak (stok rezerve edilir).
3. **Siparişi onayla.** Kredi limiti kontrol edilir → durum **Onaylı**. İhtiyaç planı otomatik onaylanır (gerekiyorsa SAT + üretim emri doğar).
4. **Teslimat kes.** `/dashboard/sales/teslimat` → siparişten teslim miktarlarını seç, taşıma bilgisi gir → **601 stok çıkışı**, rezerv tüketilir. (Kısmi teslimat mümkündür.)
5. **Fatura kes.** `/dashboard/sales/fatura` → irsaliye(ler)den fatura → onayla → **cari alacak** oluşur.
6. **Tahsilatı finansta al.** Müşteri ödemesini **Finans / Kasa-Banka**’dan girin; cari bakiyesi orada kapanır.

> **ℹ️ Süreç notu — irsaliyesiz kısayol.** Adım 4’ü atlamak isterseniz siparişi **Doğrudan faturada stok çıkışı** politikasıyla açın; fatura hem stok çıkışını hem cari alacağı tek adımda yapar. Tekil/hızlı satışlarda ise **serbest fatura** yeterlidir.

---

## Süreç kuralları ve doğrulamalar

Aşağıdaki kurallar arka uçta zorlanır; ön yüz atlansa bile geçerlidir:

- **Müşteri kapısı.** Satış belgesine yalnız **aktif**, **müşteri rollü** ve **satışa kapalı olmayan** cari eklenebilir. Sadece tedarikçi olan, pasif veya satışa kapalı cari reddedilir.
- **Malzeme kapısı.** Yalnız aktif, kullanımdan kaldırılmamış ve satışa kapalı olmayan malzeme satır olabilir. Satır birimi malzemenin **tanımlı birimlerinden** biri olmalıdır (ör. KG malzemeyi LT ile satamazsınız).
- **Kredi limiti/blok yalnız onayda.** Kredi limiti ve kredi bloğu, sipariş **onayında** kontrol edilir (sipariş girerken değil) ve yalnız **aynı para biriminde** karşılaştırılır.
- **Rezervasyon.** Sipariş oluşturma/güncellemede stok yönetilen satırlar için rezerve edilir; iade siparişlerinde rezerv yapılmaz. Teslimatta rezerv tüketilir, teslimat/onay iptalinde geri açılır.
- **Miktar tavanları.** Teslim miktarı ≤ (sipariş − teslim edilen); fatura miktarı ≤ (teslim edilen − faturalanan) [irsaliyeli] veya ≤ (sipariş − faturalanan) [irsaliyesiz]. Aşım reddedilir.
- **Teslimat/fatura tutarlılığı.** Teslimat ve fatura, kaynak siparişle **aynı müşteri, para birimi ve depo** üzerinden ilerler.
- **Çoklu sipariş tek fatura.** Birden çok sipariş tek faturada birleştirilebilir; ancak tümünde **müşteri, para birimi, kur ve depo aynı** olmalıdır. **İrsaliyeli** siparişler bu birleştirmeye karışamaz (onlar irsaliyeden faturalanır).
- **e-Fatura kilidi.** e-Fatura olarak gönderilmiş bir fatura üzerinde değiştirme/silme kilitlenir.

> **⚠️ Dikkat — onay tek tıkla çok şey tetikler.** Siparişi onaylamak; rezervi tamamlar, satınalma taleplerini ve planlı üretim emirlerini doğurur. Onaydan geri dönmek (iptal) yalnız hiçbir satırda teslimat/fatura başlamadıysa mümkündür.

---

## Diğer süreçlere etkisi

| Nereye | Nasıl |
|---|---|
| **Stok (rezerv)** | Sipariş oluşturma/onay → `reserved_quantity` artar (**hareket yok**). İptalde geri açılır. |
| **Stok (hareket)** | Teslimat → **601 çıkış**; irsaliyesiz/serbest fatura → **601 çıkış**; iade → **603 giriş**. İptallerde ters hareket (602/604). |
| **Finans / Cari** | Fatura onayı → müşteri **alacak fişi**; iade faturası → alacak **düzeltme fişi**. Cari bakiyesi bu fişlerden türetilir. Tahsilat finans modülünde. |
| **Satınalma** | Sipariş onayı → ihtiyaç planının satınalma kovası → **satınalma talebi (SAT)**. → [03](03-satinalma.md) |
| **Üretim** | Sipariş onayı → ihtiyaç planının üretim kovası → **planlı üretim emri**. → [04](04-uretim.md) |
| **Cari (müşteri)** | Yalnız aktif + müşteri rollü + satışa kapalı olmayan cari kullanılabilir. → [01](01-cari-yonetimi.md) |

---

## Sık karşılaşılan durumlar

- **“Bu cariye satış yapılamaz” / cari listede çıkmıyor:** Cari pasif, müşteri rolü yok ya da satışa kapalı olabilir. Cari kartından rol/durumu kontrol edin. → [01](01-cari-yonetimi.md)
- **“Teslim miktarı kalan sipariş miktarını aşamaz”:** Siparişte kalan açık miktardan fazlasını teslim etmeye çalışıyorsunuz; kalan miktarı girin.
- **Teslimat reddedildi (kullanılabilir stok yetersiz):** Negatif stoğa kapalı malzemede, eldeki stok başka siparişlerin rezervinden sonra yetmiyor. Stok girişi yapın veya iş sırasını değiştirin.
- **İrsaliye ekranında sipariş çıkmıyor:** Sipariş **Doğrudan faturada stok çıkışı** politikasıyla açılmış olabilir; bu siparişler irsaliye kesmez, doğrudan faturalanır.
- **Fatura tutarı beklediğimden farklı:** Tutar kalemlerden hesaplanır (net + ÖTV + KDV, başlık iskontosu dağıtılarak). Miktar/fiyat alanlarına `1.500,00` gibi Türkçe biçimde girin; ekran toplamı ile kaydedilen değeri karşılaştırın.
- **Müşteri bakiyesi kapanmadı:** Fatura yalnız alacak yazar; **tahsilatı Finans’tan** girmeniz gerekir. → [06](06-finans-cek-pos.md)
- **Çoklu siparişi tek faturada birleştiremiyorum:** Para birimi/kur/depo/müşteri farklı olabilir ya da içlerinde irsaliyeli sipariş vardır; bunlar birleştirmeye karışmaz.
