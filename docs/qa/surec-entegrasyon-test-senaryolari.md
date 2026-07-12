# Süreçler Arası (Cross-Process) Entegrasyon Test Senaryoları

**Tarih:** 2026-06-27
**Amaç:** Tek tek süreçleri değil, **süreçlerin birlikte hareketindeki** hataları bulmak. Her senaryo bir "dikiş noktası" (seam) etrafında pozitif (POS), negatif (NEG) veya sınır (EDGE) olarak tasarlanmıştır.
**Yöntem:** `docs/qa/scripts/ofu_cross_process_tests.py` (canlı API, `test@ofu.com`). NEG senaryolar **istenen davranışın RED olması**nı bekler; sistem yanlışlıkla izin verirse → **süreç bağı açığı (BUG)**.
**Sonuç raporu:** `docs/qa/surec-entegrasyon-test-raporu.md`.

> Notasyon: **POS** = doğru akış doğrulanır · **NEG** = hatalı işlem reddedilmeli · **EDGE** = sınır/hassasiyet.
> ✅ = beklendiği gibi · 🐞 = süreç bağı açığı bulundu (bkz. rapor).

---

## SEAM A · Cari ↔ Satış (müşteri tanımı ile satış bağı)

| ID | Tip | Senaryo | Beklenen | Sonuç |
|---|---|---|---|---|
| **A1** | NEG | `sales_blocked = true` (satışa kapalı) bir müşteriye satış siparişi oluştur ve onayla | Sipariş/onay **reddedilmeli** | 🐞 İzin verildi |
| **A2** | NEG | `credit_blocked = true` (kredi bloklu) müşteriye sipariş onayı | Onay **reddedilmeli** | ✅ Red (400) |
| **A3** | NEG | Kredi limiti 100 ₺ olan müşteriye 1.200 ₺'lik (KDV dahil) sipariş onayı | Onay **reddedilmeli** | ✅ Red (400) |
| **A4** | NEG | **Yalnızca tedarikçi** rolündeki (müşteri olmayan) cariye satış siparişi | **Reddedilmeli** (rol uyumsuz) | 🐞 İzin verildi |
| **A5** | POS | Normal müşteriye sipariş + onay | Başarılı | ✅ OK |

## SEAM B · Cari ↔ Satınalma (tedarikçi tanımı ile satınalma bağı)

| ID | Tip | Senaryo | Beklenen | Sonuç |
|---|---|---|---|---|
| **B1** | NEG | `purchasing_blocked = true` (satınalmaya kapalı) tedarikçiden mal kabul | **Reddedilmeli** | 🐞 İzin verildi |
| **B2** | NEG | **Yalnızca müşteri** rolündeki (tedarikçi olmayan) cariden mal kabul | **Reddedilmeli** (rol uyumsuz) | ✅ Red (400) |

## SEAM C · Malzeme Stoğu ↔ Satış (stok ile satış doğru çalışıyor mu?)

| ID | Tip | Senaryo | Beklenen | Sonuç |
|---|---|---|---|---|
| **C1** | NEG | `allow_negative_stock = false` malzemede stok 5 iken 10 adet teslimat | Teslimat **reddedilmeli** | ✅ Red (409) |
| **C2** | POS | Sipariş onaylanınca stok **rezerve** ediliyor mu? (50 stok, 20 sipariş) | `reserved_quantity` +20 | ✅ 0→20 |
| **C3** | NEG | 20 rezerveliyken (kullanılabilir 30) **başka** siparişten 40 teslimat | Teslimat **reddedilmeli** (rezerv korunmalı) | 🐞 İzin verildi |
| **C4** | NEG | 5 adetlik sipariş satırına 50 adet teslimat (fazla teslimat) | **Reddedilmeli** | ✅ Red (400) |

## SEAM D · Malzeme Stoğu ↔ Satınalma

| ID | Tip | Senaryo | Beklenen | Sonuç |
|---|---|---|---|---|
| **D1** | POS | Mal kabul (40 adet @25) stok ve **ortalama maliyeti** günceller | Stok +40, ort. maliyet >0 | ✅ +40, 25 |
| **D2** | NEG | Miktarı 0 olan mal kabul satırı | **Reddedilmeli** | ✅ Red (422) |

## SEAM E · Üretim ↔ Stok ↔ Satış

| ID | Tip | Senaryo | Beklenen | Sonuç |
|---|---|---|---|---|
| **E1** | NEG | Bileşen stoğu yokken (negatif kapalı) üretim teyidi | **Reddedilmeli** | ✅ Red (409) |
| **E2** | POS | Bileşen verilince 10 mamul üret (BOM 1mamul=2kg) | Bileşen −20, mamul +10 | ✅ 100→80, 0→10 |

## SEAM F · İade ↔ Stok ↔ Cari

| ID | Tip | Senaryo | Beklenen | Sonuç |
|---|---|---|---|---|
| **F1** | NEG | 10 faturalı satıştan 20 adet iade (fazla iade) | **Reddedilmeli** (cap) | ✅ Red (400) |
| **F2** | POS | 4 adet geçerli iade → stok artar + cari alacak düşer | Stok +4 | ✅ 90→94 |

## SEAM G · Belge Durumu / Silme Kaskadı

| ID | Tip | Senaryo | Beklenen | Sonuç |
|---|---|---|---|---|
| **G1** | NEG | Teslimatı olan satış siparişini **silmek** | **Reddedilmeli** (kaskad bütünlüğü) | ✅ Red (409) |
| **G2** | NEG | Bir malzemeyi **pasifleştirip** onunla yeni satış siparişi | **Reddedilmeli** | ✅ Red (400) |
| **G3** | NEG | **Teyit edilmiş** üretim emrini iptal etmek | **Reddedilmeli** (storno gerekir) | ✅ Red (400) |

## SEAM H · Birim (UOM) / Kur Tutarlılığı

| ID | Tip | Senaryo | Beklenen | Sonuç |
|---|---|---|---|---|
| **H1** | NEG | Temel birimi **KG** olan malzemeyi **LT (litre)** birimiyle satmak | **Reddedilmeli** (boyut uyumsuz) | 🐞 İzin verildi |
| **H2** | EDGE | 0,125 gibi ondalık miktarın round-trip hassasiyeti | Korunmalı | ✅ 0.125 |

## SEAM I · Satış ↔ Cari Bakiye Entegrasyonu

| ID | Tip | Senaryo | Beklenen | Sonuç |
|---|---|---|---|---|
| **I1** | POS | 10×100 ₺ KDV'li fatura → cari bakiyeye yansıma | Bakiye = 1.200 ₺ | ✅ 1.200 |

---

## Özet

- **23 senaryo · 7/7 pozitif & edge OK · 16/16 negatif doğru reddetti** (düzeltme sonrası).
- **5 süreç bağı açığı (A1, A4, B1, C3, H1) DÜZELTİLDİ** (bkz. rapor §3.1); ✗→✓. Tekrar koşuda hepsi doğru reddediyor.
- Doğru çalışan kritik entegrasyonlar: kredi limiti/bloğu (A2/A3), stok yetersizliği (C1), fazla teslimat (C4), fazla iade (F1), üretim bileşen kontrolü (E1), teslimatlı sipariş silme bloğu (G1), pasif malzeme bloğu (G2 — önceki turda eklendi), teyitli üretim iptal bloğu (G3), cari bakiye doğruluğu (I1).

**Genişletme fikirleri (sonraki tur):** çoklu para birimi/kur sapması, çoklu depo, kısmi teslimat/fatura kombinasyonları, eşzamanlı (race) işlemler, satış→üretim planlama bağı, paket (bundle) malzeme satışı, e-fatura durum geçişleri.
