# Entegrasyon testleri — ne işe yarar?

## Tam entegrasyon iskeleti nedir?

**Birim test** (projede çoğu `tests/test_*.py`): Kod parçalarını (saf fonksiyon, şema, mock servis) **gerçek veritabanı veya HTTP sunucusu olmadan** çalıştırır. Hızlıdır; CI’da her commit’te koşması uygundur.

**Entegrasyon testi**: Uygulamanın **dış sistemlerle birlikte** davranışını doğrular:

- **Veritabanı:** PostgreSQL’e gerçek bağlantı, şema oluşturma, `AsyncSession`, transaction.
- (İleride) **HTTP:** FastAPI uygulaması + `httpx` / `TestClient`, gerçek veya test JWT, `X-Tenant-ID` başlığı.
- (İsteğe bağlı) **Testcontainers:** CI’da boş bir Postgres konteyneri açıp URL’i testlere vermek.

Bu klasördeki **iskelet**, veritabanı entegrasyonu için ortak fixture’ları ve örnek senaryoları sağlar; satış / stok / fiş gibi ağır senaryoları buraya adım adım ekleyebilirsiniz.

## Gereksinimler

1. Boş veya test amaçlı bir PostgreSQL veritabanı (üretim DB kullanmayın).
2. Ortam değişkeni:

```bash
# Örnek (Windows PowerShell)
$env:INTEGRATION_DATABASE_URL = "postgresql+asyncpg://erp:erp@127.0.0.1:5432/erp_integration_test"
```

URL, uygulamanın kullandığı `postgresql+asyncpg://` biçiminde olmalıdır.

## Çalıştırma

```bash
cd backend

# Sadece birim testler (entegrasyon hariç — hızlı)
python -m pytest tests/ -m "not integration" -q

# Sadece entegrasyon testleri
python -m pytest tests/integration -m integration -q

# Hepsi (INTEGRATION_DATABASE_URL yoksa entegrasyon testleri skip olur)
python -m pytest tests/ -q
```

## Güvenlik

- `INTEGRATION_DATABASE_URL` yoksa entegrasyon testleri **atlanır** (skip); CI’da DB kurmadan yeşil kalır.
- Entegrasyon testleri tenant şeması oluşturup siler; yine de yalnızca test veritabanı kullanın.

## Sonraki adımlar (öneri)

- [ ] `httpx.AsyncClient` + `ASGITransport` ile `/api/v1/...` çağrıları (auth + tenant header).
- [ ] Testcontainers ile `postgres:16` otomatik başlatma.
- [ ] Satış akışı: sipariş → iki teslimat → birleşik fatura → 601 ve `PARTNER_DEBIT` varlığı assert.
