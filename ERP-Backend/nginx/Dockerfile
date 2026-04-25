# syntax=docker/dockerfile:1.12
# linux/amd64: Windows Docker / karışık mimaride "Exec format error" önlemi
# Yenile: `docker compose build --pull nginx` (resmi kararlı sürüm etiketi)
FROM --platform=linux/amd64 nginx:stable-alpine

LABEL org.opencontainers.image.title="run-erp-nginx"

RUN rm /etc/nginx/conf.d/default.conf
COPY default.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1/nginx-health || exit 1