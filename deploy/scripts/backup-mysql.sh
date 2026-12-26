#!/usr/bin/env bash
# 声动聆康 MySQL 每日备份
# 由 /etc/cron.d/shengdonglingkang-backup 每天 03:30 以 root 执行
# 可选上传阿里云 OSS：在 .env 中设置 OSS_BUCKET，并安装配置好 ossutil
# （/root/.ossutilconfig 的基础 endpoint 需带 https://，如 https://oss-cn-hongkong-internal.aliyuncs.com）
set -euo pipefail

BACKUP_DIR=/var/backups/shengdonglingkang
KEEP_DAYS=14
ENV_FILE=/opt/shengdonglingkang/server/.env

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

STAMP=$(date +%Y%m%d-%H%M%S)
OUT="$BACKUP_DIR/${DB_NAME}-${STAMP}.sql.gz"

MYSQL_PWD="$DB_PASSWORD" mysqldump \
  -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" \
  --single-transaction --skip-triggers --no-tablespaces --default-character-set=utf8mb4 \
  "$DB_NAME" | gzip -9 > "$OUT"

chmod 600 "$OUT"
echo "[$(date -Is)] backup ok: $OUT ($(stat -c%s "$OUT") bytes)"

# 清理超过保留期的本地备份
find "$BACKUP_DIR" -name "${DB_NAME}-*.sql.gz" -mtime +"$KEEP_DAYS" -delete

# 可选：上传到阿里云 OSS
if [ -n "${OSS_BUCKET:-}" ] && command -v ossutil >/dev/null 2>&1; then
  ossutil cp "$OUT" "oss://${OSS_BUCKET}/mysql-backup/" --force
  echo "[$(date -Is)] oss upload ok: oss://${OSS_BUCKET}/mysql-backup/$(basename "$OUT")"
fi
