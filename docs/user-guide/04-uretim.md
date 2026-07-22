# 04 · Üretim

> **Üretim emri**, bir mamulü (bitmiş ürün) reçetesine (BOM) göre üretme talimatıdır. Emri açtığınızda reçete **o an dondurulur** (snapshot); emri **serbest bırakıp** üretim başlar; her teyitte bileşenler stoktan **otomatik düşer**, üretilen mamul stoğa **otomatik girer**. Böylece üretim, elle stok girişi gerektirmeden defterle her zaman tutarlı kalır.

İlgili menü: **Üretim → Üretim kokpiti**. Ekran yolu: `/dashboard/production`.

---

## Ne işe yarar?

Üretim modülü, “hangi mamulü, ne kadar, hangi reçeteyle üreteceğim ve üretince stok nasıl değişir?” sorusunu yönetir. İki kaynaktan emir doğar:

| Kaynak | Nasıl oluşur | Nerede yönetilir |
|---|---|---|
| **Manuel** | Siz elle açarsınız (mamul + miktar) | Üretim kokpiti → **Yeni emir** |
| **Satış siparişi** | Üretim tedarikli bir mamul satıldığında, sipariş onayı/ihtiyaç planı **otomatik PLANNED emir** açar | **Üretim planlama** (satış-planlı emirler) |

Emrin merkezinde **reçete snapshot’ı** vardır: emir açıldığı anda mamulün etkin reçetesi ve bileşen listesi emre kopyalanır. Reçeteyi sonradan değiştirseniz bile **açık emir etkilenmez** — emir kendi dondurulmuş listesinden çalışır. Bu, doğru ERP davranışıdır.

Emir bir **yaşam döngüsü** izler: *Planlı → Serbest → (Kısmen) Teyitli → Tamamlandı*. Stok hareketleri yalnızca **teyit** anında oluşur.

---

## Ekranlar

| Ekran | Menü yolu | Ne için |
|---|---|---|
| Üretim kokpiti | `/dashboard/production` | Tüm emirler üç kolonda (Bekleyenler / Üretimde / Tamamlandı); detay çekmecesi, hızlı teyit, siparişten plan |
| Yeni üretim emri | `/dashboard/production/yeni` | Manuel emir açma (mamul + miktar + depo + hedef tarih) |
| Üretim planlama | `/dashboard/production/uretim-planlama` | Satış kaynaklı **PLANNED** emirleri listeleme ve **serbest bırakma** (release) |
| Saha terminali | `/dashboard/production/terminal` | Operatörün barkod okutarak birim/emir teyidi |
| Toplu teyit | `/dashboard/production/toplu-teyit` | Birden çok açık emrin kalanını tek işlemde teyit |
| Satış-planlı emirler | `/dashboard/production/satis-planli-emirler` | Satış siparişinden doğan emirler — **üretim planlama ekranına yönlendirir** (aynı ekran) |

> **ℹ️ Süreç notu.** “Satış-planlı emirler” ile “Üretim planlama” **aynı ekrandır**; eski `satis-planli-emirler` adresi otomatik olarak `uretim-planlama` ekranına yönlenir. Kokpitteki ayrıca **Plan ekranı** ve **Satış talepleri** düğmeleri, bir siparişin üretim planı ağacını ve satış kaynaklı talepleri görüntülemek içindir.

---

## Üretim kokpiti

Kokpit, tüm üretim emirlerini iş durumuna göre üç kolonda gösterir:

- **Bekleyenler** — henüz serbest bırakılmamış `PLANNED` emirler.
- **Üretimde** — serbest bırakılmış (`RELEASED`) ve kısmen teyitli (`PARTIALLY_CONFIRMED`) emirler.
- **Tamamlandı / İptal** — `COMPLETED` ve `CANCELLED` emirler.

Her kartta mamul, emir no, barkod, planlanan/teyit miktarı ve varsa bağlı satış siparişi görünür. Karta tıklayınca sağdan **detay çekmecesi** açılır; buradan **Serbest bırak**, **Teyit ver** ve **İptal (teyitsiz)** işlemlerini yapabilirsiniz. Üstteki **Siparişten plan** kutusuna bir satış siparişi seçip “Planı çalıştır” derseniz, o siparişten üretim emirleri türetilir.

![Üretim kokpiti — süreçler](screenshots/40-uretim-surecler.png)

---

## Üretim emrinin yaşam döngüsü

Bir emir, aşağıdaki durumları sırayla geçer. Her geçiş belirli bir kurala bağlıdır; durumu elle “ileri sarmak” mümkün değildir — ilgili işlemi yaparsınız, durum kendiliğinden ilerler.

| Durum | Anlamı | Nasıl ilerler |
|---|---|---|
| **PLANNED** (Planlı) | Emir açıldı, reçete snapshot alındı; üretim henüz başlamadı | **Serbest bırak** ile RELEASED’a geçer |
| **RELEASED** (Üretimde) | Serbest bırakıldı; alt ihtiyaçlar (alt üretim / satınalma talebi) türetildi | **Teyit** ile ilerler |
| **PARTIALLY_CONFIRMED** (Kısmen teyitli) | Planlanan miktarın bir kısmı teyit edildi | Kalan teyit edilince COMPLETED olur |
| **COMPLETED** (Tamamlandı) | Planlanan miktarın tamamı teyit edildi | Son durum |
| **CANCELLED** (İptal) | Emir iptal edildi | Yalnız **teyitsiz** emirlerde mümkün |

### 1) Emir açılır → PLANNED

Emir oluşurken mamulün etkin reçetesi bulunur, bileşenler ve miktarları emre **kopyalanır (snapshot)**. Tam sayı plan miktarınca **birim barkodları** da üretilir (örn. 10 adet plan → 10 birim barkodu). Reçetesi olmayan bir mamul için emir açılmaz.

### 2) Serbest bırakma → RELEASED

**Üretim planlama** ekranından ya da kokpit çekmecesinden emir serbest bırakılır. Bu anda sistem, reçetedeki her bileşen için ihtiyacı planlar:

- Üretilecek alt-bileşenler için **alt üretim emri** açılabilir (yalnızca satış bağlı emirlerde),
- Satın alınacak bileşenler için **onaylı satınalma talebi (SAT)** oluşturulabilir,
- Stoğu yeterli bileşenler “karşılandı” işaretlenir.

![Üretim planlama — serbest bırakma ve ihtiyaç özeti](screenshots/42-uretim-planlama.png)

### 3) Teyit → 261 çıkış / 131 giriş

Üretim gerçekleştikçe **teyit** verilir. Teyit anında sistem stok defterine iki hareket basar:

- **261** — bileşenlerin stoktan **çıkışı** (tüketim),
- **131** — üretilen mamulün stoğa **girişi**.

Bu hareketler **anında ve otomatik** oluşur; elle stok girişi gerekmez. Kısmi teyit desteklenir: planlananın bir kısmı teyit edilince emir `PARTIALLY_CONFIRMED`, tamamı teyit edilince `COMPLETED` olur.

### 4) (Gerekirse) Geri alma → storno

Teyit yanlışsa **teyit storno** ile geri alınabilir: sistem **262** (bileşen iadesi) + **132** (mamul çıkışı) hareketleriyle stoğu eski hâline getirir ve emir `RELEASED`’a döner.

> **⚠️ Dikkat — teyit anında hareket kesinleşir.** Teyit verdiğiniz an bileşenler stoktan düşer, mamul stoğa girer. Teyitli bir emri geri almak **sınırlıdır**: yalnız storno ile mümkündür ve mamul bu arada satılıp sevk edildiyse mamul çıkışı (132) eldeki yetersizlikten dolayı reddedilebilir. Bu yüzden teyidi ancak fiili üretim gerçekleştiğinde verin.

---

## Adım adım: bir üretim turu

### A. Manuel emir açma

**Üretim kokpiti → Yeni emir** (`/dashboard/production/yeni`).

![Yeni üretim emri](screenshots/41-uretim-yeni.png)

1. **Üretilecek mamulü** search help ile seçin. Listede yalnızca tedarik tipi **“üretim”** ya da **“her ikisi”** olan malzemeler görünür.
2. **Miktar** girin (ör. 100). Ondalık girebilirsiniz; ancak birim barkodları yalnız tam sayı kadar üretilir (10,5 → 10 birim barkodu).
3. **Hedef tarih** seçin (opsiyonel).
4. **Şube/Depo** seçin. Emrin tüm bileşen tüketimi ve mamul girişi **bu tek depoda** olur.
5. **Emri oluştur.** Reçete snapshot’ı alınır; emir `PLANNED` olarak kokpitin “Bekleyenler” kolonuna düşer.

### B. Serbest bırakma

Emri kokpit çekmecesinden ya da **Üretim planlama** ekranından **Serbest bırak / Üretime al** ile RELEASED yapın. Ekran, oluşan alt üretim emirlerini, satınalma taleplerini ve bileşen ihtiyaç özetini gösterir.

### C. Teyit (üç yol)

- **Kokpit çekmecesi:** “Teyit miktarı” girip **Teyit ver**. Hızlı, tekli teyit.
- **Saha terminali:** Operatör önce emir barkodunu, sonra birim barkodlarını sırayla okutur. Birim barkodlu emirlerde miktar elle yazılmaz; her okutma bir birim düşer. Birim barkodu olmayan emirlerde “Kalan miktarı teyit et” tek düğmeyle mal girişi yapar.

  ![Saha terminali](screenshots/43-uretim-terminal.png)

- **Toplu teyit:** Birden çok açık emrin kalanını tek seferde kapatın.

  ![Toplu teyit](screenshots/44-uretim-toplu-teyit.png)

### D. Satış-planlı emirler

Üretim tedarikli bir mamul satıldığında, satış siparişi onayı/ihtiyaç planı otomatik **PLANNED** üretim emirleri açar. Bunları **Üretim planlama** ekranında görür, filtreler (belge no, mamul, hedef tarih), tek tek ya da **toplu** serbest bırakırsınız. Termini geçen ve bugün terminli emirler üstteki kartlarda özetlenir.

![Satış-planlı üretim emirleri](screenshots/45-uretim-satis-planli.png)

---

## Süreç kuralları ve doğrulamalar

Aşağıdakiler arka uçta zorlanır; koşul sağlanmazsa işlem reddedilir:

- **Etkin reçete zorunlu.** Mamulün aktif bir BOM’u yoksa emir açılmaz. Emir açılışında reçete `bom_header_id_snapshot` olarak **dondurulur**.
- **Yalnız üretilebilir mamul.** Mamulün tedarik tipi **üretim** ya da **her ikisi** olmalı; dinamik paket (bundle) mamuller üretim akışına giremez. Pasif/üretime kapalı malzeme engellenir.
- **Önce serbest bırak, sonra teyit.** `PLANNED` bir emir **doğrudan teyit edilemez** (“Önce emir serbest bırakılmalı”). Bu kural, serbest bırakmadaki bileşen ihtiyaç planı ve kritik bileşen kontrolünün atlanmasını önler.
- **Yalnız planlı emir serbest bırakılır.** Zaten RELEASED/teyitli bir emir tekrar serbest bırakılamaz.
- **Fazla teyit engeli.** Teyit miktarı kalanı (planlanan − teyit) aşamaz.
- **Yetersiz stokta üretim durur.** Teyit anında her stok yönetimli bileşen için `kullanılabilir = eldeki − rezerve` bakılır; yetersizse ve malzeme “negatif stoğa izinli” değilse teyit **reddedilir** (hiçbir hareket basılmaz). Yani hammadde yoksa mamul üretilemez.
- **Fire (ıskarta) kaydı.** Teyitte fire miktarı girilebilir. Bileşen tüketimi (261) **iyi ürün + fire** üzerinden basılır (fire üretmek için de hammadde harcanır); mamul girişi (131) yalnız iyi ürün kadardır. Toplam fire, planlanan miktarı aşamaz.
- **İptal yalnız teyitsizde.** Bir emir ancak **hiç teyit almamışsa** iptal edilebilir; PLANNED ve RELEASED (teyitsiz) emirler iptal edilebilir, teyit girmiş emir iptal edilemez.

> **ℹ️ Süreç notu — bileşen hep emrin deposunda aranır.** Yeterlilik kontrolü ve 261 tüketimi yalnızca **emrin deposundaki** stoğu görür. Bileşen fiziksel olarak başka bir depodaysa, o depodaki miktar hesaba katılmaz; bileşen “yetersiz” görünüp gereksiz satınalma talebi doğabilir ya da teyit reddedilebilir. Üretim emrini bileşenlerin bulunduğu depoya açmak en sağlıklısıdır.

> **ℹ️ Süreç notu — fire ayrı yield defteri tutmaz.** Fire yalnız emrin `fire toplamı` alanında ve bileşen tüketimine yansıması olarak izlenir; ayrı bir hurda/ıskarta stok kalemi ya da maliyet dağıtımı üretilmez.

---

## Diğer süreçlere etkisi

Üretim, iş zincirinin ortasında durur: reçete + stoktan beslenir, stoğu ve satınalmayı tetikler.

| Nereye / Nereden | Nasıl |
|---|---|
| **Reçete (BOM)** | Emir açılışında etkin reçete snapshot olarak **dondurulur**. Reçete sonradan değişse/pasifleşse açık emir etkilenmez. |
| **Stok — teyit** | Teyit → **261** bileşen çıkışı + **131** mamul girişi (tek işlem, atomik). Storno → **262** / **132**. Yetersiz stok + negatife izin yok → teyit durur. |
| **Stok — kontrol** | Serbest bırakmada kritik bileşen, teyitte tüm bileşenler için `eldeki − rezerve` okunur. |
| **Satınalma** | Serbest bırakmada satın alınacak bileşenler için **onaylı satınalma talebi (SAT)** otomatik oluşur. |
| **Satış (giden)** | Satış siparişi onayı/ihtiyaç planı, üretim tedarikli mamuller için **otomatik PLANNED emir** açar. |
| **Satış (teslimat)** | Üretim teyidi, satış satırının teslimat miktarına **dokunmaz**. Desen: *üret-stokla, ayrıca teslim et.* Üretilen mamul stoğa girer; teslimat ayrı bir adımdır. |

> **⚠️ Dikkat — sipariş iptali ve açık emirler.** Bir satış siparişi iptal edildiğinde yalnız **PLANNED ve teyitsiz** üretim emirleri otomatik iptal edilir. Zaten serbest bırakılmış (RELEASED) ya da teyit almış emirler ve bunlara bağlı alt emir/satınalma talepleri **otomatik temizlenmez** — bunları elle gözden geçirmeniz gerekir.

---

## Sık karşılaşılan durumlar

- **“Önce emir serbest bırakılmalı; planlı emir doğrudan teyit edilemez.”** Emir hâlâ `PLANNED`. Önce **Serbest bırak / Üretime al** deyin, sonra teyit verin.
- **“Yalnızca planlı emirler serbest bırakılabilir.”** Emir zaten RELEASED ya da teyitli. Tekrar serbest bırakma gerekmez.
- **“Teyit miktarı kalanı aşamaz.”** Girdiğiniz miktar, kalan (planlanan − teyit) değerinden büyük. Kalanı ya da daha azını girin.
- **Teyitte “stok yetersiz” (409).** Bileşenin emrin deposundaki kullanılabilir miktarı ihtiyaçtan az. Bileşeni doğru depoya alın ya da malzeme “negatif stoğa izinli” değilse önce stok girişini tamamlayın.
- **“Etkin BOM yok” / emir açılmıyor.** Mamulün aktif reçetesi yok ya da tedarik tipi üretim değil. Reçeteyi tanımlayıp aktifleştirin.
- **Reçeteyi değiştirdim ama açık emir eskisini kullanıyor.** Doğru davranış: emir kendi snapshot’ından çalışır. Yeni reçete yalnız **yeni** açılan emirlerde geçerli olur.
- **İptal edemiyorum.** Emir teyit almış; teyitli emir iptal edilemez. Gerekiyorsa önce **teyit storno** yapın.
- **Toplu teyitte bazı emirler atlandı.** Toplu teyit, uygun olmayan (ör. hâlâ PLANNED) emirleri **sessizce atlar**; gerekçe döndürmez. Bu emirleri önce serbest bırakın.
- **Birim barkodu ondalıkta eksik.** Birim barkodları yalnız **tam sayı** plan kadar üretilir (10,5 → 10 birim). Kalan ondalık, birim barkodu olmadan tek seferde teyit edilir.
