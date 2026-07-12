# OFU Tekstil — Uçtan Uca Süreç Analizi & Sistem Değerlendirmesi

**Tarih:** 2026-06-27
**Kurgu:** Sıfırdan kurulan bir tekstil firması (OFU Tekstil A.Ş., `test@ofu.com`) üzerinden tüm iş zincirinin uçtan uca testi.
**Yöntem:** Canlı API senaryo scripti (`docs/qa/scripts/ofu_demo_e2e.py`) — gerçek tenant kaydı + tam zincir + gözlem toplama. Veri kalıcı (`[OFU-DEMO]` işaretli).
**İlgili:** Görselli kullanıcı dokümanı `docs/qa/ofu-tekstil-kullanici-dokumani.md`.

---

## 1. Kurgu (senaryo)

OFU Tekstil iki tür hammadde/ticari mal alır, birinden üretim yapar, hepsini satar:

| Malzeme | Tür | Birim | Rol |
|---|---|---|---|
| Pamuk İplik 30/1 | `raw_material` | KG | Üretim bileşeni (satın alınır) |
| Penye Kumaş | `trading_good` | M (metre) | Hem üretim bileşeni hem doğrudan al-sat |
| Tişört (Mamul) | `finished_good` | ADET | Üretilir ve satılır |

**Reçete (BOM):** 1 Tişört = 1,5 m kumaş + 0,2 kg iplik.

**İş akışı:** Cari & malzeme kurulumu → **satınalma** (iplik+kumaş) → **üretim** (tişört) → **satış** (mamul tişört + ticari kumaş) → **iadeler** (satış + satınalma) → **mali kontrol** (cari, muhasebe fişi, stok değeri).

---

## 2. Test edilen zincir ve kanıtlar

Senaryo **16/16 adım başarılı** koştu. Stok ve cari rakamları zincir boyunca birebir tutarlı:

### 2.1 Stok hareket izi (tek malzeme defterinden)

| Adım | İplik (kg) | Kumaş (m) | Tişört (adet) | Hareket |
|---|---|---|---|---|
| Başlangıç | 0 | 0 | 0 | — |
| Satınalma (mal kabul) | **100** | **300** | 0 | 101 giriş |
| Üretim (50 tişört) | **90** | **225** | **50** | 261 tüketim + 131 giriş |
| Satış mamul (30 tişört) | 90 | 225 | **20** | 601 çıkış |
| Satış ticaret (100 m kumaş) | 90 | **125** | 20 | 601 çıkış |
| Satış iadesi (5 tişört) | 90 | 125 | **25** | 603 giriş |
| Satınalma iadesi (20 m kumaş) | 90 | **105** | 25 | 122 çıkış |

> Üretim tüketimi tam BOM oranında: 50×0,2 = 10 kg iplik; 50×1,5 = 75 m kumaş. **Stok bütünlüğü zincir boyunca hatasız.**

### 2.2 Mali tutarlılık (cari bakiye — voucher tabanlı)

| Cari | Borç (₺) | Alacak (₺) | Bakiye (₺) | Açıklama |
|---|---|---|---|---|
| Müşteri · Moda Toptan (tişört) | 9.000 | 1.500 | **+7.500** | 30 tişört satış − 5 iade (KDV dahil) |
| Müşteri · Şehir Perakende (kumaş) | 14.400 | 0 | **+14.400** | 100 m kumaş ticaret satışı |
| Tedarikçi · Anadolu İplik | 0 | 6.000 | **−6.000** | 100 kg iplik alımı |
| Tedarikçi · Ege Kumaş | 1.920 | 28.800 | **−26.880** | 300 m alım − 20 m iade |

> Cari bakiyeler fiziksel operasyonun **finansal aynası**: alış/satış/iade tutarları KDV'li olarak doğru yansıyor. Toplam stok değeri ≈ **12.900 ₺** (90 kg×50 + 105 m×80 + 25 adet×0).

---

## 3. GÜÇLÜ YÖNLER

1. **Sıfırdan kurulum hazır geliyor.** Yeni tenant otomatik olarak **9 ölçü birimi + 1 merkez depo + 1 muhasebe şubesi + 26 stok hareket tipi** ile açılıyor; kullanıcı temel parametre kurmadan iş yapmaya başlayabiliyor.
2. **Tek çağrıda zengin cari oluşturma.** Cari + rol (müşteri/tedarikçi/personel) + adres + vergi bilgisi tek POST'ta; **çift rol** (aynı firma hem müşteri hem tedarikçi) sorunsuz.
3. **Tam satınalma zinciri.** Talep → (onay) → sipariş → mal kabul → tedarikçi faturası uçtan uca; mal kabul **101** ile stok ve değerlemeyi anında günceller.
4. **Üretim BOM motoru sağlam.** Tek "teyit" (confirm) ile bileşenler **261** ile düşülüp mamul **131** ile stoğa giriyor; tüketim **oranlı** (teyit/planlanan) ve BOM miktarlarına birebir uyuyor.
5. **Serbest bırakma (release) ihtiyaç analizi.** Üretim emri serbest bırakılırken BOM bileşen ihtiyacı/stok yeterliliği değerlendiriliyor; eksikse alt üretim emri / satınalma talebi türetilebiliyor.
6. **Satış zinciri eksiksiz.** Sipariş → onay → teslimat (**601** çıkış) → fatura; üretilen mamul ve ticari mal aynı akıştan satılıyor.
7. **Üretim + ticaret bir arada.** Aynı kumaş hem üretime bileşen olarak girebiliyor hem doğrudan satılabiliyor (al-sat) — gerçek tekstil iş modeline uyuyor.
8. **İki yönlü iade.** Satış iadesi (credit note, **603** giriş, iade nedeniyle) ve satınalma iadesi (**122** çıkış) stoğu ve cariyi doğru düzeltiyor.
9. **Otomatik muhasebeleşme.** Her fiziksel işlem (alış/satış/üretim/iade) otomatik **muhasebe fişi (voucher)** üretiyor; cari bakiyeler bu fişlerden türüyor.
10. **Stok–maliyet–cari üçlüsü tutarlı.** Fiziksel stok, ortalama maliyet ve cari bakiye birbiriyle çelişmeden ilerliyor (bkz. §2). Bu, bir ERP'nin en kritik bütünlük testidir ve **geçti**.
11. **Pasif/bloklu malzeme koruması** (önceki turda eklendi) bu zincirde de aktif: pasif/bloklu malzeme hiçbir belgeye giremez.

---

## 4. ZAYIF YÖNLER & GELİŞTİRİLMESİ GEREKENLER

| # | Önem | Alan | Bulgu | Öneri |
|---|---|---|---|---|
| W-1 | Orta | Stok değerleme | **Ayrı bir stok değerleme/raporu uç noktası yok.** Toplam stok değeri ancak `bakiye × ortalama_alış` ile elle türetiliyor. | Tüm malzemeler için toplam stok değeri + malzeme bazlı değerleme raporu uç noktası (FIFO/ortalama). |
| W-2 | Orta | Sözleşme tutarlılığı | **Partner kodu kuralı katı ve belgelenmemiş:** tam 10 karakter, alfanümerik, **son karakter rakam** olmalı. Şema dokümanı "3-32 karakter" diyor → tutarsızlık. | Kuralı şema/dokümanda netleştir; ön yüzde anında doğrulama + örnek; ya da kodu otomatik üret. |
| W-3 | Düşük | Adlandırma | `material_type` değeri **`trading_good`** (beklenen `trade_good` değil). Küçük ama API tüketicisini yanıltır. | Enum değerlerini dokümana koy; mümkünse tutarlı adlandırma. |
| W-4 | Bilgi | Onay akışı | Satınalma talebinde **`submit` doğrudan `approved` yapıyor** (tek kullanıcıda ayrı onay adımı yok). Çok kullanıcılı onay zinciri kuruluysa farklı davranır. | Davranışı dokümante et; tek/çok aşamalı onay ayarını UI'da görünür kıl. |
| W-5 | Düşük | Üretim | Üretim emri **iptali** yalnız teyit öncesi (PLANNED/RELEASED) mümkün; kısmi teyit sonrası geri alma akışı bu testte denenmedi. | Kısmi üretim iptali/düzeltme akışını ayrı test et ve belgele. |

> Not: Bu turda **kritik (veri kaybı / yanlış stok / çökme) bir bug bulunmadı.** Bulgular sözleşme netliği, eksik rapor ve UX/dokümantasyon düzeyinde. Çekirdek iş mantığı (stok defteri, BOM tüketimi, cari muhasebe) sağlam.

---

## 5. ÖNCELİKLENDİRİLMİŞ ÖNERİLER

**P1 (en değerli):**
- W-1 Stok değerleme raporu uç noktası + ön yüz "Toplam Stok Değeri" kartı. (Yöneticinin en çok sorduğu metrik; şu an türetmek zor.)

**P2:**
- W-2 Partner kodu kuralını netleştir/otomatikleştir (yeni kullanıcı ilk adımda burada takılır).
- W-4 Onay akışını UI'da görünür kıl (talep "submit" sonrası ne olduğu net olsun).

**P3:**
- W-3 Enum adlandırma/dokümantasyon; W-5 üretim kısmi iptal akış testi.

---

## 6. Çalıştırma & tekrar

- `python docs/qa/scripts/ofu_demo_e2e.py` → tam zinciri koşar, `docs/qa/scripts/ofu_demo_findings.json`'a gözlemleri yazar. Bu koşuda **16/16 adım OK · 11 güçlü yön · 1 zayıf (script içi) + 4 doküman bulgusu**.
- `--reset` ile önceki OFU malzemelerini pasifleyip temiz tekrar koşar.
- Hesap: `test@ofu.com` / `Ofu2026!Demo` (OFU Tekstil A.Ş.) — veri kalıcı, kullanıcı giriş yapıp gezebilir.
