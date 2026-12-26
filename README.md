# 声动聆康 · 基于语音大模型的帕金森病早筛系统

> 计算机网络综合实践项目 · B/S 架构 · 阿里云 ECS 部署

声动聆康是一个面向帕金森病早期言语改变的辅助筛查系统：用户在浏览器中完成 4 段约 21 秒的发声与朗读任务，
前端在本地用 WavLM-base-plus 量化 ONNX 模型完成推理，给出风险概率、分级和可解释的声学特征报告；
录音不上传服务器，仅将结构化的筛查结果（不含音频）保存到个人档案。

## 线上环境

- 访问地址：<https://parkinson-voicescreen.icu>（`www.parkinson-voicescreen.icu` 同站，HTTP 自动 301 到 HTTPS）
- 基础设施：阿里云中国香港 ECS（2 vCPU / 2 GiB，Ubuntu 22.04）+ 弹性公网 IP（EIP，按流量计费）
- 入口：Nginx 1.18（TLS 1.2/1.3，Let's Encrypt 证书，certbot 自动续期）→ 静态文件 `/var/www/shengdonglingkang`，`/api/` 反向代理到 `127.0.0.1:3000`
- 服务：`shengdonglingkang-api`（systemd 托管，以 `pdapi` 系统用户运行）＋ MySQL 8（本机 3307 端口）
- 详细部署记录、安全与备份证据见 [docs/deployment-record.md](docs/deployment-record.md)

## 目录结构

```
shengdonglingkang/
├── frontend/                 # 前端：React 19 + Vite 8 + TypeScript + Tailwind CSS 4
│   ├── src/                  # 页面（首页 / 筛查 / 结果 / 方法说明 / 登录 / 档案 / 管理统计）
│   ├── lib/                  # 端侧推理、声学特征分析、API 封装、本地历史
│   ├── components/ui/        # shadcn 风格 UI 组件
│   └── public/               # 量化模型（约 57 MB）、ORT WASM、示例录音
├── server/                   # 后端：Node.js + Express + MySQL
│   ├── src/                  # 路由、鉴权、操作日志、限流
│   ├── sql/schema.sql        # 数据库结构
│   └── scripts/              # 管理员账号初始化
├── deploy/                   # 部署与运维配置
│   ├── nginx/                # 站点配置（HTTP→HTTPS、反向代理、安全响应头）
│   ├── systemd/              # 后端服务单元
│   ├── logrotate/            # 日志轮转
│   └── scripts/              # 数据库每日备份、恢复演练、部署脚本
└── docs/                     # 项目报告与证据材料
```

## 功能

| 模块 | 说明 |
| --- | --- |
| 语音筛查 | 4 段任务：持续元音、词表朗读、短句朗读、音节重复（pa-ta-ka），约 21 秒 |
| 示例体验 | 内置健康对照 / 患者两套完整示例录音，无麦克风也可体验 |
| 端侧推理 | WavLM-base-plus 微调后混合量化（4-bit / 8-bit）为两段串联 ONNX，ONNX Runtime Web（WASM SIMD）在浏览器本地推理 |
| 风险分级 | Platt 校准概率，阈值 26.0% 划分「较高风险 / 较低风险」 |
| 各环节得分 | 词表、短句、音节重复分别给出模型得分 |
| 可解释特征 | 音高稳定性、jitter、shimmer、谐噪比、语速与停顿等，附参考范围 |
| 报告导出 | 打印 / 另存 PDF |
| 注册登录 | 用户名 + 密码，bcrypt 加盐哈希存储，JWT（HttpOnly Cookie）会话 |
| 筛查档案 | 登录后自动保存筛查结果（不含音频），档案列表、详情查看、删除、概率趋势图 |
| 管理统计 | 管理员查看用户数、筛查量、风险分布、近 14 天趋势、用户启停与操作日志 |
| 方法说明 | 模型、数据、指标、局限与免责声明 |

## 技术栈

- **前端**：React 19、Vite 8、TypeScript 5.9、Tailwind CSS 4、recharts、onnxruntime-web
- **语音大模型**：WavLM-base-plus（微软自监督语音模型，12 层 Transformer，768 维，约 94.7M 参数），
  在 PC-GITA 帕金森语音语料上微调
- **模型指标**：5 折交叉验证 AUC 0.976±0.026；留出测试 AUC 0.984，灵敏度 87.5%，特异度 100%
- **后端**：Node.js、Express、mysql2（参数化查询）、bcryptjs、jsonwebtoken、morgan
- **数据库**：MySQL 8（改端口、仅本机监听、强口令、最小权限账号）
- **部署**：阿里云 ECS（香港，VPC / 安全组 / 公网 IP）、nginx、Let's Encrypt 免费证书、systemd、logrotate

## 本地开发

```bash
# 前端
cd frontend
npm ci
npm run dev            # http://127.0.0.1:5173 ，/api 代理到 127.0.0.1:3000

# 后端
cd server
npm ci
cp .env.example .env   # 填写数据库口令、JWT_SECRET 等
npm run create-admin -- admin <强密码>
npm start              # http://127.0.0.1:3000
```

## 数据库初始化

```bash
mysql -u root -p < server/sql/schema.sql
```

## 上线部署（阿里云 ECS · Ubuntu 22.04）

1. 服务器：香港地域 ECS（2 vCPU / 2 GiB）+ 弹性公网 IP（EIP），安全组入方向仅放行 22 / 80 / 443；SSH 使用密钥登录并禁用密码登录
2. 代码：`git clone https://github.com/GlauKroos/shengdonglingkang.git /opt/shengdonglingkang`
3. 构建前端（本地）：`cd frontend && npm ci && npm run build`，把 `frontend/dist/` 上传到服务器 `/opt/shengdonglingkang/frontend/dist`
4. 首次部署（root 执行）：
   ```bash
   cd /opt/shengdonglingkang && DOMAIN=<域名> ADMIN_PASSWORD='强密码' bash deploy/scripts/provision.sh
   ```
   - 安装 nginx / MySQL 8 / Node.js 20；MySQL 改端口 3307、仅监听 127.0.0.1、禁用 mysqlx
   - 初始化表结构，创建最小权限账号 `pd_app`（仅本库 SELECT / INSERT / UPDATE / DELETE）
   - 生成 `server/.env`（随机数据库口令、JWT 密钥），管理员账号写入 `/root/shengdonglingkang-admin.txt`
   - 安装 systemd 服务、logrotate 日志轮转、每日备份与每月恢复演练 cron
   - 证书尚不存在时先使用仅 HTTP 的过渡配置（已内置 ACME 验证目录）
5. 域名与 HTTPS：域名 A 记录（`@`、`www`）指向 EIP → `certbot certonly --webroot -w /var/www/certbot -d <域名> -d www.<域名> --deploy-hook "systemctl reload nginx"` →
   用 HTTPS 模板 `deploy/nginx/shengdonglingkang.conf`（替换 `__DOMAIN__`）→ `.env` 中 `COOKIE_SECURE=true` → 重启 API、重载 nginx
6. 后续更新：本地重新构建 dist 并上传 → 服务器执行 `bash deploy/scripts/deploy.sh`

## 安全说明

- 管理口 22 / 80 / 443：安全组仅放行 22、80、443；SSH 采用密钥登录并禁用密码登录
- 数据库：修改默认端口、仅监听 127.0.0.1、应用账号仅授予本库增删改查权限
- 口令：bcrypt（cost 10）加盐哈希，数据库不存明文
- 查询：全部使用参数化占位符，杜绝 SQL 注入
- 日志：nginx 访问 / 错误日志、后端访问 / 错误日志与操作日志，logrotate 每日轮转
- 备份：每日 mysqldump 压缩备份，定期做恢复演练

## 声明

本工具仅用于帕金森病言语改变的辅助筛查研究，不构成医疗诊断或治疗建议。
模型基于 PC-GITA 西班牙语语音语料训练与验证，未见真实患者数据进入本仓库。
