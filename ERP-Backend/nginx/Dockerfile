# syntax=docker/dockerfile:1.14
# linux/amd64: Windows Docker / karışık mimaride "Exec format error" önlemi
# Yenile: `docker compose build --pull nginx`
FROM --platform=linux/amd64 nginx:stable-alpine

LABEL org.opencontainers.image.title="run-erp-nginx"

RUN rm /etc/nginx/conf.d/default.conf
COPY default.conf /etc/nginx/conf.d/default.conf

EXPOSE 80