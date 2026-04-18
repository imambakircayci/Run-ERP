# Run ERP

Monorepo: **ERP-Backend** (FastAPI + PostgreSQL + Redis + Nginx) ve **ERP-Frontend** (Next.js).

## Hızlı başlangıç (Docker)

**Backend** (API: `http://localhost`, doğrudan backend: `8000` iç ağda):

```bash
cd ERP-Backend
docker compose up -d --build
```

**Frontend** (`http://localhost:3000`):

```bash
cd ERP-Frontend
docker compose up -d --build
```

Backend için `ERP-Backend/.env` dosyasını örnek değişkenlere göre doldurun. Frontend build argümanı: `NEXT_PUBLIC_API_URL` (varsayılan `http://localhost`).

## Geliştirme

- Backend: `ERP-Backend/backend` — `uvicorn` ile çalışır (Docker içinde `--reload`).
- Frontend: `ERP-Frontend` — `npm run dev` veya `docker compose -f docker-compose.dev.yml`.

## Test ve entegrasyon raporu

Senaryo özeti, pytest envanteri, Docker komutları ve manuel E2E rehberi için kök dizindeki **[TEST_RAPORU_ERP.md](TEST_RAPORU_ERP.md)** dosyasına bakın. Şube (branch) yayılım sırası: **[docs/branch-migration-rollout.md](docs/branch-migration-rollout.md)**.

## Lisans

Proje içi kullanım.
