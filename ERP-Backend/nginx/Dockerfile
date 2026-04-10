# linux/amd64: Windows Docker / karışık mimaride "Exec format error" önlemi
# mainline: güvenlik/yama güncellemeleri için düzenli `docker compose pull` önerilir
FROM --platform=linux/amd64 nginx:alpine

RUN rm /etc/nginx/conf.d/default.conf
COPY default.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
