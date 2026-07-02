# Genişletilmiş Negatif / Edge Test Raporu

**Tarih:** 2026-06-27
**Amaç:** Süreci kusursuzlaştırmak için negatif ve sınır (edge) senaryolara odaklanıp YENİ hatalar bulmak.
**Koşucu:** `docs/qa/scripts/ofu_edge_negative_tests.py` (canlı API, `test@ofu.com`).
**Önkoşul:** Docker tam güncellendi (backend+frontend+nginx), 5 servis healthy.

---

## 0. Yönetici özeti

| Sonuç | Adet |
|---|---|
| Negatif senaryo doğru reddedildi | **18/18** |
| Edge/pozitif doğru | 2/3 |
| **Yeni bug bulundu** | **1** (S3) + 1 küçük gözlem (B4) |

Sürecin durum-geçişi, miktar capleri, rol/blok, birim ve iade bütünlüğü **çok sağlam** çıktı (18 negatifin tamamı doğru reddedildi). Tek **gerçek bug**: açık rezervli stoğun sıfırlanabilmesi (S3) — bulundu ve **düzeltildi**.

---

## 1. 🐞 S3 · Açık rezervli stok sıfırlanabiliyor → rezerve > eldeki tutarsızlığı — DÜZELTİLDİ

**Dikiş noktası:** Stok ↔ Satış (rezervasyon).
**Senaryo (S3):** 40 stoklu malzemede 30 birim onaylı siparişe rezerve edildi; ardından "Stoku Sıfırla" çağrıldı → **stok sıfırlandı (eldeki=0) ama rezerve=30 kaldı**. Sonuç: `reserved(30) > on_hand(0)` — hayalet rezervasyon (onaylı sipariş için 0 fiili stok).
**Risk:** Stok bütünlüğü bozulur; rezerve raporları/teslimat hesapları yanıltıcı olur (kullanılabilir stok = eldeki − rezerve = −30).
**Kök neden:** `stock_service.reset_balance` yalnız `on_hand` bakıyordu; `reserved_quantity` hiç kontrol edilmiyordu.
**Düzeltme:** `reset_balance` artık açık rezerv (`reserved_quantity > 0`) varsa **409 ile reddediyor**: "Stok sıfırlanamaz: … açık rezerv var. Önce siparişleri teslim edin/iptal edin." (`app/services/stock_service.py`).
**Doğrulama:** Edge S3 düzeltme sonrası "rezervli stok sıfırlama reddedildi — güvenli" döner.

## 2. ⚠ B4 · Aşırı fire (scrap) üst sınırı yok — düşük öncelik (gözlem)

**Senaryo:** 5 birimlik üretim teyidinde `scrap_quantity=1000` kabul edildi.
**Değerlendirme:** Fire miktarı üretilen iyi-ürüne göre üst sınırlı değil. Ancak bir partide yüksek fire teorik olarak mümkün olduğundan **katı sınır koymak yanlış olabilir**; bu yüzden bilinçli olarak düzeltilmedi. Öneri: ön yüzde "fire, teyit miktarına göre yüksek" uyarısı (sert blok değil).

---

## 3. Doğru çalışan negatifler (sürecin sağlam noktaları)

| Kategori | ID | Doğrulanan |
|---|---|---|
| **Durum geçişi** | N1 | DRAFT siparişe teslimat reddedilir |
| | N2 | REQUIRED'da teslimatsız fatura reddedilir |
| | N3 | Çift onay reddedilir |
| | N4 | İptal edilmiş siparişe teslimat reddedilir |
| **Kombinasyon** | K1 | Siparişten fazla (kısmi+kısmi) teslimat reddedilir |
| | K2 | Teslimattan fazla (kısmi+kısmi) fatura reddedilir |
| | K3 | Aynı teslimatın çift faturalanması reddedilir |
| **Kur** | C1 | Çoklu-sipariş tek faturada karışık para birimi (TRY+USD) reddedilir; ayrıca TRY-dışı sipariş kur+tarih zorunlu |
| **Birim (UOM)** | U1 | KG malzemeyi LT ile mal kabul reddedilir |
| | U2 | KG malzemeye LT stok hareketi reddedilir |
| **Mid-flow** | M2 | Onay sonrası pasifleşen malzemeyle YENİ sipariş reddedilir |
| **BOM/Üretim** | B1 | Mamulün kendi bileşeni olması (self-referans BOM) reddedilir |
| | B2 | Planlanandan fazla üretim teyidi reddedilir |
| | B3 | Zaten RELEASED emrin tekrar release'i reddedilir |
| **Stok** | S1 | Malzemeyi kendine transfer (kaynak=hedef) reddedilir |
| | S2 | Negatif miktar stok hareketi reddedilir |
| **İade zinciri** | R1 | Çoklu credit note ile faturadan fazla iade reddedilir |
| | R2 | Tam iade sonrası ekstra iade reddedilir |

**Edge (kabul edilebilir):** M1 — pasifleşen malzemenin AÇIK siparişi teslim edilebiliyor (mevcut belge korunur; yeni belge engelli). Bu, yaygın ERP davranışıdır (mevcut taahhüt korunur).

---

## 4. Düzeltme & doğrulama özeti

- **S3 düzeltildi**, backend yeniden derlendi.
- **Tam regresyon (rebuild sonrası):** cross-process 7/7+16/16 · malzeme E2E 13/13 · satış E2E 17/17 · OFU zinciri 16/16 · monkey 3 seed 0×5xx. **Regresyon yok.**
- Tekrar: `python docs/qa/scripts/ofu_edge_negative_tests.py` → S3 artık "güvenli", diğer 18 negatif doğru reddediyor.

## 5. Sonuç
Agresif negatif/edge taramasında süreç büyük ölçüde **kusursuz** çıktı (durum/cap/rol/birim/iade bütünlüğü sağlam). Bulunan tek bütünlük açığı (S3) kapatıldı. Kalan: B4 (fire üst sınırı — UX uyarısı, düşük öncelik) ve önceki turdan ertelenen üretim özellikleri (ÜR-3/4/5/7 — bkz. `sistem-zayif-yonler.md`).
