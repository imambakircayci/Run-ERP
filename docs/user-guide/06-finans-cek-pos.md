# 06 · Finans, Çek & POS

> **Finans modülü**, işletmenizin nakit hareketlerini tutan yerdir: **kasa** (nakit), **banka** (hesaplar), bunlar arasındaki **virman** (aktarım), **çek** takibi ve **POS** kart tahsilatları. Buradaki her onaylı fiş hem hesap bakiyesini hem de ilgili **cari bakiyesini** günceller. Satış ve satınalma faturalarının cariye yansıması ise otomatik olarak burada oluşan fişlerle gerçekleşir.

İlgili menü: **Finans / Çek**. Hub ekranı: `/dashboard/finance-management`.

---

## Ne işe yarar?

Finans, iş zincirinin “para tarafı”dır. Fatura kesildiğinde cari borç/alacak oluşur; bu bakiyeyi kapatan tahsilat ve ödemeler bu modülde girilir:

| Bileşen | Ne demek | Nerede kullanılır |
|---|---|---|
| **Kasa** | Nakit defteri (şube + para birimi bazında) | Nakit tahsilat, ödeme, masraf |
| **Banka** | Banka hesabı | Havale/EFT tahsilat-ödeme, hesap hareketleri |
| **Virman** | Hesaplar arası aktarım | Kasa↔banka, kasa↔kasa, banka↔banka |
| **Nakit akış** | Likidite projeksiyonu | Gelecek haftaların tahsilat/ödeme dengesi |
| **Çek** | Alınan/verilen çek takibi | Portföy, ibraz, tahsil, karşılıksız, ciro |
| **POS** | Kart/sanal POS tahsilat & mutabakat defteri | Brüt tahsilat + komisyon giderinin kaydı |

> **ℹ️ Süreç notu — bakiye türetilir, elle yazılmaz.** Kasa, banka ve cari bakiyesi hiçbir yerde “saklı” tutulmaz; her görüntülemede **yalnızca onaylı fişler** taranarak yeniden hesaplanır. Bu ekranlardan bir fiş kaydettiğinizde fiş doğrudan **onaylı** olarak yazılır ve bakiyeye anında yansır — ayrı bir “onayla” adımı yoktur.

---

## Ekranlar

| Ekran | Menü yolu | Ne için |
|---|---|---|
| Finans yönetimi (hub) | `/dashboard/finance-management` | Likidite KPI’ları + tüm alt ekranlara kısayol |
| Kasa listesi | `/dashboard/finance-management/kasa` | Tüm kasa defterleri, güncel bakiye |
| Kasa defteri | `/dashboard/finance-management/kasa/defter` | Seçili kasanın fiş/hareket akışı |
| Yeni kasa fişi | `/dashboard/finance-management/kasa/fis-giris` | Tahsilat / ödeme / virman / masraf |
| Banka listesi | `/dashboard/finance-management/banka` | Banka hesapları, güncel bakiye |
| Yeni banka fişi | `/dashboard/finance-management/banka/fis-giris` | Tahsilat / ödeme / virman / masraf |
| Virman | `/dashboard/finance-management/virman` | Hesaplar arası transfer fişi |
| Nakit akış | `/dashboard/finance-management/nakit-akis` | 8 haftalık likidite projeksiyonu |
| Çek yönetimi | `/dashboard/cek/liste` | Alınan/verilen çek listesi ve durumları |
| POS listesi | `/dashboard/finance-management/pos` | POS terminalleri, komisyon/mutabakat ayarı |
| POS hareketleri | `/dashboard/finance-management/pos/hareketler` | POS fişleri, bekleyen/aktarılan mutabakat |

![Finans yönetimi (hub)](screenshots/60-finans-genel.png)

Hub üstünde toplam likidite (TL karşılığı), TL/USD/EUR bakiye kartları ve tüm alt ekranlara giden modül kartları bulunur.

> **ℹ️ Süreç notu — kasa/banka/POS tanımları.** Yeni bir kasa defteri, banka hesabı veya POS terminali **“Tanımlar”** alt ekranlarından açılır (`.../kasa/tanimlar`, `.../banka/tanimlar`, `.../pos/tanimlar`). Bu modülde tanımlar **silinmez**; kullanımdan kaldırmak için pasif yapılır.

---

## Kasa listesi ve kasa defteri

Kasa listesi, tüm nakit defterlerini kart grid olarak gösterir; kartta defter adı, şube, para birimi ve **güncel bakiye** görünür. Para birimine (TRY/USD/EUR) veya pasif duruma göre süzebilir, arama yapabilirsiniz.

![Kasa listesi](screenshots/61-kasa-liste.png)

Bir kasa kartına tıklayınca **kasa defteri** açılır: o defterin gün gün tahsilat/ödeme/virman/masraf hareketleri ve dönem bakiyesi listelenir.

![Kasa defteri](screenshots/62-kasa-defter.png)

> **⚠️ Dikkat — hub’daki “TL karşılığı” yaklaşıktır.** Liste ve hub ekranlarındaki toplam “TL karşılığı”, döviz kasaları için **sabit bir gösterim kuru** ile hesaplanır; resmî muhasebe değeri değil, ekrandaki hızlı özet içindir. Gerçek bakiye her defterin kendi para biriminde tutulur.

---

## Kasa & banka fişleri (adım adım)

Kasa fişi ve banka fişi ekranları aynı mantıkla çalışır: üstte **4 tip kartı** seçilir, solda form doldurulur, sağda **işlem özeti** gerçek zamanlı güncellenir.

![Yeni kasa fişi](screenshots/63-kasa-fis-giris.png)

**Fiş tipleri:**

| Tip | Ne yapar | Cari zorunlu mu? |
|---|---|---|
| **Tahsilat** | Hesaba para girer (müşteriden alınan ödeme) | ✅ Evet (müşteri) |
| **Ödeme** | Hesaptan para çıkar (tedarikçiye ödeme) | ✅ Evet (tedarikçi) |
| **Virman** | Kasa↔banka aktarım | ❌ Hayır |
| **Masraf** | Gider/komisyon/vergi | ❌ Hayır |

**Adımlar:**

1. **Tip seçin.** Tahsilat / Ödeme / Virman / Masraf kartlarından birine tıklayın. Seçim, formda hangi alanların çıkacağını belirler.
2. **Cari seçin** (yalnızca Tahsilat ve Ödeme’de). Tahsilat’ta arama **müşteri**, Ödeme’de **tedarikçi** rollü carilerle sınırlanır.
3. **Hesabı seçin.** Kasa fişinde kasa defteri, banka fişinde banka hesabı. Virman’da ayrıca **hedef hesap** seçilir.
4. **Tutar, tarih, belge no** girin. Tutar sıfırdan büyük olmalıdır.
5. **Açıklama** ekleyin (isteğe bağlı; fiş üzerinde metin olarak saklanır).
6. **Fişi Kaydet.** Sağ paneldeki “yeni bakiye” önizlemesini kontrol edip kaydedin. Fiş onaylı olarak yazılır ve bakiyeye anında işler.

![Yeni banka fişi](screenshots/65-banka-fis-giris.png)

> **ℹ️ Süreç notu — banka fişindeki “Ödeme Yöntemi”.** Banka fişinde Havale/EFT · K. Kartı · Çek · Diğer seçenekleri **bilgilendirme amaçlıdır**; hareketin muhasebe tipini değiştirmez (hepsi aynı tahsilat/ödeme fişini üretir). Örneğin “Çek” seçmek, Çek modülünde bir çek kaydı **oluşturmaz** — çekler ayrıca Çek ekranından girilir.

### Cariye nasıl yansır?

Tahsilat ve ödeme fişleri seçtiğiniz carinin bakiyesini otomatik günceller:

- **Tahsilat** → müşterinin size olan **borcu (alacağınız) azalır**.
- **Ödeme** → tedarikçiye olan **borcunuz azalır**.

Bu yansıma yalnızca **onaylı** fişler için geçerlidir ve cari kartında değil, fişlerden türetilerek hesaplanır (bkz. [01 · Cari Yönetimi](01-cari-yonetimi.md)). Masraf ve virman fişleri cari bakiyesini etkilemez.

> **⚠️ Dikkat — para birimi tutarlılığı.** Fiş, seçtiğiniz kasa/banka hesabının para biriminde düzenlenir. Kasa para birimi ile fiş para birimi farklı olamaz; sistem uyuşmayan para birimini reddeder. Döviz hesaplarda kur işlem tarihine göre değerlenir.

---

## Virman

Virman, para tutarını **bir hesaptan diğerine** taşır (kasa↔banka, kasa↔kasa, banka↔banka). Ayrı **Virman** ekranında kaynak ve hedef hesabı seçer, tutar ve tarihi girersiniz; sağ panel iki hesabın yeni bakiyesini gösterir. (Aynı virman, kasa/banka fiş ekranındaki “Virman” tipiyle de yapılabilir.)

![Virman](screenshots/66-virman.png)

- **Kaynak ile hedef aynı olamaz.**
- **Yalnızca aynı para birimi** hesaplar arasında virman yapılır; kaynak ve hedef para birimi farklıysa sistem uyarır ve kaydı engeller.
- Virman tek fiştir; kaynağı azaltır, hedefi artırır. **Cari bakiyesini etkilemez.**

---

## Nakit akış

Nakit akış ekranı, likiditenizi **8 haftalık** bir projeksiyonla gösterir: geçmiş 4 hafta **gerçekleşen fişlerden**, gelecek 4 hafta **vadesi yaklaşan alınan çeklerden** türetilir. Üstte bugünkü likidite, 4 ve 8 hafta sonu tahmini; altında haftalık tahsilat/ödeme grafiği, vadesi yaklaşan çekler ve banka/kasa likidite dağılımı yer alır.

![Nakit akış](screenshots/67-nakit-akis.png)

> **ℹ️ Süreç notu — nakit akış salt görüntülemedir.** Bu ekran veri **üretmez**, yalnızca mevcut fiş ve çeklerden özet çıkarır. Likidite hesabı sadece **TL hesapları** toplar (döviz hesaplar bu özete dahil edilmez). Gelecek projeksiyonu bir tahmindir; kesin bir taahhüt değildir.

---

## Çek

Çek yönetimi, hem **aldığınız** (müşteri) hem **verdiğiniz** (kendi) çekleri tek ekrandan takip eder. Liste; kayıt no, keşideci/lehdar, banka, çek no, vade ve tutarı gösterir; üstteki kartlardan portföy/bankada/tahsil/karşılıksız toplamlarını süzebilirsiniz. Satıra tıklayınca sağdan **detay çekmecesi** açılır ve çekin bulunduğu duruma göre sıradaki aksiyonları sunar.

![Çek yönetimi](screenshots/68-cek-liste.png)

**Yeni çek** girişinde tür (alınan/verilen), kayıt no (tenant’ta benzersiz), çek no, keşideci, banka/şube/hesap, düzenleme–vade tarihi ve tutar girilir. Kayıt sonrası çek **“portföyde”** durumunda başlar.

**Çek durum akışı (tek yönlü):**

| Durum | Ne demek | Sıradaki adım |
|---|---|---|
| **Portföyde** | Çek elinizde | Bankaya ibraz · (alınan çekse) ciro · karşılıksız |
| **Bankada** (ibrazda) | Tahsil için bankaya verildi | Tahsil edildi · karşılıksız |
| **Tahsil edildi** | Bedeli tahsil edildi | — (kapalı) |
| **Karşılıksız** | Ödenmedi; kısmi tahsilat/protesto girilebilir | — (kapalı) |
| **Ciro edildi** | Alınan çek başka tarafa devredildi | — (kapalı, yalnız alınan çek) |

> **⚠️ Dikkat — çek durumları geri alınamaz.** Geçişler tek yönlüdür; “tahsil”, “karşılıksız” ve “ciro” **kapalı** durumlardır ve sonradan değiştirilemez. Ciro yalnızca **alınan** çeklerde mümkündür.

> **⚠️ Dikkat — çek tahsili cariyi otomatik kapatmaz.** Çek modülü **bağımsız** çalışır: bir çeki “tahsil edildi” yapmak kasa/banka bakiyesine veya cari bakiyesine **otomatik yansımaz**. Tahsil edilen çeğin karşılığını cariye/hesaba geçirmek için ilgili **kasa/banka tahsilat fişini el ile** girmeniz gerekir. Mutabakat kullanıcı sorumluluğundadır.

---

## POS

> **📌 POS burada perakende satış kasası DEĞİLDİR.** RUN ERP’de POS, **finans modülünün bir alt defteridir**: kart/sanal POS cihazından yapılan **tahsilatı** ve bankanın kestiği **komisyonu** kaydeder. **Ürün/malzeme satmaz, stok hareketi doğurmaz, satış siparişi/faturası üretmez.** Perakende ürün satışı yapıyorsanız bu, Satış modülünün işidir; POS ekranı yalnızca paranın tahsil/mutabakat tarafını tutar.

POS listesi, tanımlı terminalleri kart grid olarak gösterir; her kartta komisyon (oran veya sabit), settlement (valör) günü, şube ve **mutabakat banka hesabı** görünür. Kart tıklanınca o terminalin **hareketleri** açılır.

![POS listesi](screenshots/69-pos-liste.png)

**Yeni POS fişi** akışı:

1. **Terminal seçin.** Terminalin **aktif** olması ve bir **mutabakat banka hesabı** tanımlı olması gerekir; yoksa tahsilat oluşturulamaz.
2. **Brüt tutarı** girin (müşterinin POS’tan ödediği toplam). Komisyon, POS tanımından otomatik hesaplanır; istenirse **elle ezilebilir**.
3. **Net tutar** = brüt − komisyon; mutabakat banka hesabına yatacak tutardır.
4. **Cari** girmek isteğe bağlıdır (perakende tahsilat genellikle carisizdir).
5. **“Hemen aktar”** işaretlenirse fiş **AKTARILDI** olarak yazılır ve komisyon gideri aynı anda kaydedilir. İşaretlenmezse fiş **BEKLEYEN** kalır; valör tarihinde POS hareketleri ekranından **“Bankaya Transfer Et”** ile aktarılır (komisyon o an yazılır).

Teknik olarak POS tahsilatı, brüt için bir **tahsilat fişi** (mutabakat banka hesabına) ve komisyon için bir **gider fişi** üretir.

![POS hareketleri](screenshots/6a-pos-hareketler.png)

> **ℹ️ Süreç notu — POS fişleri finans defterine düşer.** POS hareketleri kendi tablosunda değil, finans fiş defterinde tutulur ve POS listesine bir etiketle bağlanır. Bu fişler standart fiş numarası taşımayabilir; POS ekranından takip edilirler. POS fişinde cari verseniz de satış/satınalmadaki cari blok/rol kontrolleri **uygulanmaz** — POS carisiz perakende tahsilatı için tasarlanmıştır.

---

## Süreç kuralları ve doğrulamalar

Aşağıdakiler ekranlarda/servislerde doğrulanır:

- **Fiş anında onaylanır.** Kasa/banka/virman fişi kaydedildiğinde doğrudan **onaylı** yazılır ve bakiyeye işler; taslakta bekletme bu ekranların akışında yoktur.
- **Tutar > 0.** Sıfır/negatif tutarlı fiş kaydedilmez.
- **Cari zorunluluğu tipe bağlıdır.** Tahsilat/ödeme cari ister; masraf/virman istemez. Tahsilat cari **müşteri**, ödeme cari **tedarikçi** rolüyle eşleşmelidir.
- **Para birimi tutarlılığı.** Fiş para birimi seçili kasanın/bankanın para birimiyle aynı olmalıdır.
- **Virman:** kaynak≠hedef ve kaynak/hedef **aynı para birimi**.
- **Çek:** kayıt no tenant’ta benzersiz; durum geçişleri tek yönlü; kapalı çek güncellenemez; ciro yalnız alınan çekte.
- **POS:** terminal aktif + mutabakat banka hesabı zorunlu; brüt > 0; komisyon brüt tutarı aşamaz.

> **ℹ️ Bilgi — tam çift taraflı muhasebe (GL) değildir.** Finans modülü bir **KOBİ tek-fiş** modelidir; borç=alacak dengeli defter-i kebir kaydı üretmez. Bakiyeler (kasa, banka, cari) onaylı fişlerin taranmasıyla hesaplanır. Bu, günlük nakit/cari takibi için tasarlanmıştır.

---

## Diğer süreçlere etkisi

| Nereye | Nasıl |
|---|---|
| **Cari** | Tahsilat/ödeme fişi carinin bakiyesini günceller (tahsilat alacağı azaltır, ödeme borcu azaltır). Bakiye kartta değil, onaylı fişlerden türetilir. |
| **Satış** | Satış faturası **onaylandığında** otomatik bir cari **alacak** fişi oluşur; müşteri borçlanır. Tahsilatı bu modülden girersiniz. |
| **Satınalma** | Tedarikçi faturası kaydedildiğinde otomatik bir cari fiş oluşur; ödemesini bu modülden girersiniz. |
| **Çek** | **Bağ yok.** Çek kayıtları kasa/banka/cari bakiyesini otomatik etkilemez; karşılığı el ile fişlenir. |
| **POS** | Kart tahsilatı finans fişi (tahsilat + komisyon gideri) üretir. **Stok/satış belgesi üretmez.** |
| **Nakit akış** | Yalnızca **okur**: fiş ve çeklerden likidite projeksiyonu çıkarır; veri üretmez. |

---

## Sık karşılaşılan durumlar

- **“Fişi Kaydet” pasif kalıyor:** Zorunlu alanlardan biri eksiktir — tutar 0, cari seçilmemiş (tahsilat/ödeme), hesap seçilmemiş veya virmanda hedef boş.
- **“Kaynak ve hedef aynı olamaz” / para birimi uyarısı (virman):** İki farklı hesap seçin; ikisinin para birimi de aynı olmalı.
- **Cari aramada aradığım cari çıkmıyor:** Tahsilatta yalnız müşteri, ödemede yalnız tedarikçi rollü cariler listelenir. Doğru tipte cari kartı olduğundan emin olun.
- **Çeki “tahsil” yaptım ama cari bakiyesi değişmedi:** Beklenen davranıştır — çek bağımsızdır. Karşılığı için ayrıca kasa/banka tahsilat fişi girin.
- **POS tahsilatı oluşturulamıyor:** Terminal pasif veya **mutabakat banka hesabı tanımsız** olabilir; POS tanımlarından düzeltin.
- **POS fişini girdim ama stok/satış oluşmadı:** Doğrudur — POS satış/stok belgesi üretmez; yalnız tahsilatı kaydeder.
- **Bakiye beklediğimden farklı:** Bakiye yalnızca **onaylı** fişlerden gelir ve döviz hesaplar hub özetinde yaklaşık kurla gösterilir; kesin değer defterin kendi para birimindedir.
</content>
</invoke>
