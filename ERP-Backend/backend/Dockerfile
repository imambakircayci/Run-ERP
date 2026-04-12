# syntax=docker/dockerfile:1.7
# Güncel taban: `docker compose build --pull backend` (BuildKit: DOCKER_BUILDKIT=1)
FROM python:3.13-slim-trixie AS runtime-base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_ROOT_USER_ACTION=ignore

WORKDIR /app

COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --upgrade pip setuptools wheel && \
    pip install -r requirements.txt

# Birim testleri: docker build --target test … veya docker compose --profile test run --rm test
FROM runtime-base AS test

COPY requirements-dev.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install -r requirements-dev.txt

COPY . .
ENV PYTHONPATH=/app

CMD ["python", "-m", "pytest", "-q", "tests"]

# Üretim imajı (varsayılan)
FROM runtime-base AS production

RUN groupadd -r erp && useradd -r -g erp -d /app -s /sbin/nologin erp

COPY . .
RUN chown -R erp:erp /app

USER erp

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health')" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "4"]
