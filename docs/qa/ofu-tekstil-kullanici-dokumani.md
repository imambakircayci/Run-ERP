# OFU Tekstil — Uçtan Uca Kullanıcı Rehberi (Görselli)

Bu rehber, **sıfırdan kurulan** bir tekstil firmasının (OFU Tekstil A.Ş.) RUN ERP üzerinde tüm iş zincirini nasıl yürüttüğünü **gerçek ekran görüntüleriyle** adım adım anlatır. Amaç: yeni bir kullanıcının "hangi ekran ne işe yarar, süreç nasıl akar" sorusunu tek bakışta görmesidir.

> **Demo hesabı:** `test@ofu.com` / `Ofu2026!Demo` — OFU Tekstil A.Ş. Veriler `[OFU-DEMO]` etiketlidir; giriş yapıp tüm ekranları gezebilirsiniz.
> Görüntüler `docs/qa/screenshots/` klasöründedir. Senaryoyu tekrar üretmek için: `python docs/qa/scripts/ofu_demo_e2e.py`.

---

## Firmanın işi tek cümlede

OFU Tekstil **iplik ve kumaş satın alır**, kumaş + iplikten **tişört üretir**, tişörtü ve kumaşı **satar**; gerektiğinde **iade** alır/verir. Tüm bunlar otomatik **muhasebeye** işler.

![Süreç akışı](screenshots/00-surec-akisi.svg)

| Malzeme | Birim | Rolü |
|---|---|---|
| Pamuk İplik 30/1 | kg | Üretim bileşeni (satın alınır) |
| Penye Kumaş | metre | Hem üretim bileşeni hem doğrudan satılır (al-sat) |
| Tişört | adet | Üretilir ve satılır (1 tişört = 1,5 m kumaş + 0,2 kg iplik) |

---

## 0 · Genel Bakış (giriş ekranı)

Giriş yapınca firmanın özet kokpiti karşılar: açık işler, finans ve hızlı erişim. Soldaki menü tüm süreçleri gruplar: **Cari · Finans · Malzemeler · Satınalma · Üretim · Satış**.

![Genel bakış](screenshots/01-genel-bakis.png)

---

## 1 · Cari (müşteri & tedarikçi) kartları

İlk adım iş ortaklarını tanımlamaktır. Aynı ekranda hem **tedarikçiler** (iplik/kumaş aldıklarımız) hem **müşteriler** (sattıklarımız) görünür. Bir firma aynı anda hem müşteri hem tedarikçi olabilir. Üstteki kartlar **alacak/borç/net bakiye**yi özetler.

![Cari listesi](screenshots/02-cari-listesi.png)

> OFU'nun carileri: *Anadolu İplik*, *Ege Kumaş* (tedarikçi); *Moda Toptan*, *Şehir Perakende* (müşteri).

---

## 2 · Malzemeler

Aldığımız/ürettiğimiz/sattığımız her kalem bir **malzeme kartıdır**. Liste; fiyat, stok ve durum (aktif/pasif/kritik) bilgisini tek yerde gösterir. Pasif veya bloklu malzemeler satış/satınalma ekranlarında **otomatik gizlenir** (güvenlik kapısı).

![Malzemeler](screenshots/03-malzemeler.png)

---

## 3 · Reçete (BOM) — "tişört neyden yapılır?"

Üretmek için bir **ürün ağacı (BOM)** tanımlanır: *1 Tişört = 1,5 m Penye Kumaş + 0,2 kg Pamuk İplik*. Üretim emri bu reçeteye bakarak bileşenleri otomatik düşer.

![Reçete / BOM](screenshots/04-recete-bom.png)

---

## 4 · Satınalma → Mal Kabul

Hammadde almak için zincir: **Talep → (onay) → Sipariş → Mal Kabul → Tedarikçi Faturası**. Mal kabul anında stok artar (**101 giriş**) ve maliyet/değerleme güncellenir. Aşağıda mal kabul belgeleri (iplik 100 kg, kumaş 300 m) görünüyor.

![Mal kabul](screenshots/05-mal-kabul.png)

---

## 5 · Stok Bakiyeleri

Satınalma ve üretim sonrası eldeki stok burada izlenir. Her kalemin **eldeki / rezerve / kullanılabilir** miktarı görünür.

![Stok bakiyeleri](screenshots/06-stok-bakiyeleri.png)

---

## 6 · Stok Hareketleri (tüm izin defteri)

Her giriş/çıkış bir **hareket** olarak kaydedilir ve geri izlenebilir: satınalma (**101**), üretim tüketimi (**261**) ve girişi (**131**), satış çıkışı (**601**), iadeler (**603/122**). Bu defter, stok bütünlüğünün kanıtıdır.

![Stok hareketleri](screenshots/07-stok-hareketleri.png)

---

## 7 · Üretim

Kokpitten **üretim emri** açılır: planla → serbest bırak → teyit. Teyit anında reçetedeki bileşenler stoktan düşülür (**261**) ve üretilen tişört stoğa girer (**131**). 50 tişört üretimi: 10 kg iplik + 75 m kumaş tüketir.

![Üretim](screenshots/08-uretim-emirleri.png)

---

## 8 · Satış → Fatura

Satış zinciri: **Sipariş → Teslimat → Fatura**. Teslimatta stok çıkar (**601**), fatura cari alacağı oluşturur. Hem üretilen tişört hem doğrudan kumaş (ticaret) aynı akıştan satılır.

![Satış faturaları](screenshots/09-satis-faturalari.png)

---

## Sonuç — rakamlar tutuyor mu?

Tüm zincir koştuktan sonra fiziksel stok ve finans **birbiriyle tutarlı**:

| Kalem | Başlangıç | Alış | Üretim | Satış | İade | **Son** |
|---|---|---|---|---|---|---|
| İplik (kg) | 0 | +100 | −10 | — | — | **90** |
| Kumaş (m) | 0 | +300 | −75 | −100 | −20 | **105** |
| Tişört (adet) | 0 | — | +50 | −30 | +5 | **25** |

**Cari (KDV dahil):** Müşterilerden **+21.900 ₺** alacak, tedarikçilere **−32.880 ₺** borç. Her fiziksel işlem otomatik **muhasebe fişi** üretir; cari bakiyeler bu fişlerden gelir.

> Detaylı güç/zayıf yön ve bulgu analizi: [`ofu-tekstil-uctan-uca-analiz.md`](ofu-tekstil-uctan-uca-analiz.md).

---

### Özet süreç haritası

```
CARİ + MALZEME + REÇETE  →  SATINALMA (101↑)  →  ÜRETİM (261↓ 131↑)  →  SATIŞ (601↓)
                                     │                                        │
                              İADE (122↓)                              İADE (603↑)
                                     └──────────────► MUHASEBE / CARİ ◄───────┘
```
