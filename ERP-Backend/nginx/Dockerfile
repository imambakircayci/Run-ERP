# linux/amd64: Windows Docker / karışık mimaride "Exec format error" önlemi
FROM --platform=linux/amd64 nginx:1.29-alpine

RUN rm /etc/nginx/conf.d/default.conf
COPY default.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
