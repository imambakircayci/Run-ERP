# syntax=docker/dockerfile:1.12
# Resmi nginx:stable-alpine çoklu mimari; host mimarisine uygun katman çekilir.
FROM nginx:stable-alpine

LABEL org.opencontainers.image.title="run-erp-nginx"

RUN rm /etc/nginx/conf.d/default.conf
COPY default.conf /etc/nginx/conf.d/default.conf
# Güvenlik başlıkları snippet'i — conf.d DIŞINA konur (conf.d/*.conf otomatik server olarak
# yüklenir; snippet include ile çağrılır).
COPY security_headers.conf /etc/nginx/security_headers.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1/nginx-health || exit 1