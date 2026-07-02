# Birim Test & Dinamik Test Yapısı — Öneri Dokümanı

**Tarih:** 2026-06-27
**Amaç:** "Süreçler ve metotlar için birim testler" — sonraki aşamada kurulacak dinamik test yapısı için yol haritası. Bu doküman, malzeme/stok/mal-kabul kodları analiz edilirken çıkan **somut, dosya:fonksiyon bazlı** birim test fırsatlarını ve katman mimarisini önerir. (Uygulama bu aşamada YAPILMADI; bu bir öneri/plandır.)

> İlke: **E2E suite akışı (happy-path + iş kuralı) doğrular; birim testler saf mantığı (locale parse, hesap, durum geçişi, guard kararı) doğrular.** İkisi tamamlayıcıdır — E2E pahalı/yavaş, birim test ucuz/hızlı. Hata önce birim testte yakalanmalı.

---

## 1. Mevcut durum

- **Backend:** E2E API suite var (`docs/qa/scripts/sales_e2e_api.py`, `materials_e2e_api.py`) ama **pytest birim testi yok**. Servis/repository/hesap mantığı yalnız uçtan-uca, canlı docker'a karşı test ediliyor → yavaş, izole değil, regresyon dar.
- **Frontend:** `vitest` kurulu (`package.json` → `vitest`, `node_modules/.bin/vitest`) ama malzeme/stok için **anlamlı test dosyası yok**. En kritik saf-mantık (locale sayı parse) hiç test edilmemiş — bu yüzden satış ekranlarında tekrar tekrar regresyon yaşandı.

---

## 2. Katman stratejisi — neyi nerede test etmeli

| Katman | Araç | Ne test edilir | Hız |
|---|---|---|---|
| **Saf yardımcılar** (parse, format, hesap) | vitest (FE) / pytest (BE) | locale parse, tutar/KDV hesabı, miktar yuvarlama, durum makinesi | ms |
| **Servis mantığı** (BE) | pytest + sahte/in-memory repo | pasif-blok guard kararı, stok delta, negatif-stok guard, durum geçişi | ms–s |
| **Bileşen davranışı** (FE) | vitest + Testing Library | Enter guard, çift-tıklama disable, over-cap uyarısı | s |
| **Uçtan uca akış** | mevcut E2E API suite | belge yaşam döngüsü, voucher, çoklu-servis kuralları | s–dk |

**"Dinamik yapı" önerisi:** Test senaryolarını **veri-güdümlü (parametrik)** yaz. Tek bir `it.each`/`pytest.mark.parametrize` tablosu, onlarca girdi/beklenen-çıktı satırını sürer. Yeni kural = tabloya bir satır. Aşağıdaki örnekler bu kalıpta.

---

## 3. P0 — En yüksek getirili birim testler (önce bunlar)

### 3.1 Locale-aware sayı parse (FE, vitest) — **en kritik**
Bu hata satışta 5+ kez tekrarladı, şimdi stok/malzemede de var. Paylaşılan parser yazılınca (P1-B fix) **ilk iş bu testtir**.

Hedef: `parseSalesDecimal` (mevcut, `salesTotals.ts`) + yeni paylaşılan stok/malzeme parser'ı.

```ts
// __tests__/localeDecimal.test.ts
import { describe, it, expect } from 'vitest'
import { parseSalesDecimal } from '@/features/sales/utils/salesTotals'

describe('parseSalesDecimal (TR locale)', () => {
  it.each([
    ['1.500,00', 1500],      // binlik nokta + ondalık virgül
    ['1.500',    1500],      // pür binlik (belirsiz — beklenen davranışı sabitle)
    ['1500,50',  1500.5],    // yalnız ondalık virgül
    ['1500.50',  1500.5],    // İngiliz format
    ['0,0001',   0.0001],    // sub-0.001 (satır düşmesi regresyonu)
    ['',         null],      // boş
    ['abc',      null],      // geçersiz
    ['1.234.567,89', 1234567.89],
  ])('parse(%s) = %s', (input, expected) => {
    expect(parseSalesDecimal(input)).toBe(expected)
  })
})
```
> Aynı tablo `hareket-yeni`/`depo-transfer`/`MaterialCreateWizard`'ın kullanacağı parser'a da uygulanmalı. Tek tablo, çok tüketici.

### 3.2 Pasif/blok guard kararı (BE, pytest) — **P1-A fix'inin testi**
Paylaşılan `assert_material_usable(mat, context)` yardımcısı yazılınca (öneri: `app/services/_material_guard.py`), saf karar fonksiyonu repo/DB'siz test edilir:

```python
# tests/services/test_material_guard.py
import pytest
from app.services._material_guard import assert_material_usable, MaterialBlockedError

class M:  # hafif sahte malzeme
    def __init__(self, **k): self.__dict__.update(
        dict(is_active=True, sales_blocked=False, purchase_blocked=False,
             production_blocked=False, discontinuation_date=None, **k))

@pytest.mark.parametrize("mat,ctx,ok", [
    (M(),                          "sales",      True),
    (M(is_active=False),           "sales",      False),
    (M(sales_blocked=True),        "sales",      False),
    (M(sales_blocked=True),        "purchase",   True),   # satış bloğu satınalmayı etkilemez
    (M(purchase_blocked=True),     "purchase",   False),
    (M(production_blocked=True),   "production", False),
    (M(is_active=False),           "purchase",   False),
])
def test_material_usability(mat, ctx, ok):
    if ok:
        assert_material_usable(mat, ctx)          # hata atmamalı
    else:
        with pytest.raises(MaterialBlockedError):
            assert_material_usable(mat, ctx)
```
> Bu test, fix'i **uygulamadan önce** yazılırsa (TDD) guard'ın doğru tasarımını zorlar; tüm belge servisleri bu tek fonksiyonu çağırır.

### 3.3 Stok hareketi delta & negatif-stok guard (BE, pytest)
`stock_service` içindeki saf hesap (`delta = quantity * stock_effect`) ve negatif-stok kararı repo'suz test edilebilir:

```python
@pytest.mark.parametrize("code,effect", [
    ("501", +1), ("101", +1), ("603", +1), ("712", +1),
    ("551", -1), ("601", -1), ("711", -1), ("122", -1),
])
def test_stock_effect_sign(code, effect):
    assert MOVEMENT_BY_CODE[code].stock_effect == effect

@pytest.mark.parametrize("on_hand,delta,allow_neg,ok", [
    (10, -5,  False, True),
    (10, -15, False, False),   # negatif → red
    (10, -15, True,  True),    # allow_negative → izin
    (0,  +20, False, True),
])
def test_negative_stock_guard(on_hand, delta, allow_neg, ok):
    assert can_apply_movement(on_hand, delta, allow_neg) == ok
```

---

## 4. P1 — Bileşen davranış testleri (FE, vitest + Testing Library)

### 4.1 Enter-submit guard
Regresyonu yakalamak için her kritik formda:
```tsx
it('Enter tuşu form göndermez (textarea hariç)', async () => {
  render(<StockMovementForm />)
  const qty = screen.getByLabelText('Miktar')
  fireEvent.keyDown(qty, { key: 'Enter' })
  expect(mockPostMovement).not.toHaveBeenCalled()   // Enter kayıt yapmamalı
})
it('Kaydet butonu hareketi gönderir', async () => {
  render(<StockMovementForm />)
  fireEvent.click(screen.getByRole('button', { name: /kaydet/i }))
  expect(mockPostMovement).toHaveBeenCalledOnce()
})
```

### 4.2 Çift-tıklama / over-cap
- "Kaydet" tıklandıktan sonra buton `disabled` → ikinci tık no-op.
- `transfer` ekranında miktar > eldeki → uyarı görünür, submit bloklu.

---

## 5. P2 — Backend servis testleri (durum geçişi)

Mevcut E2E senaryolarının (MAL-01..12, SAT-01..17) **mantık çekirdeğini** izole pytest'e indir. Örn. durum makinesi:
```python
@pytest.mark.parametrize("delivered,invoiced,total,expected", [
    (0,  0,  10, "CONFIRMED"),
    (4,  0,  10, "PARTIALLY_DELIVERED"),
    (10, 0,  10, "DELIVERED"),
    (10, 10, 10, "INVOICED"),
])
def test_order_status_derivation(delivered, invoiced, total, expected):
    assert derive_order_status(delivered, invoiced, total) == expected
```
> Böylece her kombinasyon docker'a gerek kalmadan ms'de doğrulanır; E2E yalnız "kablolama" doğrular.

---

## 5.1 Fuzz / property-based test (monkey testinden türetme)

Monkey testi (`materials_monkey_test.py`) **çalışma zamanında** uçları döver; bunu **birim katmanına** indirgemek için property-based test (Hypothesis/BE, fast-check/FE) önerilir. Monkey'in bulduğu MONKEY-1 (aşırı sayı → 500) tam da bir sınır-değer property'sidir:

```python
# tests/services/test_numeric_bounds.py — Hypothesis
from hypothesis import given, strategies as st
from decimal import Decimal

@given(q=st.decimals(min_value=Decimal("1e13"), max_value=Decimal("1e40"), allow_nan=False))
def test_quantity_over_db_range_rejected_not_crashed(q):
    # DB NUMERIC(18,4) sınırını aşan miktar 422/400 ile reddedilmeli, 500 ile DEĞİL.
    err = validate_movement_quantity(q)        # önerilen saf doğrulayıcı
    assert err is not None                      # zarif red; istisna fırlatmadan
```
Aynı property fiyat/oran/`lead_time_days` için tekrarlanır. Bu, monkey'in rastgele yakaladığını **deterministik** hale getirir ve regresyonu kalıcı önler.

## 6. Önerilen dizin & komut yapısı

```
ERP-Backend/backend/
  tests/
    conftest.py                 # sahte repo / in-memory session fixture'ları
    services/test_material_guard.py
    services/test_stock_service.py
    services/test_status_derivation.py
  pytest.ini                    # asyncio_mode=auto, testpaths=tests
ERP-Frontend/
  src/**/__tests__/*.test.ts(x) # parser + bileşen testleri (vitest)
  vitest.config.ts              # zaten vitest var; jsdom ortamı ekle
```

Komutlar (öneri, `package.json`/Makefile'a eklenecek):
- FE birim: `npm run test` (vitest) — CI'da `vitest run --coverage`
- BE birim: `pytest -q` (docker dışı, saf mantık) — `pytest tests/services`
- E2E (canlı): `python docs/qa/scripts/{sales,materials}_e2e_api.py` (docker yığını gerekli)

---

## 7. Uygulama sırası (öneri)

1. **FE locale parse testi** (3.1) — fix'le birlikte; en çok regresyon buradan geldi.
2. **BE pasif-blok guard testi** (3.2) — P1-A fix'iyle TDD.
3. **BE stok delta/negatif guard** (3.3).
4. **FE Enter/çift-tık bileşen testleri** (4.x).
5. **BE durum geçişi** (5) — E2E mantığının ucuz katmanı.
6. CI entegrasyonu (FE+BE birim testler her PR'da; E2E nightly/manuel).

> Not: Buradaki kod blokları **şablondur**, gerçek imzalar fix sırasında netleşecek (özellikle paylaşılan parser ve `assert_material_usable` adları). Önce P1 düzeltmeleri uygulanırken bu testler "fix'in kanıtı" olarak yazılmalı.
