# QA Raporu — Malzeme UoM Guard + Tedarikçi Preferred + usable_only Regresyon Analizi

> Tarih: 2026-07-18 · Kapsam: commit'lenmemiş working-tree değişiklikleri (3 fix) · Yöntem: kod-okuması temelli (qa-agent) + pytest.

## Kapsam
Bu oturumda malzeme QA bilgi tabanının (§6) AÇIK bulgularından üç tanesi düzeltildi:

- **FIX 1 (materials §6.3, YÜKSEK)** — `assert_uom_for_material` guard'ı yalnız satış siparişinde çağrılıyordu; artık satınalma talebi (create+update), satınalma siparişi, mal kabul (yalnız PO'ya bağlı olmayan **standalone** satır) ve BOM bileşen satırlarında da çağrılıyor.
- **FIX 2 (materials §6.15, DÜŞÜK)** — `material_supplier_service.create/patch`: `is_preferred=True` → `_demote_other_preferred` ile malzeme başına diğer birincil tedarikçiler False.
- **FIX 3 (materials §6.5, ORTA)** — `GET /materials?usable_only=` opsiyonel filtresi (default False, geriye uyumlu): `is_active=True` + `discontinuation_date` null-veya-gelecek.

## As-is Doğrulama (qa-agent, koddan doğrulandı)
- ✅ Guard mantığı doğru: `material_usage_guard.py:62-82` üyelik kontrolü; küme boşsa/`uom_id=None` ise atlar. `base_unit_of_measure_id` NOT NULL olduğundan gerçek malzemede küme daima dolu.
- ✅ **En kritik regresyon riski temiz:** otomatik SAT üreten iki yol — MRP (`sales_requirement_plan_service.py:108-109` `_pick_stock_uom = stock or base`) ve üretim release→SAT (`production_service.py:1272`) — daima `stock`/`base` birimi kullanır → guard'ın geçerli kümesinin elemanı → **yeni guard bu otomatik akışları kırmaz.**
- ✅ Mal kabul + sipariş çift kontrolü tutarlı (guard = üyelik, PO/PR-satır eşitliği = birebir uyum).
- ✅ FIX 2 transaction güvenli: `BaseRepository.create/update` yalnız flush (commit endpoint sonunda); create'te yeni kayıt `keep_link_id` ile korunur; patch'te demote yalnız `is_preferred is True` iken tetiklenir.
- ✅ FIX 3 geriye uyumlu; filtre guard red kriteriyle simetrik.

## Bulgular ve Bu Oturumdaki Çözüm

| # | Önem | Bulgu | Durum |
|---|---|---|---|
| 1 | ORTA | **BOM guard legacy/dönüşüm-birimli reçeteleri kırabilir.** `bom_service._validate_lines` create+update'te tüm bileşenleri doğrular; bileşen birimi 4 slot dışındaysa re-save 400. | **Guard korundu (doğru davranış).** Deploy öncesi doğrulama gerekli (bkz. Açık Maddeler). Snapshot izolasyonu korunur — açık üretim emirleri etkilenmez. |
| 2 | ORTA | **Üretim 261 tüketimi dönüşümsüz** (`production_service.py:1489`); guard 4 birime daraltır ama boyut-uyumsuz olabilir. R-3 tam kapanmadı. | Yapısal sonraki iş; regresyon değil. KB'ye işlendi. |
| 3 | DÜŞÜK | **Mal kabulde PO sonrası birim seti değişirse guard 400.** | **ÇÖZÜLDÜ (2026-07-18):** guard artık yalnız `purchase_order_line_id is None` (standalone) satırda çağrılıyor; PO'lu satırda birim uyumu PO-satır eşitliğiyle garanti. |
| 4 | DÜŞÜK | `usable_only` bağlam-bloklarını (sales/purchase/production_blocked) filtrelemez → seçicide geç 400. | Bilinçli tasarım (bağlam-bağımsız liste); kodda belgeli. İstenirse `context=` param sonraki iş. |
| 5 | DÜŞÜK | Tek-birincil-tedarikçi **DB seviyesi** eşzamanlılık koruması yok (partial-unique index yok). | Tek-kullanıcı UI'da düşük olasılık; uygulama seviyesi yeterli kabul edildi. KB'ye işlendi. |

## Regresyon Matrisi (qa-agent)
| Değişiklik | Zincir | Durum |
|---|---|---|
| FIX 1 PR/PO/MAK guard | Satınalma→stok→finans, MRP→SAT, release→SAT | Tutuyor; otomatik SAT birimleri stock/base. |
| FIX 1 BOM guard | BOM→üretim, reçete snapshot izolasyonu | Snapshot korunur; yalnız yeni create/update etkilenir. |
| FIX 2 preferred demote | Malzeme↔tedarikçi | Diğer modüle kontrat yok; MRP `_pick_supplier` bozulmaz. |
| FIX 3 usable_only | Liste okuma | Default False → mevcut tüketiciler değişmez. |

## Test Durumu
- `pytest`: **175 passed, 20 skipped** (integration testler Postgres yokluğundan skip).
- Yeni saf-fonksiyon testleri: `tests/test_material_uom_guard.py` (6), `tests/test_material_supplier_preferred.py` (2).

## Açık Maddeler (Deploy Öncesi — Kullanıcı Ortamında Doğrulanmalı)
1. **BOM guard legacy veri:** Canlıda bileşen birimi malzemenin 4 slotu (base/sales/purchase/stock) dışında olan mevcut BOM var mı? Reçete/BOM editörü bileşen birimini malzemenin birimleriyle sınırlıyor mu? (Sınırlamıyor + legacy veri varsa BOM düzenleme 400'e takılır.)
2. **Integration E2E boşluğu:** MRP→SAT, üretim release→SAT, BOM create/edit (dönüşüm-birimli bileşenle) ve PO'ya bağlı mal kabul en az bir kez Postgres'li ortamda çalıştırılmalı — CI bu yolları skip ediyor.

## KB Güncellemeleri (bu oturumda yapıldı)
`materials.md §5/§6.3/§6.5/§6.15`, `procurement.md §5.4/§6/§7`, `bom.md §3.2/B-1`, `_relations.md kontrat matrisi/R-3` bayat iddialardan güncellendi.
