#!/usr/bin/env bash
# 恢复演练：把最新备份恢复到一个临时库，输出各表行数后清理
# 用法（root）：bash /opt/shengdonglingkang/deploy/scripts/restore-drill.sh
set -euo pipefail

BACKUP_DIR=/var/backups/shengdonglingkang
DRILL_DB=shengdonglingkang_drill

LATEST=$(ls -1t "$BACKUP_DIR"/shengdonglingkang-*.sql.gz 2>/dev/null | head -1 || true)
if [ -z "$LATEST" ]; then
  echo "未找到备份文件：$BACKUP_DIR/shengdonglingkang-*.sql.gz" >&2
  exit 1
fi

echo "[$(date -Is)] 使用备份: $LATEST ($(stat -c%s "$LATEST") bytes)"

counts() {
  mysql -N -e "SELECT 'users', COUNT(*) FROM $1.users
               UNION ALL SELECT 'records', COUNT(*) FROM $1.records
               UNION ALL SELECT 'op_logs', COUNT(*) FROM $1.op_logs
               UNION ALL SELECT 'datasets', COUNT(*) FROM $1.datasets
               UNION ALL SELECT 'subjects', COUNT(*) FROM $1.subjects
               UNION ALL SELECT 'subject_scores', COUNT(*) FROM $1.subject_scores;"
}

mysql -e "DROP DATABASE IF EXISTS ${DRILL_DB}; CREATE DATABASE ${DRILL_DB} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
gunzip -c "$LATEST" | mysql "${DRILL_DB}"

echo "--- 恢复后各表行数（演练库） ---"
counts "${DRILL_DB}"

echo "--- 线上库各表行数（对照） ---"
counts shengdonglingkang

mysql -e "DROP DATABASE ${DRILL_DB};"
echo "[$(date -Is)] restore drill OK, 演练库已清理"
