# KOBİ ERP Backend

Türkiye'deki küçük ve orta ölçekli işletmeler (KOBİ) için geliştirilmiş, kurumsal seviye (Enterprise-Grade) bir ERP backend sistemi.

Bu klasör monorepo içinde **`ERP-Backend/`** olarak durur. Docker ile tam kurulum **monorepo kökündeki** `docker-compose.yml` ile yapılır (`runerp`). Arayüz **`../ERP-Frontend/`** içindedir.

## Mimari

```
Nginx (Shield) → FastAPI (Brain) → PostgreSQL (Memory)
                                  ↘ Redis (Fast Track)
```

| Katman | Sorumluluk |
|--------|-----------|
| **Nginx** | SSL sonlandırma, rate limiting, güvenlik header'ları, reverse proxy |
| **FastAPI** | Asenkron iş mantığı, JWT auth, input validation |
| **PostgreSQL** | Schema-based multi-tenancy ile izole veri saklama |
| **Redis** | Oturum yönetimi, rate limiting cache |

## Multi-Tenancy Modeli

Her şirket (tenant) veritabanında kendi PostgreSQL şemasında çalışır:

- `public` şeması → `tenants` sistem tablosu
- `tenant_abc123ef` şeması → Şirket A'nın tüm tabloları (users, ...)
- `tenant_def456ab` şeması → Şirket B'nin tüm tabloları

Veri izolasyonu PostgreSQL `search_path` mekanizmasıyla garanti altındadır.

## Proje Yapısı

(`ERP-Backend/` kökünden göreli yollar)

```
backend/
├── alembic/              # DB migration yönetimi
├── app/
│   ├── main.py           # FastAPI uygulama giriş noktası
│   ├── core/             # Config, Security (JWT/bcrypt), Exceptions, Constants
│   ├── db/               # Async session manager, Base model sınıfları
│   ├── api/v1/           # Endpoint tanımları (auth, tenants, users, health)
│   ├── schemas/          # Pydantic v2 request/response modelleri
│   ├── models/           # SQLAlchemy 2.0 domain modelleri
│   ├── services/         # İş mantığı katmanı
│   ├── repositories/     # Veritabanı erişim soyutlaması
│   └── middlewares/      # Tenant context middleware
```

## Hızlı Başlangıç

### 1. Ortam Değişkenlerini Ayarla

`ERP-Backend/` kökünde `.env` oluşturun (şifreler, JWT secret, System API Key, veritabanı ve Redis ayarları).

### 2. Docker ile Ayağa Kaldır

```bash
cd ..             # monorepo kökü (Run ERP)
docker compose up -d --build
```

Özet erişim (varsayılan portlar; `NGINX_HOST_PORT` vb. ile değişebilir):

- Arayüz / API ön kapı: `http://localhost:8080` (Nginx)
- Backend doğrudan: `http://localhost:8000`
- PostgreSQL: `localhost:5432`
- Redis: `localhost:6379`

### 3. İlk Tenant'ı Oluştur

```bash
curl -X POST http://localhost:8080/api/v1/tenants \
  -H "Content-Type: application/json" \
  -H "X-System-API-Key: <.env'deki SYSTEM_API_KEY>" \
  -d '{
    "name": "Demo Şirket",
    "admin_email": "admin@demo.com",
    "admin_password": "GucluSifre123!",
    "admin_full_name": "Sistem Yöneticisi"
  }'
```

Yanıttan gelen `id` değerini not al — bu senin `X-Tenant-ID` header'ın olacak.

### 4. Giriş Yap

Tenant, kayıtlı **e-posta** adresine göre otomatik seçilir; `X-Tenant-ID` gerekmez.

```bash
curl -X POST http://localhost:8080/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "admin@demo.com",
    "password": "GucluSifre123!"
  }'
```

## Alembic Migration'ları

```bash
# Public şeması için migration oluştur (ERP-Backend kökünden)
cd backend
alembic revision --autogenerate -m "create tenants table"
alembic upgrade head

# Belirli bir tenant şeması için
alembic -x schema_name=tenant_abc123ef upgrade head
```

## Güvenlik Kontrol Listesi

- [x] Schema-based veri izolasyonu (tenant A, tenant B verisine erişemez)
- [x] Bcrypt ile şifre hashleme
- [x] JWT access + refresh token yapısı
- [x] Nginx seviyesinde rate limiting
- [x] Güvenlik header'ları (X-Frame-Options, CSP, HSTS, vb.)
- [x] System API Key ile tenant yönetimi koruması
- [x] Pydantic v2 ile katı input validation
- [x] Connection pool'a dönen bağlantılarda search_path sıfırlama
- [x] SQL injection koruması (schema adı regex doğrulaması)

## Güvenlik Testi (Sanity Check)

Tenant izolasyonunu test etmek için:

```bash
# Tenant A'nın ID'si ile Tenant B'nin verisine erişmeye çalış
curl http://localhost:8080/api/v1/users \
  -H "X-Tenant-ID: <tenant-a-uuid>" \
  -H "Authorization: Bearer <tenant-b-token>"
```

JWT'deki `tenant_id` ile header'daki `X-Tenant-ID` eşleşmezse → **403 Forbidden**.

## Birim testleri ve entegrasyon raporu

```bash
cd backend
python -m pytest tests -q
```

Monorepo kökündeki **[../TEST_RAPORU_ERP.md](../TEST_RAPORU_ERP.md)** dosyası güncel pytest sayısı, senaryo kodları (S11–S26) ve manuel doğrulama adımlarını içerir.

## Teknoloji Yığını

| Teknoloji | Versiyon | Rol |
|-----------|----------|-----|
| Python | 3.12 | Runtime |
| FastAPI | ≥0.115 | Web framework |
| SQLAlchemy | ≥2.0 (Async) | ORM |
| PostgreSQL | 16 | Veritabanı |
| Redis | 7 | Cache / Rate limit |
| Nginx | latest | Reverse proxy |
| Alembic | ≥1.14 | DB migrations |
| Pydantic | ≥2.10 | Validation |
| PyJWT | ≥2.9 | Token yönetimi |

## Lisans

Proprietary — Tüm hakları saklıdır.
