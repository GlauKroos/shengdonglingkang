-- 声动聆康数据库结构（MySQL 8，utf8mb4）
-- 使用：mysql -u root -p < server/sql/schema.sql

CREATE DATABASE IF NOT EXISTS shengdonglingkang
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE shengdonglingkang;

-- 用户表：口令仅保存 bcrypt 加盐哈希
CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  username      VARCHAR(32)      NOT NULL,
  password_hash CHAR(60)         NOT NULL,
  role          ENUM('user','admin') NOT NULL DEFAULT 'user',
  status        TINYINT          NOT NULL DEFAULT 1 COMMENT '1 启用 0 停用',
  created_at    DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at DATETIME         NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 筛查档案：只保存结构化结果（风险概率、各环节得分、声学特征快照），不保存音频
CREATE TABLE IF NOT EXISTS records (
  id           BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  user_id      INT UNSIGNED     NOT NULL,
  percent      DECIMAL(5,1)     NOT NULL COMMENT '综合风险概率 0-100',
  level        VARCHAR(16)      NOT NULL COMMENT '较高风险 / 较低风险',
  positive     TINYINT(1)       NOT NULL DEFAULT 0,
  z_mean       DECIMAL(7,3)     NULL COMMENT '平均切片 logit',
  duration_sec DECIMAL(6,1)     NULL,
  tasks        JSON             NULL COMMENT '各环节得分快照',
  features     JSON             NULL COMMENT '声学特征快照',
  created_at   DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_records_user_time (user_id, created_at),
  KEY idx_records_time (created_at),
  CONSTRAINT fk_records_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 操作日志：注册、登录、保存/删除档案、管理操作等
CREATE TABLE IF NOT EXISTS op_logs (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED    NULL,
  username   VARCHAR(32)     NULL,
  action     VARCHAR(32)     NOT NULL,
  detail     VARCHAR(255)    NULL,
  ip         VARCHAR(45)     NULL,
  created_at DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_op_logs_time (created_at),
  KEY idx_op_logs_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
