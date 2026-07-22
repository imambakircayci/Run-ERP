# 01 · Cari Yönetimi (Müşteri & Tedarikçi)

> **Cari**, birlikte iş yaptığınız her firmanın/kişinin kartıdır: müşteriler, tedarikçiler ve personel. Tüm iş zinciri (satış, satınalma, finans) bu kartlara bağlanır. **İlk kurulum adımı carilerinizi tanımlamaktır** — bir malzeme satın almadan veya satmadan önce karşı tarafın cari kartı olmalıdır.

İlgili menü: **Cari Yönetimi → Cari Listesi**. Ekran yolu: `/dashboard/cari`.

---

## Ne işe yarar?

Bir cari kartı üç rolü aynı anda taşıyabilir; en az biri seçilmek zorundadır:

| Rol | Ne demek | Nerede kullanılır |
|---|---|---|
| **Müşteri** | Ona satış yaparsınız | Satış teklifi, siparişi, faturası; alacak bakiyesi |
| **Tedarikçi** | Ondan alım yaparsınız | Satınalma siparişi, mal kabul, tedarikçi faturası; borç bakiyesi |
| **Personel** | Kendi çalışanınız | Satınalma **talebini** açan kişi olarak |

> **Önemli:** Aynı firma hem müşteri hem tedarikçi olabilir (ondan da alır, ona da satarsınız). Tek kart açar, iki rolü de işaretlersiniz. Kart ikiye bölünmez; bakiyesi tek yerde toplanır.

Cari **bakiyesi kartta tutulmaz** — her görüntülemede finanstaki onaylı fişlerden (fatura, tahsilat, ödeme) yeniden hesaplanır. Yani cari her zaman gerçek muhasebe hareketleriyle tutarlıdır.

---

## Ekranlar

| Ekran | Menü yolu | Ne için |
|---|---|---|
| Cari Listesi | `/dashboard/cari` | Tüm carileri görme, arama, üstte alacak/borç/net özet |
| Yeni Cari | `/dashboard/cari/yeni` | Yeni cari kartı oluşturma |
| Cari Görüntüle / Düzenle | `.../goruntule/[id]`, `.../duzenle/[id]` | Tek carinin detayı, kartı güncelleme |
| Yeni Cari Fiş | `/dashboard/cari/fis-yarat` | Elle cari borç/alacak/virman fişi |
| Cari Fişleri | `/dashboard/cari/fis-kayitlari` | Girilen cari fişlerinin listesi |
| Yaşlandırma Raporu | `/dashboard/cari/yaslandirma` | Alacak/borcun vade yaşına göre dağılımı |

---

## Cari Listesi

Liste, tüm iş ortaklarını tek yerde gösterir. Üstteki kartlar toplam **alacak / borç / net bakiye**yi özetler; satırlarda cari kodu, ünvan, roller ve bakiye görünür. Arama kutusundan koda/ünvana/vergi numarasına göre süzebilirsiniz.

![Cari listesi](screenshots/10-cari-liste.png)

---

## Adım adım: Yeni cari nasıl açılır?

**Cari Listesi → “Yeni Cari”** düğmesiyle forma girilir (`/dashboard/cari/yeni`).

![Yeni cari formu](screenshots/11-cari-yeni.png)

1. **Rol seçimi (üstteki üç kart).** *Müşteri*, *Tedarikçi*, *Personel* kartlarından en az birini seçin. İşaretlediğiniz her rol, ilgili genişletme bölümünü (aşağıda) açar. Sağdaki **Kart Önizleme** ve **Kontrol Listesi** girdilerinizi anlık doğrular.
2. **Genel Bilgiler.** *Cari Unvanı* (firma için zorunlu) ve **Vergi No / TCKN** girilir — bu ikisi zorunludur; iletişim/adres/finans sonradan da güncellenebilir.
   - **Kurum:** *Cari Unvanı* zorunlu; VKN 10 hane / TCKN 11 hane olabilir.
   - **Şahıs:** ad + soyad zorunlu; TCKN 11 hane.
3. **Hesap Grubu.** Cari kodu grubu (ör. *YIGD — Yurtiçi Grup Dışı*). Bu, otomatik üretilen kodun aralığını (ilk hanesini) belirler.
4. **Cari Kodu.** Alan varsayılan olarak **hesap grubuna göre otomatik türetilir** (“Otomatik — hesap grubuna göre türetildi”). Elle değiştirecekseniz aşağıdaki kod kuralına uyun.
5. **İletişim & Vergi.** Telefon, e-posta, web; vergi dairesi, MERSİS, ticaret sicil no.
6. **Adresler.** Bir veya daha çok adres; biri **varsayılan teslimat** olarak işaretlenir. Adres tipi, il/ilçe seçilir.
7. **İlgili kişiler.** Muhatap kişiler (satınalma müdürü vb.), biri varsayılan.
8. **Müşteri genişletmesi** (müşteri rolü seçiliyse): vade günü, iskonto oranı, **kredi limiti** ve para birimi, **satışa kapalı** bayrağı.
9. **Satıcı genişletmesi** (tedarikçi rolü seçiliyse): temin süresi, **banka bilgileri (IBAN/SWIFT)**, **satınalmaya kapalı** bayrağı.
10. **Şube kapsamı.** Cari tüm şubelerde mi geçerli, yoksa seçili şubelerde mi.
11. **“Cari Kartı Oluştur”.** Doğrulama geçerse kart oluşur ve listeye düşer. (“Taslak Kaydet” ile yarım bırakabilirsiniz.)

> **📌 Cari kodu kuralı (elle kod girerseniz).**
> Kod **tam 10 karakter**, yalnızca **büyük harf/rakam**, ve **son karakteri rakam** olmalıdır (örn. `1000000001`). Harfle biten veya 10 haneden farklı kod reddedilir. En kolayı: alanı otomatik türetilen hâliyle bırakmak — sistem hesap grubuna göre uygun sıradaki numarayı üretir.

---

## Alan alan: zorunluluklar ve kurallar

Aşağıdakiler formda doğrulanır; hatalı girişte kayıt engellenir:

- **En az bir rol** seçilmeli. Hiç rol yoksa kayıt olmaz.
- **Kurum** ise ünvan zorunlu, ad/soyad yasak; VKN 10 hane / TCKN 11 hane olabilir. **Şahıs** ise ad+soyad zorunlu, ünvan yasak, TCKN 11 hane.
- **VKN/TCKN benzersizdir** — aynı numara ikinci bir cariye girilemez.
- **Müşteriyi “satışa kapalı”** yaparsanız *sebep* zorunludur; aynı şekilde **tedarikçiyi “satınalmaya kapalı”** yaparsanız *sebep* zorunludur.
- **Kredi limiti** para birimiyle birlikte tutulur. Kredi limiti ve kredi bloğu satış siparişi **onayında** kontrol edilir (kart açarken değil).
- **Banka bilgisi:** IBAN `TR` + 24 hane; SWIFT 8 veya 11 karakter; MERSİS 16 hane.

---

## Cari kartı güncelleme, pasifleştirme

- **Kartı düzenlemek** (rol ekleme, blok bayrağı, adres, kredi limiti değiştirme): **Düzenle** ekranından tüm kart yeniden kaydedilir.
- **Cari silme yoktur.** Kullanmadığınız cariyi **pasif** yaparsınız (durum = Pasif). Pasif cari yeni satış/satınalma belgesine **eklenemez**, ama geçmiş belgeleri ve bakiyesi korunur.

> **ℹ️ Süreç notu — rol ve blok değişikliği.** Bir carinin rolünü veya “satışa/satınalmaya kapalı” bayrağını değiştirmek kartın tümünü yeniden kaydetmeyi (Düzenle) gerektirir; hızlı/kısmi güncelleme yalnızca durum, iletişim ve kredi alanlarını kapsar.

---

## Cari fişleri ve bakiye

Cari bakiyesi normalde **belgelerden otomatik** oluşur: satış faturası alacak, satınalma faturası borç, kasa/banka tahsilatı bakiyeyi kapatır. Bunun dışında **elle cari fişi** de girebilirsiniz:

- **Yeni Cari Fiş** (`/dashboard/cari/fis-yarat`): cari borç, cari alacak veya **cari virman** (bir cariden diğerine aktarım) fişi.
- **Cari Fişleri** (`/dashboard/cari/fis-kayitlari`): girilen fişlerin listesi.

![Yeni cari fiş](screenshots/12-cari-fis-yarat.png)

Bakiye hesabı: **borç − alacak**. Yalnızca **onaylı** fişler bakiyeye girer. Döviz fişleri şirket para birimine (TRY) çevrilerek toplanır.

---

## Yaşlandırma raporu

**Yaşlandırma** (`/dashboard/cari/yaslandirma`), her carinin alacak/borcunu **vade yaşına** göre gruplar (ör. 0–30, 31–60, 61–90, 90+ gün). Vadesi geçmiş alacaklarınızı ve riskli carileri bir bakışta görürsünüz.

![Yaşlandırma raporu](screenshots/14-cari-yaslandirma.png)

---

## Diğer süreçlere etkisi

Cari, iş zincirinin dört yerine bağlanır:

| Nereye | Nasıl |
|---|---|
| **Satış** | Yalnızca **müşteri** rollü ve **aktif** cari satış belgesine eklenebilir; “satışa kapalı” engellenir. Kredi limiti/blok, sipariş **onayında** kontrol edilir. |
| **Satınalma** | Yalnızca **tedarikçi** rollü ve **aktif** cari satınalma siparişi/mal kabulüne eklenebilir; “satınalmaya kapalı” engellenir. |
| **Satınalma talebi** | Talebi açan kişi yalnızca **personel** rollü cari olabilir. |
| **Finans** | Fatura/tahsilat/ödeme fişleri carinin bakiyesini oluşturur. Bakiye kartta değil, fişlerden türetilir. |

> **⚠️ Dikkat — güzergaha göre farklı kontrol.** “Aktif/rol/blok” kontrolü en sıkı olarak satış siparişi ile satınalma siparişi/mal kabulünde uygulanır. Elle finans fişlerinde ve serbest fatura yolunda yalnızca **rol** kontrol edilir; pasif/bloklu bir cariyi elle fişe eklemek isterseniz sistem her yolda aynı katılıkta durdurmayabilir. Operasyonel kural: **pasifleştirdiğiniz cariyle yeni işlem açmayın.**

---

## Sık karşılaşılan durumlar

- **“Partner kodu 10 karakter olmalı…” hatası:** Kodunuz 10 haneli değil ya da harfle bitiyor. “Sıradaki kod” önerisini kullanın.
- **“En az bir rol seçilmelidir”:** Müşteri/Tedarikçi/Personel’den birini işaretleyin.
- **“Bu VKN/TCKN zaten kullanılıyor”:** Aynı vergi numarası başka bir caride var; mevcut kartı kullanın.
- **Cariyi listede bulamıyorum:** Pasif olabilir; liste filtrelerini kontrol edin.
- **Bakiye beklediğim gibi değil:** Bakiye yalnızca **onaylı** fişlerden gelir; taslak/onaysız fiş bakiyeye girmez.
