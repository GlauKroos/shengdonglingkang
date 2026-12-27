#!/usr/bin/env bash
# 声动聆康服务器端更新部署（在 /opt/shengdonglingkang 下以 root 执行）
# 前提：代码已更新（git pull），frontend/dist 已由本地构建后上传
set -euo pipefail

APP_DIR=/opt/shengdonglingkang
WEB_ROOT=/var/www/shengdonglingkang

cd "$APP_DIR"

echo "== 后端依赖 =="
(cd server && npm ci --omit=dev --no-audit --no-fund)
chown -R root:pdapi "$APP_DIR"
chmod -R g+rX,o-rwx "$APP_DIR"
chmod 640 "$APP_DIR/server/.env"

if [ -d "$APP_DIR/frontend/dist" ]; then
  echo "== 同步前端构建产物 =="
  rm -rf "${WEB_ROOT:?}"/*
  cp -r "$APP_DIR/frontend/dist/." "$WEB_ROOT/"
  chown -R www-data:www-data "$WEB_ROOT"
fi

echo "== 重启后端 =="
systemctl restart shengdonglingkang-api

echo "== 重载 nginx =="
nginx -t && systemctl reload nginx

echo "== 健康检查（经回环 https） =="
health_ok=0
for _ in $(seq 1 10); do
  if curl -fsSk -m 3 https://127.0.0.1/api/health; then echo; health_ok=1; break; fi
  sleep 1
done
if [ "$health_ok" != 1 ]; then
  echo "健康检查失败" >&2
  exit 1
fi

echo "部署完成"
