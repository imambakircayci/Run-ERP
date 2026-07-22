# RUN ERP — Kullanıcı ve Süreç Rehberi

Bu rehber, RUN ERP’nin tüm modüllerini **gerçek ekran görüntüleriyle**, uçtan uca anlatır. İki amaca birden hizmet eder:

1. **Kullanıcı kılavuzu** — “hangi ekran ne işe yarar, bir işi nasıl yaparım?” Yeni bir kullanıcıya doğrudan verilebilir.
2. **Süreç başvuru kaynağı** — “bu belge onaylanınca ne olur, hangi modülü tetikler, hangi kural devrede?” Ekibin başvuracağı iç referans.

Her modül dosyası aynı düzeni izler: *Ne işe yarar → Ekranlar → Adım adım nasıl yapılır → Kurallar & doğrulamalar → Diğer süreçlere etkisi → Sık durumlar.*

> **Demo hesabı (görüntüler bu tenant’tan alınmıştır):** `test@ofu.com` / `Ofu2026!Demo` — OFU Tekstil A.Ş. Giriş yapıp tüm ekranları gezebilirsiniz; veriler `[OFU-DEMO]` etiketlidir.
> Ekran görüntüleri `screenshots/` klasöründedir ve `docs/user-guide/_tools/capture-all.js` ile yeniden üretilebilir.

---

## İçindekiler

| # | Modül | Kapsam |
|---|---|---|
| [00](00-baslangic.md) | **Başlangıç** | Giriş, ekran düzeni, ilk kurulum sırası, ortak kavramlar |
| [01](01-cari-yonetimi.md) | **Cari Yönetimi** | Müşteri/tedarikçi/personel kartları, roller, bakiye, yaşlandırma |
| [02](02-malzeme-bom-stok.md) | **Malzeme, Reçete (BOM) & Stok** | Malzeme kartı, gruplar/birimler, depolar, ürün ağacı, stok bakiye & hareketleri |
| [03](03-satinalma.md) | **Satınalma** | Talep → sipariş → mal kabul → tedarikçi faturası → iade, e-fatura eşleştirme |
| [04](04-uretim.md) | **Üretim** | Üretim emri, planlama, saha terminali, teyit → stok |
| [05](05-satis.md) | **Satış** | Teklif → sipariş → teslimat → fatura → iade, ihtiyaç planlaması, kokpit |
| [06](06-finans-cek-pos.md) | **Finans, Çek & POS** | Kasa/banka fişleri, virman, nakit akış, çek, POS tahsilat |
| [07](07-e-belge.md) | **e-Belge** | e-Fatura/e-Arşiv/e-İrsaliye gönderim ve takibi |
| [08](08-yapilandirma-sistem.md) | **Yapılandırma & Sistem** | Şubeler, ayarlar, kullanıcılar, güvenlik |

---

## İş zinciri tek bakışta

RUN ERP’nin tüm modülleri tek bir zincire bağlanır. Ana veri (cari + malzeme + reçete) tanımlandıktan sonra belgeler akar; her fiziksel hareket stok defterine, her fatura da finansa/cariye otomatik işler.

![İş süreçleri akışı](screenshots/00-surec-akisi.svg)

```
   ANA VERİ                        OPERASYON                            SONUÇ
┌──────────────┐   ┌───────────────────────────────────────┐   ┌────────────────┐
│  CARİ        │   │  SATINALMA   talep→sipariş→mal kabul    │   │  STOK DEFTERİ  │
│  MALZEME     │──►│              →tedarikçi faturası        │──►│  (her hareket) │
│  REÇETE(BOM) │   │  ÜRETİM      emir→teyit (bileşen↓ mamul↑)│   │                │
│  DEPO/BİRİM  │   │  SATIŞ       teklif→sipariş→teslimat     │   │  FİNANS/CARİ   │
└──────────────┘   │              →fatura                    │   │  (her fatura)  │
                   └───────────────────────────────────────┘   └────────────────┘
```

**Stok hareket kodları** (belgelerin stok defterine yazdığı ortak dil):

| Kod | Yön | Üreten | Olay |
|---|---|---|---|
| 101 / 102 | + / − | Satınalma | Mal kabul / iptal |
| 122 / 123 | − / + | Satınalma | İade / geri alma |
| 261 / 262 | − / + | Üretim | Bileşen tüketimi / storno |
| 131 / 132 | + / − | Üretim | Mamul girişi / storno |
| 601 / 603 | − / + | Satış | Teslimat çıkışı / iade |
| 301–304 | ± | Stok | Depolar arası transfer |
| 562 | ± | Stok | Sayım / sıfırlama |

---

## Önerilen ilk kurulum sırası

Yeni bir firma (tenant) açıldığında hazır gelen: **9 birim** (ADET, KG, G, M, M², M³, LT, PK, KOLİ), **1 merkez şube**, **1 admin kullanıcı**. Gruplar, malzemeler ve cariler boştur. Sağlıklı bir başlangıç için sıra:

1. **Şube / depo** doğrula (Yapılandırma) → mal kabul ve kasa akışının çalışması için gerekir.
2. **Malzeme grupları & (gerekiyorsa) ek birimler** tanımla.
3. **Cari** kartlarını aç (müşteri + tedarikçi). → [01](01-cari-yonetimi.md)
4. **Malzeme** kartlarını aç. → [02](02-malzeme-bom-stok.md)
5. Üretim yapıyorsanız **reçete (BOM)** tanımla. → [02](02-malzeme-bom-stok.md)
6. Artık operasyon: **satınalma → (üretim) → satış → finans**.

---

## Ortak kavramlar (tüm modüllerde geçerli)

- **Silme yok, pasifleştirme var.** Ana veriler (cari, malzeme, grup) silinmez; kullanımdan kaldırmak için **pasif** yapılır. Pasif kayıt yeni belgeye eklenemez, geçmişi korunur.
- **Bakiye/durum türetilir.** Stokta “kullanılabilir = eldeki − rezerve”; belge durumu satırlardan hesaplanır; cari bakiyesi fişlerden taranır. Hiçbiri elle yazılmaz → veriler daima birbiriyle tutarlı.
- **Belge akışı zincirlidir.** Bir belge bir sonrakini besler (teklif→sipariş→teslimat→fatura). Sonraki belge öncekinden miktar/tutar taşır.
- **Guard (kapı) kontrolleri.** Pasif/bloklu cari veya malzeme, satışa kapalı ürün gibi durumlar belge satırına eklenirken engellenir.

> Bu rehberdeki “Süreç kuralları” ve “Diğer süreçlere etkisi” bölümleri, koddan doğrulanmış QA bilgi tabanına (`docs/qa/knowledge/`) dayanır ve güncel kaynak kodla teyit edilmiştir.
