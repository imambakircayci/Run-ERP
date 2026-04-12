# linux/amd64: Windows Docker / karışık mimaride "Exec format error" önlemi
# stable-alpine: güvenlik yamaları ile güncel nginx stable (yenile: `docker compose build --pull nginx`)
FROM --platform=linux/amd64 nginx:stable-alpine

RUN rm /etc/nginx/conf.d/default.conf
COPY default.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
