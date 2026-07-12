# QA Bilgi Tabanı (Knowledge Base)

Bu klasör, Run ERP'nin **QA Agent**'ı için modül modül çıkarılmış, koddan-doğrulanmış
bilgi tabanıdır. Amaç: bir süreç test edilmek istendiğinde agent'ın (1) o sürecin
**as-is** tasarım kurallarını bilmesi, (2) sürecin **diğer modüllerle ilişkisini** görüp
yeni geliştirmelerin yan etkilerini deploy öncesi yakalaması.

## Nasıl kullanılır (QA Agent için)

1. Test edilecek süreç hangi modüle ait → ilgili `<modül>.md` dosyasını oku.
2. O modülün **"5. Modüller-Arası Kontratlar"** bölümündeki *giden* oklarını izle →
   etkilenen hedef modüllerin dosyalarını da oku.
3. **`_relations.md`**'deki uçtan-uca zincirleri (A/B/C/D) ve çapraz-kesen riskleri (R-1…R-8)
   referans alarak hem süreç-içi hem süreçler-arası test üret.
4. Her modül dosyasının **"6. Bilinen Zayıf Noktalar"** ve **"7. Test Girdileri & Edge Case'ler"**
   bölümleri negatif/regresyon testlerinin kaynağıdır.

## İçindekiler

| Dosya | Kapsam |
|---|---|
| [_relations.md](_relations.md) | **Modüller-arası ilişki haritası** — kontrat matrisi, stok hareket kodları, uçtan-uca zincirler, çapraz-kesen riskler. **Önce burayı oku.** |
| [materials.md](materials.md) | Malzeme ana verisi, gruplar, tedarikçiler, birimler/dönüşüm, fiyat geçmişi, kullanım bayrakları |
| [stock.md](stock.md) | Stok bakiye + hareket defteri, depo, transfer/sıfırlama, rezervasyon temas noktaları |
| [bom.md](bom.md) | Reçete başlık/satır/revizyon, snapshot, döngü engeli, patlatma |
| [procurement.md](procurement.md) | Satınalma talep → sipariş → mal kabul, MAP maliyet, finans/stok tetiklemeleri |
| [production.md](production.md) | Üretim emri, BOM snapshot, teyit→stok, MRP, çizelgeleme |
| [sales.md](sales.md) | Satış teklif → sipariş → teslimat → fatura, rezervasyon, ihtiyaç planı, iade |
| [finance.md](finance.md) | Kasa/banka/çek/voucher/GL, satış-fatura & satınalma otomatik fiş kontratı |
| [partners.md](partners.md) | Cari (müşteri/tedarikçi/personel), rol/blok, adres/şube, kod ayarı, cari bakiye/yaşlandırma |
| [pos.md](pos.md) | Kart/sanal POS tahsilat & mutabakat defteri (finans alt-parçası — satış/stok değil) |
| [auth-security.md](auth-security.md) | Kimlik (JWT), kullanıcı, yetki/navigasyon, güvenlik — **yetki backend'de zorlanmıyor** |
| [tenant.md](tenant.md) | Multi-tenant provizyon, şema sync, kayıt/onboarding/KVKK onamı, seed |
| [admin.md](admin.md) | Sistem admin + ham SQL destek aracı (`admin_tables`) + tenant-içi ayar ekranları |

## Kapsam durumu

- **1. tur (çekirdek zincir):** materials, stock, bom, procurement, production, sales, finance ✅
- **2. tur (platform / kesişen katman):** partners, pos, auth-security, tenant, admin ✅
- **Kalan (opsiyonel, sonraki tur):** sales hub/reports detay, exchange-rates/tcmb detay, legal/consent
  derinleştirme — çekirdek için yeterli kapsam mevcut.
- **Agent tanımı:** [`.claude/agents/qa-agent.md`](../../../.claude/agents/qa-agent.md) ✅ — bu bilgi
  tabanını kullanan QA analisti subagent. Çağırma: ana sohbette "qa-agent ile satış teslimat sürecini
  QA et" gibi açık talep ya da Agent aracıyla `subagent_type: qa-agent`. As-is doğrulama + regresyon/
  yan-etki analizi yapıp önem dereceli, kaynak referanslı rapor üretir.

## Bakım notları

- Her dosya **ortak şablonla** yazıldı: Genel Bakış · Veri Modeli · İş Kuralları & Doğrulamalar ·
  API Yüzeyi · Modüller-Arası Kontratlar · Bilinen Zayıf Noktalar · Test Girdileri & Edge Case'ler ·
  Kaynak Dosyalar.
- **DOĞRULANMALI** etiketi: koddan kesin doğrulanamayan, manuel teyit gereken noktalar.
- Bilgi tabanı kod değiştikçe bayatlar. Bir modülde önemli geliştirme sonrası ilgili
  `<modül>.md` güncellenmeli (özellikle "5. Kontratlar" ve "6. Zayıf Noktalar").
- Mevcut QA varlıklarıyla ilişki: bu klasör, `docs/qa/` altındaki analiz raporları
  (`satis-test-analiz-*`, `malzeme-test-analiz-*`, `surec-entegrasyon-test-raporu`,
  `sistem-zayif-yonler.md`) ve E2E scriptlerinin (`docs/qa/scripts/`) **damıtılmış, modül-bazlı
  özetidir** — raporlar ham kaynak, bu klasör agent'ın okuyacağı yapılandırılmış beyindir.
