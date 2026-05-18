# Run ERP

Monorepo: **ERP-Backend** (FastAPI + PostgreSQL + Redis + Nginx) ve **ERP-Frontend** (Next.js).

## Hızlı başlangıç (Docker)

### Tüm yığın (önerilen — kök dizin)

PostgreSQL 15, Redis 8, backend, Next.js ve Nginx (Nginx varsayılan **8080**, ortam değişkenleriyle değişir):

```bash
cd "/path/to/Run ERP"
docker compose up -d --build
```

- **Arayüz:** `http://localhost` (Nginx) veya `http://localhost:3000`
- **API / Socket.IO:** `http://localhost/api/...`, `http://localhost/socket.io/` veya doğrudan `http://localhost:8000`

`ERP-Backend/.env` dosyasını doldurun. Backend konteyneri açılışta önce gerekirse şema oluşturur, ardından **`alembic upgrade head`** çalıştırır. Geçici olarak migration atlamak için `SKIP_DB_MIGRATE=1`, `create_all` adımını atlamak için `SKIP_DB_BOOTSTRAP=1` kullanılabilir.

### Güncelleme (PostgreSQL / Redis verisi silinmez)

Kod veya imaj güncellemesi için kök dizinde:

```bash
docker compose up -d --build
```

`postgres_data` ve `redis_data` volume’ları aynı kalır; yalnızca konteynerler yenilenir, migration’lar entrypoint ile uygulanır.

**Dikkat:** `docker compose down -v` veya volume’ları elle silmek **tüm kalıcı veriyi** (DB + Redis) yok eder. Bunu yalnızca kasıtlı “sıfırdan kurulum” istediğinizde kullanın; normal güncellemede **`-v` kullanmayın**.

### Yerel frontend geliştirme

API için kök dizindeki yığından backend çalışırken örneğin:

```bash
cd ERP-Frontend && docker compose -f docker-compose.dev.yml up
```

Üretim yığından yükseltme: yalnızca kök dizinde `docker compose up -d --build`.

Frontend build argümanı: `NEXT_PUBLIC_API_URL` (Nginx arkasında genelde boş / göreli).

## Geliştirme

- Backend: `ERP-Backend/backend` — `uvicorn` ile çalışır (Docker içinde `--reload`).
- Frontend: `ERP-Frontend` — `npm run dev` veya `docker compose -f docker-compose.dev.yml`.

## Test ve entegrasyon raporu

Senaryo özeti, pytest envanteri, Docker komutları ve manuel E2E rehberi için kök dizindeki **[TEST_RAPORU_ERP.md](TEST_RAPORU_ERP.md)** dosyasına bakın. Şube (branch) yayılım sırası: **[docs/branch-migration-rollout.md](docs/branch-migration-rollout.md)**.

## Lisans

Proje içi kullanım.
