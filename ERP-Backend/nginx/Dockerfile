# syntax=docker/dockerfile:1
# Mimari: host’a uygun (arm64/amd64). Windows’ta sorun olursa: FROM --platform=linux/amd64 nginx:stable-alpine
FROM nginx:stable-alpine

LABEL org.opencontainers.image.title="run-erp-nginx"

RUN rm /etc/nginx/conf.d/default.conf
COPY default.conf /etc/nginx/conf.d/default.conf

EXPOSE 80