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

-- 公开语音语料数据集（带诊断标签的受试者来源）
CREATE TABLE IF NOT EXISTS datasets (
  id          SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code        VARCHAR(32)       NOT NULL COMMENT '数据集代号，如 neurovoz / pcgita / ipvs / kcl',
  name        VARCHAR(64)       NOT NULL,
  language    VARCHAR(32)       NOT NULL,
  description VARCHAR(255)      NULL,
  created_at  DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_datasets_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 数据集受试者：每人一条记录（诊断标签、所属划分、2 秒切片数、任务列表）
CREATE TABLE IF NOT EXISTS subjects (
  id           INT UNSIGNED      NOT NULL AUTO_INCREMENT,
  dataset_id   SMALLINT UNSIGNED NOT NULL,
  subject_code VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL COMMENT '受试者编号（区分大小写：IPVS_VITOL 与 IPVS_VitoL 是不同受试者）',
  label        TINYINT(1)        NOT NULL COMMENT '1 帕金森病(PD) 0 健康对照(HC)',
  split        ENUM('train','val','test') NOT NULL COMMENT '受试者级数据划分',
  n_slices     SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '2 秒语音切片数',
  tasks        VARCHAR(255)      NULL COMMENT '该受试者包含的任务代号',
  created_at   DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_subjects_dataset_code (dataset_id, subject_code),
  KEY idx_subjects_split (split),
  KEY idx_subjects_label (label),
  CONSTRAINT fk_subjects_dataset FOREIGN KEY (dataset_id) REFERENCES datasets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 已建库升级：旧表 subject_code 为 utf8mb4_unicode_ci（不区分大小写），会导致仅大小写不同的编号被唯一键合并
ALTER TABLE subjects MODIFY subject_code VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL COMMENT '受试者编号（区分大小写：IPVS_VITOL 与 IPVS_VitoL 是不同受试者）';

-- 受试者级模型评分：切片 logit 池化均值、校准概率与判定是否与标签一致
CREATE TABLE IF NOT EXISTS subject_scores (
  subject_id INT UNSIGNED NOT NULL,
  model_tag  VARCHAR(64)  NOT NULL COMMENT '模型版本标识',
  z_mean     DECIMAL(8,4) NOT NULL COMMENT '受试者切片 logit 均值',
  percent    DECIMAL(5,1) NOT NULL COMMENT '校准后风险概率 0-100',
  predicted  TINYINT(1)   NOT NULL COMMENT '1 较高风险 0 较低风险',
  correct    TINYINT(1)   NOT NULL COMMENT '判定是否与诊断标签一致',
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (subject_id, model_tag),
  CONSTRAINT fk_subject_scores_subject FOREIGN KEY (subject_id) REFERENCES subjects (id) ON DELETE CASCADE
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
