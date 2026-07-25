# 08 · Yapılandırma & Sistem

> **Yapılandırma**, firmanızın çalışma zeminini kurduğunuz yerdir: **şubeler** (organizasyon birimleri), **ayarlar** (şirket tercihleri), **kullanıcılar** (kimin giriş yapacağı) ve **güvenlik** (parola, oturum). Operasyona başlamadan önce en az bir şube ve ekip için gerekli kullanıcılar tanımlı olmalıdır — kasa, banka, depo ve fiş kayıtları şubeye bağlı çalışır.

İlgili menü: **Sistem / Yapılandırma**. Şube yönetimi `/dashboard/accounting/subeler`, Ayarlar `/dashboard/settings`, Kullanıcılar `/dashboard/settings/kullanicilar`, Güvenlik `/dashboard/security`.

---

## Ne işe yarar?

Bu bölüm dört ayrı yapılandırma alanını bir arada toplar:

| Alan | Ne demek | Neyi etkiler |
|---|---|---|
| **Şubeler** | Firmanızın organizasyon birimleri (merkez, fabrika, ikinci lokasyon…) | Kasa defterleri, banka hesapları, depolar ve tüm fiş kayıtları bir şubeye bağlanır |
| **Ayarlar** | Şirket geneli tercihler (ör. satış paket görünümü) | Belge ekranlarının davranışı, kısayollar |
| **Kullanıcılar** | Firmanız altında giriş yapacak kişiler | Kimin sisteme erişebileceği; ana yönetici / alt kullanıcı ayrımı |
| **Güvenlik** | Hesabınızın parola ve e-posta güvenliği | Kendi oturumunuzun güvenliği (parola değiştirme, e-posta doğrulama) |

> **ℹ️ Süreç notu — yeni firmada başlangıç.** Yeni açılan firma **1 merkez şube** (kod `MAIN`, ad “Merkez”) ve **1 yönetici kullanıcı** ile gelir. Mal kabul, kasa ve depo akışlarının çalışması için önce bu şubeyi (ve gerekiyorsa ek şubeleri/depoları) doğrulamak önerilir. Kurulum sırası için bkz. [00 · Başlangıç](00-baslangic.md).

---

## Ekranlar

| Ekran | Menü yolu | Ne için |
|---|---|---|
| Şube Yönetimi | `/dashboard/accounting/subeler` | Şubeleri görme, ekleme, düzenleme, merkez atama, pasifleştirme |
| Ayarlar (Genel) | `/dashboard/settings` | Ayar bölümlerine erişim, kısayollar, profili yenileme |
| Satış Paket Görünümü | `/dashboard/settings/satis-paket` | Satış belgelerinde paket bileşenlerinin görünüm tercihleri |
| Kullanıcılar | `/dashboard/settings/kullanicilar` | Alt kullanıcı ekleme, kullanıcı listesi ve rolleri |
| Güvenlik | `/dashboard/security` | Parola değiştirme, e-posta doğrulama, e-posta değiştirme |

Ayarlar, Kullanıcılar, Satış paket ve Güvenlik ekranlarının üstünde ortak bir **sekme çubuğu** bulunur; bu dört bölüm arasında tek tıkla geçebilirsiniz.

---

## Şubeler (adım adım)

Şube, firmanızın bir organizasyon/lokasyon birimidir. Her firmada en az bir şube (**merkez**) vardır. Kasa, banka, depo ve fiş kayıtları bir şubeye bağlandığı için, ikinci bir lokasyon/fabrika açtığınızda onu ayrı bir şube olarak tanımlarsınız.

![Şube yönetimi](screenshots/80-subeler.png)

Ekranın üstünde toplam şube, aktif sayısı ve merkez şube özetlenir. Tablo; sıra, kod, şube adı, durum ve işlem düğmelerini gösterir. Arama kutusundan koda/ada/açıklamaya göre süzebilir; **Hepsi / Aktif / Pasif / Merkez** filtreleriyle daraltabilirsiniz.

**Yeni şube nasıl eklenir? — “Yeni Şube” düğmesi:**

1. **Kod.** Benzersiz, büyük harfe çevrilen kısa kod (ör. `MAIN`, `BURSA`, `IZMIR`). **Kod oluşturulduktan sonra değiştirilemez**, bu yüzden baştan doğru seçin.
2. **Şube adı.** Görünen ad (ör. “Bursa Fabrika”). Zorunlu.
3. **Açıklama.** Opsiyonel; şubenin amacı/lokasyonu.
4. **Sıra No.** Listedeki gösterim sırası.
5. **Durum.** *Aktif* (kayıt alabilir) veya *Pasif* (yalnız okuma).
6. **Merkez (varsayılan) şube olarak ata.** İşaretlerseniz yeni cari, fiş ve kasa kayıtlarında bu şube ön seçili gelir.
7. **Şube Oluştur** ile kaydedin.

**Merkez (varsayılan) şube kavramı:**

- Aynı anda **yalnızca bir şube merkez** olabilir. Bir şubeyi merkez yaptığınızda eski merkez otomatik olarak normal şubeye düşer.
- Firmanın **ilk** şubesi oluşturulurken otomatik olarak merkez atanır.
- Merkez şube; yeni kayıt açtığınız ekranlarda (cari, fiş, kasa) **ön seçili** gelir — böylece her seferinde şube seçmek zorunda kalmazsınız.
- Tablodaki **bayrak (⚑) düğmesi** ile bir şubeyi hızlıca merkez yapabilirsiniz.

**Şube düzenleme ve pasifleştirme:**

- **Kalem (✎) düğmesi** düzenleme modalını açar; ad, açıklama, sıra, durum ve merkez bayrağını değiştirebilirsiniz (kod hariç).
- **Şube silme yoktur.** Kullanmadığınız şubeyi **pasif** yaparsınız. Pasif şubede mevcut kayıtlar görüntülenir ama **yeni hareket girilemez**.

> **⚠️ Dikkat — şube tüm modülleri etkiler.** Kasa defterleri, banka hesapları, depo lokasyonları ve fiş kayıtları seçilen şubeye bağlanır. Bir şubeyi pasifleştirmeden önce ona bağlı aktif kasa/banka/depo olup olmadığını gözden geçirin; pasif şubeye yeni kasa hareketi veya fiş açamazsınız.

> **ℹ️ Süreç notu — şube ile depo farkı.** Şube organizasyon birimidir; **depo** ise fiziksel stok lokasyonudur ve Malzeme & Stok modülünde tanımlanır (bkz. [02 · Malzeme, BOM & Stok](02-malzeme-bom-stok.md)). Yeni firmada mal kabul ve stok akışının çalışması için hem merkez şubenin hem de en az bir deponun tanımlı olması gerekir.

---

## Ayarlar

**Ayarlar** (`/dashboard/settings`) şirket tercihlerinin ve güvenlik bağlantılarının toplandığı merkezdir. Üstteki sekme çubuğundan **Genel · Kullanıcılar · Satış paket · Güvenlik** bölümlerine geçersiniz. Genel sayfada ayrıca **kısayol kartları** bulunur (sıralarını ve görünürlüklerini düzenleyebilirsiniz) ve **Yenile** düğmesi profil bilgilerinizi sunucudan tazeler.

![Ayarlar](screenshots/81-ayarlar.png)

### Satış paket görünümü

**Satış Paket Görünümü** (`/dashboard/settings/satis-paket`), satış belgelerinde **paket (set) ürünlerin bileşenlerinin** nasıl görüneceğini belirleyen tercihlerdir. Beş açık/kapalı seçenek vardır:

- Sipariş ekranında paket bileşenleri
- Sipariş çıktısında paket bileşenleri
- Faturada paket bileşenleri
- Bileşen birim fiyatı düzenlenebilsin
- Paket toplam / kümüle fiyat düzenlenebilsin

> **ℹ️ Süreç notu — varsayılanlar belgeye kopyalanır.** Buradaki seçimler **yalnızca yeni oluşturulan satış siparişlerine** varsayılan olarak kopyalanır; ayarı değiştirmeniz **mevcut siparişleri etkilemez**. Yani bir siparişi açtığınızda o siparişin görünüm bayrakları, oluşturulduğu andaki ayardan gelir.

---

## Kullanıcı yönetimi

**Kullanıcılar** (`/dashboard/settings/kullanicilar`) ekranı, firmanız altında sisteme giriş yapacak kişileri yönetir.

![Kullanıcılar](screenshots/82-kullanicilar.png)

**Kimler bu ekranı kullanabilir?** Yalnızca **ana yönetici** (firmayı ilk kaydeden hesap) veya **yönetici (süper kullanıcı)** kullanıcı listeleyip ekleyebilir. Alt kullanıcılar bu ekranı açtığında “yalnızca ana yönetici/süper kullanıcı ekleyebilir” uyarısı görür.

**Roller — listede görünen üç seviye:**

| Rol | Ne demek |
|---|---|
| **Ana yönetici** | Firmayı kayıt eden ilk hesap; her firmada bir tanedir |
| **Yönetici** | Süper kullanıcı yetkisi verilmiş hesap; kullanıcı yönetebilir |
| **Alt kullanıcı** | Standart çalışan hesabı |

**Yeni alt kullanıcı ekleme:**

1. **Ad soyad** girin (en az 2 karakter).
2. **E-posta** girin. E-posta sistem genelinde **benzersiz** olmalıdır (başka bir firmada dahi aynı e-posta ikinci kez kullanılamaz).
3. **Şifre** ve **şifre tekrar** belirleyin. İki alan birbirini tutmalıdır.
4. **Kullanıcı oluştur** ile kaydedin. Kullanıcı, belirlediğiniz şifreyle hemen giriş yapabilir.

> **📌 Şifre kuralı.** Şifre **en az 8 karakter** olmalı ve **bir küçük harf, bir büyük harf, bir rakam ve bir özel karakter** (ör. `! @ #`) içermelidir. Bu kuralı geçmeyen şifre kaydedilmez.

Eklenen kullanıcı her zaman **alt kullanıcı** olarak açılır; bu ekrandan bir kullanıcıya yönetici/süper kullanıcı yetkisi atanamaz. Liste; kullanıcının adı, e-postası, rolü, durumu (Aktif/Pasif) ve oluşturma tarihini gösterir; parolasını değiştirmesi beklenen kullanıcıda “Şifre değişecek” etiketi görünür.

> **⚠️ Dikkat — koltuk (seat) limiti.** Firmanızın lisansı belirli sayıda **aktif** kullanıcıya izin verir. Aktif kullanıcı sayısı limite ulaştığında yeni **aktif** kullanıcı eklemek engellenir (“Aktif kullanıcı limiti dolu” uyarısı). Bu durumda ya bir kullanıcıyı pasifleştirin ya da lisans limitinizin artırılmasını talep edin.

---

## Güvenlik

**Güvenlik** (`/dashboard/security`) ekranı **kendi hesabınızın** güvenlik işlemlerini toplar. Üç sekmesi vardır: **Mail doğrulama · Şifreyi değiştir · E-posta değiştir**.

![Güvenlik](screenshots/83-guvenlik.png)

- **Mail doğrulama.** Kayıtlı e-posta adresinize doğrulama kodu gönderir. Gelen kodu kutulara girip (veya yapıştırıp) doğrulamayı tamamlarsınız. E-postanız zaten doğrulanmışsa ekran bunu bildirir.
- **Şifreyi değiştir.** E-postanıza gelen kodla yeni parolanızı belirlersiniz. Yeni parola da yukarıdaki karmaşıklık kuralına uymalıdır.
- **E-posta değiştir.** Yeni e-posta adresinizi yazar, kodu **yeni adrese** gönderir ve doğrulayarak hesabınızın e-postasını güncellersiniz.

> **ℹ️ Süreç notu — kod ile doğrulama.** Güvenlik işlemleri e-postaya gönderilen **6 haneli, kısa süre geçerli bir kod** ile yapılır. Kod yalnızca bir kez kullanılır ve süresi dolduğunda yenisini istemeniz gerekir.

Giriş ekranındaki **“Parolamı unuttum”** bağlantısı ise oturum açmadan parola sıfırlama isteği göndermenizi sağlar (bkz. [00 · Başlangıç](00-baslangic.md)).

---

## Süreç kuralları ve doğrulamalar

Aşağıdakiler sistemde zorlanır; ihlalde işlem engellenir:

- **Şube kodu benzersiz** ve **oluşturulduktan sonra değiştirilemez**; kaydederken büyük harfe çevrilir.
- **Tek merkez kuralı:** aynı anda yalnızca bir şube merkez olabilir; yeni merkez atandığında eskisi otomatik düşer. İlk şube otomatik merkez olur.
- **Şube silme yok:** yalnız pasifleştirme. Pasif şubeye yeni hareket girilemez.
- **Kullanıcı ekleme yetkisi:** yalnız ana yönetici veya süper kullanıcı. Alt kullanıcı ekleyemez.
- **E-posta benzersiz (global):** aynı e-posta sistemde ikinci bir hesaba verilemez.
- **Şifre politikası:** min 8 karakter + küçük/büyük harf + rakam + özel karakter.
- **Koltuk limiti:** aktif kullanıcı sayısı lisans limitine ulaşınca yeni aktif kullanıcı eklenemez.
- **Satış paket ayarı** belge oluşturulurken kopyalanır; sonradan değiştirmek mevcut belgeleri değiştirmez.

---

## Diğer süreçlere etkisi

| Nereye | Nasıl |
|---|---|
| **Finans / Kasa & Banka** | Kasa defterleri ve banka hesapları bir şubeye bağlıdır; şube pasifse yeni kasa/banka kaydı açılamaz. Merkez şube fiş ekranlarında ön seçili gelir. |
| **Stok / Depo** | Depo lokasyonları şube kapsamında çalışır; mal kabul ve stok hareketleri şubeye/depoya bağlanır. |
| **Cari** | Yeni cari kaydında merkez şube ön seçili gelir; cari şube kapsamıyla ilişkilendirilebilir (bkz. [01 · Cari Yönetimi](01-cari-yonetimi.md)). |
| **Satış** | Satış paket görünüm ayarı yeni siparişlere kopyalanır; paket bileşenlerinin ekranda/çıktıda/faturada görünürlüğünü belirler (bkz. [05 · Satış](05-satis.md)). |
| **Giriş / Oturum** | Kullanıcı oluşturma/pasifleştirme doğrudan girişleri etkiler; pasif kullanıcı giriş yapamaz. Parola/e-posta değişiklikleri oturum güvenliğini yönetir. |

---

## Sık karşılaşılan durumlar

- **“Şube kodu zaten var” hatası:** Aynı kodla ikinci şube açılamaz; farklı bir kod girin.
- **Şube kodunu değiştiremiyorum:** Kod oluşturulduktan sonra kilitlidir; yanlışsa şubeyi pasifleştirip doğru kodla yenisini açın.
- **“Aktif kullanıcı limiti dolu” uyarısı:** Koltuk limitiniz dolmuş; bir kullanıcıyı pasifleştirin veya limit artışı talep edin.
- **Kullanıcı ekleme ekranı açılmıyor / uyarı çıkıyor:** Bu ekranı yalnız ana yönetici veya süper kullanıcı kullanabilir.
- **“Bu e-posta adresi zaten kayıtlı”:** E-posta sistemde başka bir hesapta kullanılıyor; farklı bir adres girin.
- **Şifre kabul edilmiyor:** Karmaşıklık kuralını (8+ karakter, küçük/büyük harf, rakam, özel karakter) ve iki şifre alanının eşleştiğini kontrol edin.
- **Yeni siparişte paket bileşenleri beklediğim gibi görünmüyor:** Görünüm bayrakları sipariş oluşturulduğu anda kopyalanır; ayarı değiştirseniz bile mevcut sipariş eski ayarını taşır — yeni sipariş açın.
- **Fiş/kasa ekranında yanlış şube ön seçili:** Merkez (varsayılan) şubeyi Şube Yönetimi’nden doğru şubeye atayın.
