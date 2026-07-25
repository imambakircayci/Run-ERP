# syntax=docker/dockerfile:1.12
# Güncelleme: `docker compose build --pull backend` (BuildKit: DOCKER_BUILDKIT=1)
# Debian 12 bookworm; 3.14.x yamaları için sabit sürüm yerine minor izleme
FROM python:3.14-slim-bookworm AS runtime-base

LABEL org.opencontainers.image.title="run-erp-backend" \
      org.opencontainers.image.description="Run ERP FastAPI API"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_ROOT_USER_ACTION=ignore \
    PIP_DEFAULT_TIMEOUT=120

WORKDIR /app

# Restic kurulumu (Cloudflare R2 entegrasyonu için)
RUN apt-get update && apt-get install -y restic postgresql-client && rm -rf /var/lib/apt/lists/*

# PyPI: yavaş/bozuk ağ veya SSL kesintisinde (SSLEOF, read timeout) kurulumun düşmemesi için
COPY requirements.txt .
RUN pip install --retries 15 --timeout 120 --upgrade pip setuptools wheel && \
    pip install --retries 15 --timeout 120 -r requirements.txt

# Birim testleri: docker build --target test … veya docker compose --profile test run --rm test
FROM runtime-base AS test

COPY requirements-dev.txt .
RUN pip install --retries 15 --timeout 120 -r requirements-dev.txt

COPY . .
ENV PYTHONPATH=/app

CMD ["python", "-m", "pytest", "-q", "tests"]

# Yerel / docker-compose ile ./backend:/app birimi: --reload, root (birim izinleri için)
FROM runtime-base AS development

COPY . .
ENV PYTHONPATH=/app

RUN sed -i 's/\r$//' /app/docker-entrypoint.sh && chmod +x /app/docker-entrypoint.sh

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health')" || exit 1

ENTRYPOINT ["/bin/sh", "/app/docker-entrypoint.sh"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]

# Üretim imajı (birim yok, çok işçili uvicorn)
FROM runtime-base AS production

RUN groupadd -r erp && useradd -r -g erp -d /app -s /sbin/nologin erp

COPY . .
RUN mkdir -p /var/app/uploads && \
    sed -i 's/\r$//' /app/docker-entrypoint.sh && chmod +x /app/docker-entrypoint.sh && \
    chown -R erp:erp /app /var/app/uploads

USER erp

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health')" || exit 1

ENTRYPOINT ["/bin/sh", "/app/docker-entrypoint.sh"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "4"]