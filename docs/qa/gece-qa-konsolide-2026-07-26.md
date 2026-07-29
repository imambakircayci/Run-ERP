# Gece QA — Tam Süreç Multi-Agent Raporu (Konsolide) — 2026-07-26

> Yöntem: 7 paralel `qa-agent` (tüm 12 modül) + canlı pentest + hedefli düzeltmeler.
> Her ajan: as-is doğruluk + son değişikliklerin (390b32d: e-Fatura ÖTV/tevkifat/döviz + malzeme ÖTV kodu + H1 tevkifat önyüz) regresyonu.

## Kod durumu ayrımı (KRİTİK)
- **Çalışan container = commit `390b32d`** (e-fatura/H1/malzeme ÖTV işim; eşzamanlı güvenlik turu YOK).
- **Working tree = `390b32d` + eşzamanlı commit'lenmemiş güvenlik turu** (otp_rate_limiter, HttpOnly cookie, RBAC, api.ts…).
- QA ajanları **working tree'yi** okudu; canlı pentest **çalışan container'ı** hedefledi → bazı güvenlik bulguları iki kod durumunda farklı.

---

## Manşet: "Yaptığımız değişiklikler süreçleri bozdu mu?"

**Çekirdek süreç zincirleri BOZULMADI.** 7 ajanın tamamı doğruladı:

| Süreç | Regresyon | Not |
|-------|-----------|-----|
| Satış (çekirdek: stok/finans/cap/rezervasyon) | ✅ Yok | e-fatura katmanında bulgular (aşağıda) |
| Malzeme + Stok (çekirdek) | ✅ Yok | ÖTV validasyon asimetrisi (fixlendi) |
| Satınalma (talep→sipariş→GR→fatura) | ✅ Yok | ÖTV alanı satınalmaya akmıyor (atıl) |
| Üretim + BOM | ✅ Yok | tamamen additive; 4 önceki fix sağlam |
| Finans + POS | ✅ Yok | cari fiş matrahı doğru, kasa-tahsilat yön fix intact |
| Cari (partners) | ✅ Yok (iyileşme) | is_default_invoice + posta kodu düzeldi |
| Auth/Güvenlik + Admin + Tenant | ⚠️ Kısmen | eşzamanlı güvenlik turu 2 yeni yan etki getirdi |

**Sonuç:** Değişiklikler büyük ölçüde eklemeli ve vergi/e-fatura katmanına izole. Çekirdek iş akışları güvenli. Bulgular **e-fatura özellik katmanında** yoğunlaşıyor; birkaçı doğrudan son değişikliklerde.

---

## A. Bu turda DÜZELTİLEN (benim kodum, doğrulandı)

1. **[YÜKSEK] MaterialPatch ÖTV oran⇒kod guard'ı eklendi.** Create'te vardı, patch'te yoktu → "mevcut kartı düzenleyip ÖTV oranı ekleme" (en yaygın yol) tuzağı baypas ediyordu. Fix: `material_service.patch`'te **efektif (mevcut+patch) değer** kontrolü (`material_service.py`). Integration testi eklendi (oran+kodsuz→400, oran+kod→geçer, alakasız patch→tetiklenmez). Ajanlar 2/3/4/7'nin ortak bulgusu.
2. **[ORTA] `_pick_invoice_address` ölü INVOICE dalı düzeltildi.** Kod `address_type` anahtarına bakıyordu; gerçek cari adres JSONB'u `type` kullanıyor → INVOICE-tipli fallback hiç çalışmıyordu (yanlış fatura adresi). Fix: `type` OR `address_type` (`ebelge_sales_service.py`). 4 birim testi eklendi. Ajan 6.

Test durumu: **299 backend unit + integration yeşil, 28 e-fatura, tsc temiz.**

---

## B. KARAR GEREKTİREN (tasarım/domain — fixlemedim, senin kararın)

3. **[YÜKSEK] İade (IADE) + tevkifat: frontend↔backend çelişkisi.** Frontend H1'im iade modunda tevkifatı sıfırlıyor (`payable=grand`); backend UBL iade belgesine tevkifatı **yine uyguluyor** (`WithholdingTaxTotal` + düşük PayableAmount). GİB'e giden belge ile ekran çelişiyor. **Hangisi doğru GİB kuralına bağlı** (tevkifatlı satışın iadesi tevkifatı ters çevirir mi?). Karar: (a) frontend'i backend'e hizala (iade de tevkifat göstersin), (b) backend'i frontend'e hizala (iadede tevkifat üretme). Test `test_s6b` bunu yakalamıyor — belge tipini kontrol ediyor, WithholdingTaxTotal'ı değil. **İki taraf mutlaka hizalanmalı.**
4. **[ORTA] Tevkifatlı satışta cari mutabakat açığı.** Cari borç = tam `tax_inclusive`; müşteri `tax_inclusive − tevkifat` öder → cari ekstrede tevkifat kadar kapanmayan bakiye. Tasarım gereği (tevkifat fişe girmiyor). **İş kuralı gerekiyor:** cari nasıl kapanacak (manuel mahsup fişi? cari borç `payable` mı olmalı?). Ajanlar 1 + 5.
5. **[ORTA] Bulk import 422:** ÖTV oranlı-kodsuz tek satır tüm partiyi reddediyor (validator list item'da). Eski import şablonları kırılır. Karar: import'ta kuralı gevşet mi yoksa şablon/dokümanı güncelle mi. Ajan 2.

---

## C. DEPLOY ÖN KOŞULLARI (operasyonel/config)

6. **[YÜKSEK/veri] Mevcut ÖTV'li kodsuz malzeme backfill'i.** `special_consumption_tax_code` yeni kolon → mevcut malzemelerde NULL. ÖTV oranlı eski malzemelerle üretilmiş POSTED faturalar e-faturada 400 verir. **Bu ortamda maruziyet = 0** (kontrol edildi), ama prod tenant'larında deploy öncesi çalıştır:
   ```sql
   SELECT count(*) FROM <tenant>.material_master
   WHERE special_consumption_tax_rate > 0 AND special_consumption_tax_code IS NULL;
   ```
   Çıkarsa: bu malzemelere GİB ÖTV kodu ata (veya oranı gözden geçir). Migration backfill yapmıyor (bilinçli).
7. **[YÜKSEK-deploy] `COOKIE_SECURE=true`** prod env'de zorunlu (varsayılan False; HttpOnly refresh düz HTTP'de sızmasın). Ajan 7.
8. **[ORTA] `ADMIN_ACCEPT_RAW_KEY=false`** prod'da (ham SYSTEM_API_KEY tam admin + step-up baypası). Ajan 7.
9. **[DÜŞÜK] Default şubeye e-fatura kimlik/adres alanları doldurulmalı** (yoksa e-fatura supplier eksik → GİB reddi). Ajanlar 5/6.

---

## D. EŞZAMANLI GÜVENLİK KODU (working tree; dokunmadım — senin turun)

> Bunlar senin commit'lenmemiş güvenlik değişikliklerinde. **İyi haber:** pentest'imin bulduğu iki açık (reset brute-force + refresh-XSS) bu turda **kapatılmış** (otp_rate_limiter 5 denemede kod iptal; refresh HttpOnly cookie + `X-Client-Type: web`). Ama iki yeni yan etki:

10. **[YÜKSEK] Redis-down → login/forgot/signup 500** (fail-closed). Rate-limit çağrıları Redis hatasını sarmıyor. Oturum doğrulama fail-open ama yeni login imkânsız → Redis, login için SPOF. Öneri: login/forgot/signup limit çağrılarını fail-open sarmala.
11. **[ORTA] Login kilidi enumeration oracle'ı:** var olan e-posta 3 hatada 429, yok olan hep 401 → e-posta varlığı sızar (N2 yan etkisi). Ayrıca validate-reset/reset-password 401 vs 403 ile de sızdırıyor (mevcut).

---

## E. MEVCUT AÇIKLAR (bizim değişikliğimiz değil — gelen e-fatura eşleştirme özelliği)

12. **[ORTA]** Gelen dövizli e-faturada UBL kuru create/reconcile'da yok sayılıyor → cari borç TRY sapması/400 (direct-accept ile asimetri).
13. **[ORTA]** Gelen e-faturada ÖTV parse edilmiyor → create/reconcile'da cari borç eksik (giden ÖTV zinciriyle asimetri).
14. **[ORTA]** Gelen kalem birimi malzeme birimine körlemesine eşleniyor (miktar/MAP hatası riski).
15. **[ORTA]** Eşleşmeyen mal kabul satırı otomatik 122 ters kaydı → hatalı eşleştirmede gerçek stok sessizce eksilir.

---

## Doğrulanan sağlıklı davranışlar
- Tenant izolasyonu (token↔header + şema regex), auth zinciri, M4 MultiFernet geriye uyumu (mevcut sırlar/oturumlar bozulmuyor), idempotency (ETTN, otomatik fiş), guard'lar (assert_material/partner/uom_usable) tüm belge yollarında, kasa-tahsilat cari yönü, üretim 4 fix'i, ÖTV finans↔e-fatura matrah hizalaması.
- Kuruş yuvarlama (M1): üç rejim (e-fatura satır-yuvarlı / fiş / ekran yuvarlamasız) — tek satırda ihmal edilebilir, çok satırda kuruş sapması; bilinen, ayrı iş.

---

## Deploy Değerlendirmesi
- **Çekirdek ERP (satış/stok/satınalma/üretim/finans/cari):** deploy edilebilir — son değişiklikler bozmadı.
- **e-Fatura özelliği açık kullanılacaksa** deploy öncesi: (3) iade+tevkifat çelişkisi kararı, (6) ÖTV kodsuz malzeme backfill kontrolü, (9) default şube alanları.
- **Güvenlik:** config guard'ları zorunlu (7 COOKIE_SECURE, 8 ADMIN_ACCEPT_RAW_KEY); Redis fail-open (10) ve enumeration (11) eşzamanlı güvenlik turunda ele alınmalı.
- **KB drift:** her ajan not düştü — sales/materials/finance/auth-security/procurement/partners KB'leri güncellenmeli (ayrı tur).
