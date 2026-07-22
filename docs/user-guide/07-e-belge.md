# 07 · e-Belge

> **e-Belge**, faturalarınızı kağıt yerine **GİB (Gelir İdaresi) üzerinden elektronik** olarak kesip almanızı sağlayan modüldür: e-Fatura, e-Arşiv Fatura ve (geliştirme aşamasında) e-İrsaliye. Belgeler doğrudan GİB'e değil, anlaştığınız bir **entegratör** (servis sağlayıcı) üzerinden gider. Bu modül tüm gönderim, alım, durum takibi ve mükellef sorgusunu tek panelde toplar.

İlgili menü: **e-Belge Yönetimi**. Ekran yolu: `/dashboard/e-belge`.

> **ℹ️ Süreç notu — entegratör olmadan çalışmaz.** Her e-Belge işlemi, şirketinize atanmış ve **aktif** bir entegratör ile geçerli bir **API anahtarı** ve **gönderici VKN**'si gerektirir. Atama yoksa ekranlar veri yerine yönlendirici bir mesaj gösterir (*"Bu şirkete e-Belge entegratörü atanmamış…"*). Entegratör tanımı ve şirkete atama **admin panelinden** yapılır (aşağıda "Kurulum" bölümü).

---

## Ne işe yarar?

| Belge tipi | Ne zaman kullanılır | Modüldeki karşılığı |
|---|---|---|
| **e-Fatura** | Karşı taraf da **e-Fatura mükellefi** ise (GİB kayıtlı) | `TEMELFATURA` / `TICARIFATURA` profili |
| **e-Arşiv Fatura** | Karşı taraf e-Fatura mükellefi **değilse** (nihai tüketici, mükellef olmayan firma) | `EARSIVFATURA` profili |
| **e-İrsaliye** | Sevkiyat irsaliyesi (taşıyıcı/plaka/adet) | e-İrsaliye ekranı — **geliştirme aşamasında** |

Her fatura ayrıca **Satış** ya da **İade** tipinde olabilir (İade faturasında iade edilen orijinal faturanın numarası referans verilir).

> **ℹ️ Süreç notu — profil otomatik seçilir.** Bir alıcının e-Fatura mükellefi olup olmadığını sistem **Mükellef Sorgu** ile GİB'den öğrenir: mükellef ise **e-Fatura**, değilse **e-Arşiv** profili kendiliğinden seçilir. Bu yüzden fatura keserken VKN'yi "Sorgula" ile doğrulamak önemlidir.

Modülün büyük kısmı entegratörden **canlı** okunur (giden/gelen liste, GİB durumları, hata kuyruğu, mükellef sorgu). ERP veritabanında kalıcı tutulan başlıca kayıtlar: satış faturalarının e-Belge durumu ve gelen e-faturaların satınalmaya eşleştirme kayıtlarıdır.

---

## Ekranlar

| Ekran | Menü yolu | Ne için |
|---|---|---|
| e-Belge Yönetimi (Genel bakış) | `/dashboard/e-belge` | Özet metrikler ve son hareketler (hub) |
| Yeni e-Fatura | `/dashboard/e-belge/yeni` | Sıfırdan e-Fatura / e-Arşiv oluşturma, önizleme, gönderme |
| Gönderilecekler | `/dashboard/e-belge/gonderilecekler` | ERP'de kesilmiş satış faturalarını e-Belge'ye gönderme |
| Giden e-Belgeler | `/dashboard/e-belge/giden` | Gönderilen belgeler, GİB durumları, alıcı yanıtları |
| Gelen e-Belgeler | `/dashboard/e-belge/gelen` | Tedarikçilerden gelen faturalar; kabul / red |
| e-Arşiv | `/dashboard/e-belge/arsiv` | e-Arşiv kapsamındaki giden belgeler |
| e-İrsaliye | `/dashboard/e-belge/irsaliye` | Sevk irsaliyeleri (geliştirme aşamasında) |
| Mükellef Sorgu | `/dashboard/e-belge/sorgu` | VKN/TCKN ile e-Fatura mükellefiyeti sorgulama |
| Hata Kuyruğu | `/dashboard/e-belge/hata` | Reddedilen / başarısız belgeler (manuel müdahale) |

![e-Belge yönetimi](screenshots/70-ebelge-yonetim.png)

---

## Kurulum (admin)

e-Belge modülünün çalışması için iki adım gereklidir; ikisi de **admin panelinde** yapılır:

1. **Entegratör tanımı** (`Admin → e-Belge Yönetimi → Entegratörler`). Anlaştığınız sağlayıcıyı ve hesabını tanımlarsınız: sağlayıcı, ortam (**Test / Canlı-PROD**), VKN, kullanıcı adı, parola, **API anahtarı**, gönderici/posta kutusu etiketleri. Gizli alanlar (parola, API anahtarı) sunucuda saklanır; ekranda yalnızca maskeli gösterilir. "Bağlantıyı test et" ile kimlik doğrulanabilir.
2. **Şirkete atama** (`Admin → e-Belge Yönetimi → Şirket Atamaları`). Her şirket (tenant) için kullanılacak entegratör seçilir. İstenirse şirkete özel kimlik (VKN, API anahtarı vb.) girilir; boş bırakılırsa entegratörün varsayılanı kullanılır. Burada ayrıca belge **seri ön ekleri** (e-Fatura / e-Arşiv / e-İrsaliye), **yıl** ve otomasyon tercihleri ayarlanır.

> **ℹ️ Süreç notu — sağlayıcı desteği.** Şu an bağlantı katmanı hazır olan tek sağlayıcı **NES e-Çözüm**'dür. Logo, Uyumsoft, Foriba/SOVOS listede görünür ancak "yakında" olarak işaretlidir ve henüz bağlanamaz.

Belge numaraları ön ek + yıl + sıra sayacından üretilir (örn. `ABC2026000000001`). Numara yalnızca gerçek gönderim/taslak oluşturmada tüketilir; **önizleme numara tüketmez**.

---

## Gönderim akışı

Bir faturayı e-Belge'ye iki yoldan gönderebilirsiniz.

### Yol 1 — ERP'de kesilmiş satış faturasını gönderme (Gönderilecekler)

**Gönderilecekler** ekranı (`/dashboard/e-belge/gonderilecekler`), satış modülünde **muhasebeleşmiş (POSTED)** ve henüz e-Belge'ye gönderilmemiş faturaları listeler. Her satır için:

1. **Önizle** — faturanın NES'te oluşturulmuş HTML görünümünü açar (henüz gönderilmez).
2. **Taslak** — belgeyi entegratörde taslak olarak oluşturur; **GİB'e gitmez**.
3. **Gönder** — onay sorusundan sonra GİB'e gönderir (**geri alınamaz**).

Gönderim sonucu ilgili satış faturasına geri yazılır (e-Belge durumu ve UUID). Bir fatura ikinci kez gönderilmeye çalışılırsa sistem *"Bu fatura zaten e-Belge'ye gönderilmiş"* diyerek engeller.

### Yol 2 — Sıfırdan e-Fatura oluşturma (Yeni e-Fatura)

**Yeni e-Fatura** ekranı (`/dashboard/e-belge/yeni`), ERP faturasına bağlı olmayan serbest bir belge kesmenizi sağlar.

![Yeni e-Fatura](screenshots/73-ebelge-yeni.png)

1. **Müşteri VKN/TCKN** girin ve **Sorgula**'ya basın → mükellefse e-Fatura, değilse e-Arşiv profili otomatik seçilir; bulunursa ünvan da doldurulur.
2. **Müşteri bilgileri** (ünvan, vergi dairesi, adres, iletişim) tamamlanır.
3. **Fatura bilgileri**: tip (Satış / İade), düzenleme ve vade tarihi, para birimi (yabancı para ise **döviz kuru** zorunlu), not.
4. **Kalemler**: açıklama, miktar, birim, birim fiyat, iskonto %, KDV %. Sağ tarafta matrah / iskonto / KDV / genel toplam anlık hesaplanır.
5. **Önizle** → **Taslak kaydet** → **GİB'e gönder** (bu son adım geri alınamaz, onay ister).

> **ℹ️ Süreç notu — İade faturası.** Fatura tipi **İade** seçilirse en az bir **orijinal fatura numarası** (iade edilen fatura) girmek zorunludur. İade faturaları çoğunlukla el ile değil, satınalma iadesinden otomatik ön-doldurularak üretilir (aşağıya bakın).

### Belge durum hattı (Giden)

**Giden e-Belgeler** (`/dashboard/e-belge/giden`), gönderdiğiniz belgeleri ve dört adımlı GİB durum hattını gösterir: **oluşturuldu → gönderildi → GİB onayı → alıcı yanıtı**. Taslak satırlar buradan GİB'e gönderilerek resmileştirilebilir; belgenin PDF/XML'i indirilebilir. **e-Arşiv** ekranı (`/dashboard/e-belge/arsiv`) aynı listenin e-Arşiv'e kısıtlanmış halidir.

![Giden e-Belgeler](screenshots/71-ebelge-giden.png)

---

## Gelen belgeler & satınalma eşleştirme

**Gelen e-Belgeler** (`/dashboard/e-belge/gelen`), tedarikçilerinizin size kestiği faturaları GİB'den çeker.

![Gelen e-Belgeler](screenshots/72-ebelge-gelen.png)

- **Senaryo** sütunu belgenin **Ticari** mi **Temel** mi olduğunu gösterir. Ticari faturalara **yanıt** verebilirsiniz (Kabul / Red); temel faturalar yalnızca görüntülenir.
- **Yanıt kalan** sütunu, ticari faturaya yanıt için kalan süreyi gösterir (kritik süreler kırmızı vurgulanır).
- **Kabul** / **Red** işlemi GİB'e sistem yanıtı gönderir ve **geri alınamaz**; red'de gerekçe notu istenir.

> **ℹ️ Süreç notu — otomatik kabul.** Şirket atamalarındaki "Gelen faturaları süre dolunca otomatik kabul et" tercihi açıksa, yanıtlanmayan ticari faturalar süre sonunda otomatik kabul edilir.

### Gelen e-faturadan satınalma belgesi üretme

Gelen bir e-fatura, satınalma sürecine üç şekilde bağlanabilir. Bu, e-faturanın XML'inden başlık ve kalemler ayrıştırılıp mevcut mal kabullerle karşılaştırılarak yapılır:

| Senaryo | Durum | Sonuç |
|---|---|---|
| **Eşleştir (reconcile)** | Faturalanmamış bir **mal kabul (MAK)** var | Mal kabul, e-faturaya göre faturalanır → **tedarikçi faturası (SAF)** oluşur |
| **Oluştur (create)** | Karşılığında hiç mal kabul yok | e-Faturadan sıfırdan **mal kabul + tedarikçi faturası** oluşturulur (kalemler malzeme + depoyla eşlenir) |
| **Mutabakat (reconcile-adjust)** | Faturalanmış MAK+SAF ile fatura farklı | Fazla satırlar geri alınır, eksik satırlar stok/cari olarak eklenir; önce **önizleme** gösterilir |

Bu akış, satınalma tarafındaki **e-Fatura eşleştirme** ile aynı motoru kullanır; ayrıntılar için bkz. [03 · Satınalma](03-satinalma.md).

> **ℹ️ Süreç notu — iade e-faturası.** Bir satınalma **iadesi** yapıldığında, tedarikçiye kesilecek **giden İade e-faturası** iade belgesinden otomatik ön-doldurulur (Yeni e-Fatura ekranına `source-return` bağlantısıyla). İade ile e-fatura tek işlemde de üretilebilir; bu adım **best-effort**'tur: e-fatura kesilemese bile iade kaydı korunur, durum kullanıcıya raporlanır.

---

## e-Arşiv, e-İrsaliye, Mükellef Sorgu, Hata Kuyruğu

- **e-Arşiv** (`/dashboard/e-belge/arsiv`): Giden listesinin e-Arşiv belgelerine kısıtlanmış görünümü. e-Arşiv, mükellef olmayan alıcılara kesilen faturalardır ve profil seçimi otomatiktir (yukarıya bakın).
- **e-İrsaliye** (`/dashboard/e-belge/irsaliye`): Sevk irsaliyelerinin (taşıyıcı, plaka, ürün adetleri) listeleneceği ekran. **Şu an geliştirme aşamasında**; canlı veri bağlı değildir.
- **Mükellef Sorgu** (`/dashboard/e-belge/sorgu`): VKN/TCKN girip GİB'de e-Fatura mükellefi olup olmadığını sorgular. Bulunursa ünvan, tip, ilk kayıt tarihi ve posta kutusu (Pk) / gönderici birim (Gb) etiketleri gösterilir. Fatura keserken profili doğru seçmek için kullanılır.
- **Hata Kuyruğu** (`/dashboard/e-belge/hata`): Reddedilen ya da gönderiminde hata alan belgeler burada toplanır; her biri **manuel müdahale** gerektirir (hata açıklaması ve önerilen aksiyonla).

![e-Arşiv](screenshots/74-ebelge-arsiv.png)

---

## Süreç kuralları

Aşağıdakiler koddan doğrulanmıştır:

- **Entegratör zorunlu.** Atanmış aktif entegratör + API anahtarı yoksa hiçbir e-Belge işlemi yapılamaz; ekranlar yönlendirici mesaj gösterir.
- **Gönderici VKN zorunlu.** Şirket atamasında (ya da entegratör varsayılanında) VKN tanımlı değilse gönderim/önizleme reddedilir.
- **Taslak ≠ gönderim.** "Taslak" belgeler entegratörde durur, **GİB'e gitmez**. "GİB'e gönder" işlemi **geri alınamaz** ve onay ister.
- **Belge numarası seri sayaçtan** üretilir (ön ek + yıl + sıra). Önizleme numara tüketmez; yalnızca gerçek gönderim/taslak tüketir.
- **Profil otomatik.** Alıcı e-Fatura mükellefi ise e-Fatura, değilse e-Arşiv kesilir (mükellef sorgusuna göre).
- **Tek gönderim.** Bir satış faturası e-Belge'ye yalnızca bir kez gönderilebilir; ikinci deneme engellenir.
- **Gelen yanıt geri alınamaz.** Ticari faturaya verilen Kabul/Red, GİB'e sistem yanıtı olarak gider.
- **İade e-faturası best-effort.** e-Fatura kesilemese de iade kaydı korunur.
- **Gizli alanlar korunur.** Parola/API anahtarı sunucuda saklanır, yanıtlarda düz metin dönmez; güncellemede boş bırakılırsa eski değer korunur.

---

## Diğer süreçlere etkisi

| Nereye | Nasıl |
|---|---|
| **Satış** | Muhasebeleşmiş satış faturaları "Gönderilecekler"den e-Belge'ye gönderilir; sonuç (durum/UUID) satış faturasına yazılır. Satış modülündeki **e-Fatura Takibi** (`/dashboard/sales/e-fatura-takibi`) bu durumu izler. |
| **Satınalma** | Gelen e-fatura mal kabul + tedarikçi faturasına dönüştürülür (stok girişi + cari borç). Satınalma iadesi ise tedarikçiye giden İade e-faturasını tetikler. Bkz. [03 · Satınalma](03-satinalma.md). |
| **Finans / Cari** | Gelen e-faturadan oluşan tedarikçi faturası cariye borç, satış e-faturası ise alacak olarak yansır (fatura kaydı üzerinden). |
| **Cari kartı** | Mükellef sorgusu ve e-fatura eşleştirme, alıcı/tedarikçinin VKN'sini kullanır; doğru VKN girilmiş cari kartları eşleştirmeyi kolaylaştırır. Bkz. [01 · Cari Yönetimi](01-cari-yonetimi.md). |

---

## Sık karşılaşılan durumlar

- **"Bu şirkete e-Belge entegratörü atanmamış…":** Admin panelinden entegratör tanımlayıp şirkete atayın (Kurulum bölümü).
- **"Gönderici VKN tanımlı değil":** Şirket atamasında VKN girin.
- **"Bu fatura zaten e-Belge'ye gönderilmiş":** Satış faturası daha önce gönderilmiş; Giden listesinden durumunu izleyin.
- **Önizleme reddedildi / kırmızı hata:** Girilen bilgiler GİB/UBL kurallarına uymuyor (eksik adres, geçersiz VKN, kalem hatası); mesajdaki açıklamaya göre düzeltin.
- **Alıcıya e-Fatura mı e-Arşiv mi keseceğimi bilmiyorum:** VKN'yi **Sorgula** ile doğrulayın; sistem profili otomatik seçer.
- **NES'e ulaşılamadı / 401:** API anahtarı geçersiz ya da entegratöre bağlanılamıyor; admin panelinden "Bağlantıyı test et" ile kontrol edin.
- **e-İrsaliye ekranı boş:** Bu ekran şu an geliştirme aşamasındadır.
</content>
</invoke>
