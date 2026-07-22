# 00 · Başlangıç

Bu bölüm, RUN ERP’ye ilk girişinizi, ekranın genel düzenini ve tüm modüllerde geçerli olan ortak kavramları anlatır. Diğer modüllere geçmeden önce buradaki kavramları bilmek işinizi kolaylaştırır.

---

## Giriş (login)

Uygulamaya e-posta ve parolanızla girersiniz. İlk kez giriş yapıyorsanız veya yönetici parolanızı sıfırladıysa, sistem **parola değiştirmenizi** isteyebilir.

![Giriş ekranı](screenshots/00-login.png)

- **Parolamı unuttum:** Giriş ekranındaki bağlantıdan sıfırlama isteği gönderebilirsiniz.
- **Parola değiştirme:** Giriş sonrası profil/ayarlardan parolanızı güncelleyebilirsiniz.

> **Çok firmalı (multi-tenant) yapı.** Her firma kendi verisiyle yalıtılmıştır; bir firmanın kullanıcısı yalnızca kendi firmasının verisini görür. Giriş yaptığınız hesap hangi firmaya bağlıysa o firmanın ERP’si açılır.

---

## Ekran düzeni

Giriş yapınca **Genel Bakış (kokpit)** karşılar. Ekran üç ana bölgeden oluşur:

![Genel bakış](screenshots/01-genel-bakis.png)

- **Sol menü (sidebar):** Tüm modüller gruplar hâlinde. Bir grubu açınca alt ekranlar listelenir.
- **Üst bar:** Firma/kullanıcı, arama ve hızlı işlemler.
- **İçerik alanı:** Seçtiğiniz ekran. Kokpitte açık işler, finans özeti ve hızlı erişim kartları görünür.

**Menü grupları** (bu rehberin bölümleriyle eşleşir):

| Grup | İçerik | Rehber bölümü |
|---|---|---|
| Ana Sayfa | Genel bakış / kokpit | [00](00-baslangic.md) |
| Cari Yönetimi | Müşteri/tedarikçi kartları, cari fişleri | [01](01-cari-yonetimi.md) |
| Malzeme & BOM | Malzemeler, gruplar, depolar, reçete, stok | [02](02-malzeme-bom-stok.md) |
| Satınalma | Talep, sipariş, mal kabul, fatura | [03](03-satinalma.md) |
| Üretim | Üretim emirleri, planlama, terminal | [04](04-uretim.md) |
| Satış | Teklif, sipariş, teslimat, fatura, iade | [05](05-satis.md) |
| Finans / Çek | Kasa, banka, virman, çek, POS | [06](06-finans-cek-pos.md) |
| e-Belge | e-Fatura / e-Arşiv / e-İrsaliye | [07](07-e-belge.md) |
| Sistem / Yapılandırma | Şubeler, ayarlar, kullanıcılar | [08](08-yapilandirma-sistem.md) |

---

## Tüm modüllerde geçerli ortak kavramlar

### Belge akışı zincirlidir
İş belgeleri birbirini besler. En tipik iki zincir:

- **Satış:** Teklif → Sipariş → Teslimat → Fatura
- **Satınalma:** Talep → Sipariş → Mal Kabul → Fatura

Sonraki belge, öncekinden müşteri/tedarikçi, kalem ve miktarları **taşır**; sıfırdan yazmazsınız. Bir kalem birden çok adımda kısmi ilerleyebilir (örn. siparişin bir kısmı teslim edilir).

### Belge durumları
Belgeler bir **durum makinesi** izler (örn. Taslak → Onaylı → Kapalı). Durum, belgenin satırlarından **otomatik hesaplanır**; elle “kapandı” diyemezsiniz — ilgili işlemi (teslimat, fatura vb.) yaparsınız, durum kendiliğinden ilerler.

### Stok ancak süreçten değişir
Stok bakiyesi elle yazılmaz. Her giriş/çıkış bir **hareket** olarak koda bağlı doğar (mal kabul 101, üretim 261/131, satış 601…). Yalnızca sayım/düzeltme gibi belirli türler elle girilebilir. Böylece stok her zaman belgelerle izlenebilir.

### Silme yok — pasifleştirme var
Cari, malzeme, grup gibi ana veriler **silinmez**. Kullanımdan kaldırmak için **pasif** yaparsınız: yeni belgeye eklenemez ama geçmişi ve bakiyesi korunur.

### Para birimi ve döviz
Belgeler farklı para biriminde (TRY/USD/EUR/GBP) düzenlenebilir. Kur, işlem tarihine göre otomatik gelir; finans ve cari bakiyesi şirket para birimine (TRY) çevrilerek toplanır.

---

## İlk kurulum sırası (yeni firma)

Yeni açılan firma; 9 birim (ADET, KG, G, M, M², M³, LT, PK, KOLİ), 1 merkez şube ve 1 admin kullanıcıyla gelir. Önerilen kurulum sırası:

1. **Şube / depo** kontrolü → [08](08-yapilandirma-sistem.md), [02](02-malzeme-bom-stok.md)
2. **Malzeme grupları / ek birimler** → [02](02-malzeme-bom-stok.md)
3. **Cariler** (müşteri + tedarikçi) → [01](01-cari-yonetimi.md)
4. **Malzemeler** → [02](02-malzeme-bom-stok.md)
5. Üretim varsa **reçete (BOM)** → [02](02-malzeme-bom-stok.md)
6. Operasyon: **satınalma → üretim → satış → finans**

> Kolaydan zora ilerleyin: önce birkaç cari ve malzeme açıp küçük bir satınalma–satış turu yapmak, sistemin akışını görmenin en hızlı yoludur. Demo hesabı (`test@ofu.com`) bu turu tamamlanmış hâliyle içerir.
