#!/usr/bin/env bash
# 声动聆康 ECS 首次部署脚本（Ubuntu 22.04，以 root 在仓库根目录执行）
#
# 用法：
#   DOMAIN=your.domain ADMIN_PASSWORD='强密码' bash deploy/scripts/provision.sh
#
# 说明：
#   - 仓库放在 /opt/shengdonglingkang，且 frontend/dist 已在本地构建并上传
#   - DOMAIN 留空时先装 HTTP 版 nginx；域名解析生效后再执行 certbot 申请证书并切换到 HTTPS 配置
set -euo pipefail

APP_DIR=/opt/shengdonglingkang
WEB_ROOT=/var/www/shengdonglingkang
LOG_DIR=/var/log/shengdonglingkang
ENV_FILE="$APP_DIR/server/.env"
DOMAIN="${DOMAIN:-}"
ADMIN_USER="${ADMIN_USER:-admin}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-}"

if [ "$(id -u)" -ne 0 ]; then echo "请用 root 执行" >&2; exit 1; fi
if [ ! -f "$APP_DIR/server/package.json" ]; then echo "未找到 $APP_DIR/server，请先把仓库放到 $APP_DIR" >&2; exit 1; fi

echo "== 1/9 安装基础软件 =="
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y nginx mysql-server curl ca-certificates gnupg ufw

if ! command -v node >/dev/null 2>&1; then
  echo "== 安装 Node.js 20 (NodeSource) =="
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "== 2/9 配置 MySQL（改端口 3307、仅本机监听） =="
cat > /etc/mysql/mysql.conf.d/zz-shengdonglingkang.cnf <<'MYCNF'
[mysqld]
port = 3307
bind-address = 127.0.0.1
mysqlx = 0
skip-name-resolve
character-set-server = utf8mb4
collation-server = utf8mb4_unicode_ci
local_infile = 0
MYCNF
systemctl enable --now mysql
systemctl restart mysql
for _ in $(seq 1 30); do mysqladmin ping --silent && break; sleep 1; done

echo "== 3/9 初始化数据库与最小权限账号 =="
mysql < "$APP_DIR/server/sql/schema.sql"

if [ ! -f "$ENV_FILE" ]; then
  echo "== 生成 server/.env =="
  DB_PASSWORD=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | cut -c1-24)
  JWT_SECRET=$(openssl rand -hex 32)
  cat > "$ENV_FILE" <<ENVEOF
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
TRUST_PROXY=true

DB_HOST=127.0.0.1
DB_PORT=3307
DB_USER=pd_app
DB_PASSWORD=${DB_PASSWORD}
DB_NAME=shengdonglingkang
DB_POOL=10

JWT_SECRET=${JWT_SECRET}
JWT_EXPIRES_IN=7d
COOKIE_SECURE=false

LOG_DIR=${LOG_DIR}
ENVEOF
  chmod 600 "$ENV_FILE"
fi

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

mysql <<SQLEOF
CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASSWORD}';
ALTER USER '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASSWORD}';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM '${DB_USER}'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON shengdonglingkang.* TO '${DB_USER}'@'127.0.0.1';
FLUSH PRIVILEGES;
SQLEOF

echo "== 4/9 安装后端依赖与管理员账号 =="
cd "$APP_DIR/server"
npm ci --omit=dev --no-audit --no-fund

if [ -z "$ADMIN_PASSWORD" ]; then
  if [ -f /root/shengdonglingkang-admin.txt ]; then
    ADMIN_PASSWORD=$(sed -n 's/^password=//p' /root/shengdonglingkang-admin.txt)
  else
    ADMIN_PASSWORD=$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | cut -c1-16)
  fi
fi
npm run create-admin -- "$ADMIN_USER" "$ADMIN_PASSWORD" >/dev/null
umask 077
printf 'username=%s\npassword=%s\n' "$ADMIN_USER" "$ADMIN_PASSWORD" > /root/shengdonglingkang-admin.txt
umask 022
echo "管理员账号已写入 /root/shengdonglingkang-admin.txt"

echo "== 5/9 系统用户与目录 =="
id -u pdapi >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin pdapi
mkdir -p "$LOG_DIR" "$WEB_ROOT" /var/www/certbot /var/backups/shengdonglingkang
chown -R pdapi:pdapi "$LOG_DIR"
chmod 750 "$LOG_DIR"
chown -R root:pdapi "$APP_DIR"
chmod -R g+rX,o-rwx "$APP_DIR"
chmod 640 "$ENV_FILE"

echo "== 6/9 部署前端静态文件 =="
if [ -d "$APP_DIR/frontend/dist" ]; then
  rm -rf "${WEB_ROOT:?}"/*
  cp -r "$APP_DIR/frontend/dist/." "$WEB_ROOT/"
  chown -R www-data:www-data "$WEB_ROOT"
else
  echo "警告：未找到 frontend/dist，跳过静态文件复制" >&2
fi

echo "== 7/9 安装 systemd 服务 =="
cp "$APP_DIR/deploy/systemd/shengdonglingkang-api.service" /etc/systemd/system/shengdonglingkang-api.service
systemctl daemon-reload
systemctl enable shengdonglingkang-api
systemctl restart shengdonglingkang-api

echo "== 8/9 nginx、logrotate、定时备份 =="
rm -f /etc/nginx/sites-enabled/default
if [ -n "$DOMAIN" ] && [ -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]; then
  sed "s/__DOMAIN__/${DOMAIN}/g" "$APP_DIR/deploy/nginx/shengdonglingkang.conf" > /etc/nginx/sites-available/shengdonglingkang
else
  cp "$APP_DIR/deploy/nginx/shengdonglingkang-http-only.conf" /etc/nginx/sites-available/shengdonglingkang
fi
ln -sf /etc/nginx/sites-available/shengdonglingkang /etc/nginx/sites-enabled/shengdonglingkang
nginx -t
systemctl reload nginx

cp "$APP_DIR/deploy/logrotate/shengdonglingkang" /etc/logrotate.d/shengdonglingkang

cat > /etc/cron.d/shengdonglingkang-backup <<'CRONEOF'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 3 * * * root /opt/shengdonglingkang/deploy/scripts/backup-mysql.sh >> /var/log/shengdonglingkang/backup.log 2>&1
0 4 1 * * root /opt/shengdonglingkang/deploy/scripts/restore-drill.sh >> /var/log/shengdonglingkang/restore-drill.log 2>&1
CRONEOF
chmod 644 /etc/cron.d/shengdonglingkang-backup
chmod +x "$APP_DIR/deploy/scripts/"*.sh

echo "== 9/9 本机防火墙（ufw，仅 22/80/443） =="
ufw allow 22/tcp >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status | head -8

echo "== 完成 =="
systemctl --no-pager --lines=0 status shengdonglingkang-api || true
curl -sS -m 5 http://127.0.0.1/api/health || true
echo
