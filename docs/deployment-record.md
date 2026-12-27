# 声动聆康 · 上线部署记录

- 部署日期：2026-12-26（初版上线）；2026-12-27（WavLM-Large 模型升级与受试者数据入库）
- 线上地址：<https://parkinson-voicescreen.icu>（`www.parkinson-voicescreen.icu` 同站）
- 代码仓库：<https://github.com/GlauKroos/shengdonglingkang>（`master` 为发布分支，`dev` 为开发分支）

## 1. 基础设施（阿里云 · 中国香港）

| 资源 | 标识 / 取值 | 说明 |
| --- | --- | --- |
| 地域 / 可用区 | `cn-hongkong` / `cn-hongkong-d` | 香港地域无需 ICP 备案 |
| 专有网络 VPC | `vpc-j6cqn3z3rv0o74nre8j1o` | 默认 VPC |
| 交换机 vSwitch | `vsw-j6cj94rf2289tcpv44jet` | 默认交换机 |
| ECS 实例 | `i-j6c1m0la4s62rtkk9jyn`（`launch-advisor-20261215`） | ecs.e-c1m1.large，2 vCPU / 2 GiB，Ubuntu 22.04.5 LTS，40 GiB 系统盘 |
| 弹性公网 IP（EIP） | `eip-j6cy37ql46bdjocn6gdjr` → `8.218.127.117` | 按使用流量计费，峰值带宽 5 Mbps |
| 安全组 | `sg-j6c1m0la4s62rtkmjrne` | 入方向：TCP 22 / 80 / 443（0.0.0.0/0）＋ 系统默认 ICMP |
| 域名 | `parkinson-voicescreen.icu` | 阿里云注册，云解析 DNS（dns7/dns8.hichina.com） |
| 域名解析 | `A @` → `8.218.127.117`；`A www` → `8.218.127.117` | TTL 600 秒（10 分钟） |
| 对象存储（异地备份） | 见第 5 节 | 每日备份上传 OSS（`mysql-backup/` 前缀） |

## 2. 部署步骤

1. **克隆代码**：`git clone -b master https://github.com/GlauKroos/shengdonglingkang.git /opt/shengdonglingkang`
2. **上传前端构建产物**：本地 `cd frontend && npm ci && npm run build`，打包 `dist/` 上传到服务器 `/root/dist.tar.gz`；清空 `/opt/shengdonglingkang/frontend/dist` 后解压到该目录。压缩包约 155 MB，含 4 个分段量化模型 `pdmodel_part_0.onnx`（44,633,991 B）/ `pdmodel_part_1.onnx`（44,610,260 B）/ `pdmodel_part_2.onnx`（43,477,675 B）/ `pdmodel_part_3.onnx`（46,558,694 B），合计约 179 MB
3. **首次初始化**（`deploy/scripts/provision.sh`，root）：
   - 安装 nginx 1.18、MySQL 8、Node.js 20.20.2、ufw
   - MySQL 写入 `/etc/mysql/mysql.conf.d/zz-shengdonglingkang.cnf`：`port=3307`、`bind-address=127.0.0.1`、`mysqlx=0`、`skip-name-resolve`、`local_infile=0`
   - 导入 `server/sql/schema.sql`（库 `shengdonglingkang`：`users` / `records` / `op_logs` / `datasets` / `subjects` / `subject_scores`；`CREATE TABLE IF NOT EXISTS`，升级时重复执行即可补建新表）
   - 生成 `server/.env`（随机 `DB_PASSWORD`、`JWT_SECRET`，权限 640 `root:pdapi`）；创建最小权限账号 `pd_app@127.0.0.1`，仅授予本库 `SELECT, INSERT, UPDATE, DELETE`
   - 创建管理员账号 `admin`，初始口令写入 `/root/shengdonglingkang-admin.txt`（600）
   - 创建系统用户 `pdapi`，安装并启用 `shengdonglingkang-api.service`（systemd）
   - 部署 nginx 站点（证书签发前为仅 HTTP 过渡配置，已内置 ACME 验证目录）
   - 安装 logrotate 配置 `/etc/logrotate.d/shengdonglingkang`；写入 `/etc/cron.d/shengdonglingkang-backup`
   - ufw 仅放行 22 / 80 / 443 并启用
4. **导入公开语料受试者**：`cd /opt/shengdonglingkang/server && npm run import-subjects`，把 `server/data/subjects.json`（`wavlm-large+exp4` 模型对 4 个公开语料的逐人评分）写入 `datasets` / `subjects` / `subject_scores`。输出：
   ```
   已导入：数据集 4 个 / 受试者 309 人（PD 153 / HC 156）/ 切片 27696 条 / 评分 309 条（模型 wavlm-large+exp4）
   ```
   语料与划分：NeuroVoz 108 人（train 76 / val 16 / test 16）、PC-GITA 117 人（train 94 / test 23）、IPVS 46 人（train 23 / test 23）、MDVR-KCL 38 人（train 19 / test 19），合计 train 212 / val 16 / test 81。脚本按数据集 `code` 与 `(dataset_id, subject_code)` 幂等 upsert，并清理种子之外的旧记录，可重复执行
5. **签发证书（Let's Encrypt）**：
   ```bash
   certbot certonly --webroot -w /var/www/certbot \
     -d parkinson-voicescreen.icu -d www.parkinson-voicescreen.icu \
     --deploy-hook "systemctl reload nginx"
   ```
   证书位于 `/etc/letsencrypt/live/parkinson-voicescreen.icu/`，有效期至 2027-03-26，`certbot.timer` 自动续期
6. **切换 HTTPS**：用 `deploy/nginx/shengdonglingkang.conf`（`__DOMAIN__` → 域名）覆盖站点配置，`nginx -t && systemctl reload nginx`；`.env` 置 `COOKIE_SECURE=true`，重启 `shengdonglingkang-api`
7. **SSH 加固**：写入部署用 ed25519 公钥到 `/root/.ssh/authorized_keys`；新增 `/etc/ssh/sshd_config.d/00-shengdonglingkang.conf`：`PermitRootLogin prohibit-password`、`PasswordAuthentication no`、`KbdInteractiveAuthentication no`、`PubkeyAuthentication yes`，`sshd -t` 通过后重载；验证密码登录被拒（`allowed types: ['publickey']`）、密钥登录正常

## 3. 安全措施对照

| 要求 | 实现 | 验证方式 |
| --- | --- | --- |
| 仅开放必要端口 | 安全组入方向 22/80/443；主机 ufw 默认拒绝、仅放行 22/80/443 | 安全组规则查询、`ufw status`、`ss -lntp` |
| SSH 密钥登录 | ed25519 公钥；禁用密码与键盘交互认证 | `sshd -T`、密码连接返回 `Bad authentication type; allowed types: ['publickey']` |
| 数据库加固 | 端口 3307、仅监听 127.0.0.1、禁用 mysqlx；应用账号仅本库 DML | `ss -lntp`、`SHOW GRANTS FOR 'pd_app'@'127.0.0.1'` |
| 口令安全 | bcrypt（cost 10）加盐哈希；注册/登录限流（15 分钟 20 次） | `mysql.user.password_hash` 为 `$2a$10$…`；routes/auth.js |
| 防 SQL 注入 | 全部参数化占位符（`pool.execute`） | 代码审查 + E2E 边界用例 |
| 会话安全 | JWT 7 天，Cookie `HttpOnly` + `Secure` + `SameSite=Lax` | 线上注册响应 `Set-Cookie` 校验 |
| 安全响应头 | HSTS（`max-age=31536000`）、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy` | curl 响应头检查 |
| 访问 / 错误 / 操作日志 | nginx 访问与错误日志、后端 `access.log` / `error.log`、MySQL `op_logs` 表（注册、登录、登录失败、保存/删除档案、用户启停） | 查看日志文件与 `op_logs` 记录 |
| 日志轮转 | logrotate 每日轮转、保留 14 天、gzip 压缩（nginx 轮转后 `kill -USR1`） | `logrotate -d /etc/logrotate.d/shengdonglingkang` |
| 每日备份 + 恢复演练 | `/etc/cron.d/shengdonglingkang-backup`：每日 03:30 `backup-mysql.sh`（mysqldump --single-transaction \| gzip，本地保留 14 天）；每月 1 日 04:00 `restore-drill.sh`（恢复到临时库比对 `users / records / op_logs / datasets / subjects / subject_scores` 六表行数后清理）；配置 `OSS_BUCKET` 后同步上传 OSS | 手工执行两脚本，演练库与线上库六表行数一致 |

## 4. 验收测试

### 4.1 接口端到端测试（线上 HTTPS）

脚本模拟真实客户端对 <https://parkinson-voicescreen.icu> 发起请求，**55 项全部通过**：

- 健康检查、首页 HTML、HSTS / nosniff / X-Frame-Options、缺失静态资源 404
- 模型文件 `HEAD /models/pdmodel_part_0.onnx`（44,633,991 B）、`pdmodel_part_1.onnx`（44,610,260 B）、`pdmodel_part_2.onnx`（43,477,675 B）、`pdmodel_part_3.onnx`（46,558,694 B）均 200
- 注册（非法输入 400、成功 201、重复 409）；Cookie 属性 `HttpOnly; Secure; SameSite=Lax`
- 未登录访问 `/api/records` → 401；非法载荷 → 400；保存两条记录（5.7% 较低风险 / 99.0% 较高风险）→ 列表降序
- 普通用户访问 `/api/admin/*` → 403；游客 → 401
- 管理员登录（错密码 401、成功 200）；概览统计；用户列表；不能停用自己（400）；停用普通用户 → 该用户登录 403；恢复启用 → 登录 200
- 操作日志包含 `register / login / login_failed / save_record / toggle_user`
- 受试者数据入库校验：`GET /api/admin/datasets` 返回 `modelTag = wavlm-large+exp4`、`totals`「4 个数据集 / 309 位受试者（PD 153、HC 156）/ 27,696 个切片 / 309 条评分」，4 个语料 train+val+test 与合计一致（test：NeuroVoz 16、PC-GITA 23、IPVS 23、MDVR-KCL 19）；`GET /api/admin/subjects` 返回 309 行（其中 test 81 行、PD 153 行，全部带模型评分 z / percent / predicted）
- 越权删除他人记录 → 404；删除自己的记录 → 200；退出登录清除 Cookie
- `http://` → `https://` 301 跳转

### 4.2 浏览器实测（headless Edge，线上域名）

用无头 Edge（159）打开 <https://parkinson-voicescreen.icu/#/check?demo=hc> 与 `?demo=pd`，走「示例体验」完整流程：经 HTTPS 从本机 nginx 加载 ORT WASM（gzip 后 4.5 MB）与四段量化 ONNX 模型（合计约 179 MB，首次下载后缓存在浏览器 Cache Storage，缓存名 `pd-model-v7`），由 Web Worker 内的 ONNX Runtime Web（WASM SIMD，单线程）在浏览器本地完成推理：

| 示例 | 综合风险概率 | 分级 | 参与判定切片 | 从点击到出结果 | 控制台错误 |
| --- | --- | --- | --- | --- | --- |
| 健康对照（hc） | 5.7% | 较低风险 | 46/46（有效语音 52.4 秒 / 4 段） | 768 秒（含 179 MB 模型首次下载） | 无 |
| 帕金森患者（pd） | 99.0% | 较高风险 | 54/54（有效语音 62.3 秒 / 4 段） | 123 秒（模型已缓存） | 无 |

结果页同时展示各环节得分、判定一致性与声学特征分析（音高、jitter、shimmer、谐噪比、语速、停顿时长等）。端侧量化模型的概率与未量化（fp32）版本一致：HC 5.7%（fp32 6.1%）、PD 99.0%（fp32 99.0%），分级结论相同。

### 4.3 备份与恢复演练

```
[2026-12-27T13:03:48+08:00] backup ok: /var/backups/shengdonglingkang/shengdonglingkang-20261227-130347.sql.gz (9887 bytes)
[2026-12-27T13:15:26+08:00] 使用备份: /var/backups/shengdonglingkang/shengdonglingkang-20261227-130347.sql.gz (9887 bytes)
--- 恢复后各表行数（演练库） ---
users	3
records	2
op_logs	20
datasets	4
subjects	309
subject_scores	309
--- 线上库各表行数（对照） ---
users	3
records	2
op_logs	20
datasets	4
subjects	309
subject_scores	309
[2026-12-27T13:15:26+08:00] restore drill OK, 演练库已清理
```

### 4.4 日志轮转

`logrotate -d /etc/logrotate.d/shengdonglingkang`：`/var/log/shengdonglingkang/*.log` 与 `/var/log/nginx/shengdonglingkang.*.log` 均识别，策略 daily / rotate 14 / compress，无错误。

### 4.5 证书自动续期演练

`certbot renew --dry-run`（Let's Encrypt 测试环境）输出 `Congratulations, all simulated renewals succeeded: /etc/letsencrypt/live/parkinson-voicescreen.icu/fullchain.pem (success)`；`certbot.timer` 已启用，续期成功触发 `deploy-hook` 自动重载 nginx。

## 5. 异地备份（OSS）

- 2026-12-26 账号主在控制台开通对象存储 OSS 后启用：
  - Bucket `shengdonglingkang-backup`（香港地域 `oss-cn-hongkong`，标准存储，读写权限私有，阻止公共访问开启，版本控制开启）
  - Bucket Policy 拒绝非 HTTPS 访问（`acs:SecureTransport=false` → Deny）；ECS 使用内网 endpoint `https://oss-cn-hongkong-internal.aliyuncs.com`，不占 EIP 流量
- ECS 安装 `ossutil` v1.7.18（`/usr/local/bin/ossutil`），`/root/.ossutilconfig`（600）配置 RAM 子账号 AccessKey；`server/.env` 设置 `OSS_BUCKET=shengdonglingkang-backup`
- 每日备份脚本 `backup-mysql.sh` 本地备份成功后自动上传（备份含全部六张表，其中 `datasets` 4 / `subjects` 309 / `subject_scores` 309），实测输出：
  ```
  [2026-12-27T13:03:48+08:00] oss upload ok: oss://shengdonglingkang-backup/mysql-backup/shengdonglingkang-20261227-130347.sql.gz
  Succeed: Total num: 1, size: 9,887. OK num: 1(upload 1 files)
  ```
- 回下载校验：从 OSS 取回该对象，sha256 与本地备份一致（`1af0b7069c746661544536d92c01f7f770a84c7b606bfc7717a5e0fbb7da0aca`）、`gzip -t` 通过、包含建表语句
- 权限说明：当前 ossutil 使用既有 RAM 子账号 `pd-ops`（无 RAM 管理权限，无法代建专用子账号）；建议后续在 RAM 控制台新建仅限 `mysql-backup/*` 前缀 `PutObject/GetObject` 与 bucket `ListObjects/GetBucketInfo` 的专用子账号替换 `/root/.ossutilconfig` 中的 AccessKey

## 6. 部署中遇到的问题与处理

| 问题 | 原因 | 处理 |
| --- | --- | --- |
| 新购域名无法解析（NXDOMAIN，RDAP 状态 `client hold`） | 新注册 `.icu` 域名未完成实名认证前注册局暂停解析 | 完成实名认证后解除；随后通过云解析 API 添加 `@` / `www` 两条 A 记录指向 EIP |
| 实例停机后公网 IP 变化（8.217.161.12 → 8.218.127.117） | 实例为节省停机模式，停机释放了随实例分配的公网 IP | 启动后调用 `ConvertNatPublicIpToEip` 将公网 IP 转为 EIP 固定下来，并同步更新两条 DNS 记录 |
| 首次初始化在创建管理员步骤失败：`PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED` | MySQL 8 默认 `caching_sha2_password`，mysql2 在非 TLS 连接下不自动取回服务端 RSA 公钥 | 在 `server/src/config.js` 连接池配置增加 `allowPublicKeyRetrieval: true`（数据库仅监听本机回环） |
| Let's Encrypt HTTP-01 无法通过 | 仅 HTTP 过渡配置没有 ACME 验证目录，`try_files` 把 `/.well-known/acme-challenge/*` 回退到 `index.html` | 过渡配置补充 `location ^~ /.well-known/acme-challenge/ { root /var/www/certbot; }` |
| `www` 子域无法访问 HTTPS | nginx 模板 `server_name` 只写了主域 | 模板改为 `server_name __DOMAIN__ www.__DOMAIN__;`，证书同时签发 `-d www.<域名>` |
| 首次 SFTP 上传报 `No such file` | Git Bash（MSYS）把参数 `/root/dist.tar.gz` 自动转换为 Windows 路径 | 上传命令加 `MSYS_NO_PATHCONV=1` |
| 线上浏览器推理报 `no available backend found … Failed to fetch dynamically imported module: /ort/ort-wasm-simd-threaded.mjs` | 系统 `/etc/nginx/mime.types` 无 `mjs` 映射，`.mjs` 被当作 `application/octet-stream` 返回，ES Module 严格 MIME 检查拒绝加载；且 304 重验证响应不含 `Content-Type`，已缓存旧响应头的浏览器会继续失败 | nginx 增加 `location ~* \.(?:mjs\|wasm)$`，用 `types` 显式指定 `application/javascript mjs`、`application/wasm wasm`（提交 `a7489c4`）；`nginx -t && systemctl reload nginx` 后用全新缓存实测通过 |
| 2026-12-27 上午网站不可达（HTTPS 超时、SSH 握手超时） | 账号可用额度 −0.04 元（此前已删除的按流量计费 EIP 次日出账的空置保有费），当前 EIP 因欠费被锁定 | 充值使可用额度 ≥ 0 后 EIP 自动解锁，访问恢复；后续保持余额为正，并避免创建空置 EIP |
| 受试者导入只有 308 人（`IPVS_VITOL` 与 `IPVS_VitoL` 被合并成一条） | `subjects.subject_code` 为 `utf8mb4_unicode_ci`（不区分大小写），唯一键 `(dataset_id, subject_code)` 把仅大小写不同的编号判为重复 | 列改为 `utf8mb4_bin`（`server/sql/schema.sql` 内联幂等 `ALTER`），重新导入后 309 人；接口核对 `IPVS_VITOL`（HC）与 `IPVS_VitoL`（PD）两条并存 |
| `deploy.sh` 健康检查打印出 301 跳转 HTML 而非健康 JSON | 回环请求 `http://127.0.0.1/api/health` 命中 80 端口的 HTTP→HTTPS 跳转，`curl -f` 不把 3xx 视为失败 | 健康检查改为 `curl -fsSk https://127.0.0.1/api/health`，10 次重试仍失败则以非零退出 |

## 7. 日常运维

```bash
systemctl status shengdonglingkang-api nginx mysql      # 服务状态
systemctl restart shengdonglingkang-api                 # 重启后端
tail -f /var/log/shengdonglingkang/access.log           # 后端访问日志
tail -f /var/log/nginx/shengdonglingkang.error.log      # nginx 错误日志
bash /opt/shengdonglingkang/deploy/scripts/deploy.sh    # 拉取更新并重新部署（npm ci + 重启 + 健康检查）
cd /opt/shengdonglingkang/server && npm run import-subjects   # 重新导入公开语料受试者与评分（幂等）
certbot renew --dry-run                                 # 验证证书自动续期
bash /opt/shengdonglingkang/deploy/scripts/backup-mysql.sh   # 手工备份
bash /opt/shengdonglingkang/deploy/scripts/restore-drill.sh  # 手工恢复演练
```

- 管理员初始口令保存在服务器 `/root/shengdonglingkang-admin.txt`（仅 root 可读）
- 部署密钥：ed25519 私钥保存在部署端，服务器只存公钥
