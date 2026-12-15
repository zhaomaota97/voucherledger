<p align="center">
  <img src="https://raw.githubusercontent.com/zhaomaota97/focus-infra/main/docs/assets/banner-voucherledger.png" alt="账账包" width="100%" />
</p>

# 账账包 · 代账工作台

<p align="center">
  <b>专于代账，准于毫厘 —— 只认分录，其余全部推导</b><br/>
  <sub>TypeScript · React 17 · Arco Design Pro · FastAPI · SQLAlchemy · Alembic · PostgreSQL</sub>
</p>

<p align="center">
  <a href="https://github.com/zhaomaota97/voucherledger/actions/workflows/deploy.yml"><img alt="ci" src="https://github.com/zhaomaota97/voucherledger/actions/workflows/deploy.yml/badge.svg?branch=main" /></a>
  <a href="https://github.com/zhaomaota97/voucherledger/commits/main"><img alt="last commit" src="https://img.shields.io/github/last-commit/zhaomaota97/voucherledger?color=3da639" /></a>
  <img alt="stack" src="https://img.shields.io/badge/stack-TypeScript-1f3a5f" />
  <img alt="license" src="https://img.shields.io/badge/license-MIT-3da639" />
  <img alt="deploy" src="https://img.shields.io/badge/deploy-ACR%20%2B%20Traefik-2496ed" />
  <a href="https://github.com/zhaomaota97/focus-infra/blob/main/docs/ECOSYSTEM.md"><img alt="ecosystem" src="https://img.shields.io/badge/eco-Focus%20Suite-6f42c1" /></a>
  <a href="https://github.com/zhaomaota97/voucherledger/stargazers"><img alt="stars" src="https://img.shields.io/github/stars/zhaomaota97/voucherledger?style=social" /></a>
</p>

> **本仓库是 [Focus 生态](https://github.com/zhaomaota97/focus-infra/blob/main/docs/ECOSYSTEM.md) 的一部分**：
> 统一账号（focus-auth）· 统一部署（focus-infra）· 统一分发（OSS + CDN）· 统一 AI 能力（focus-llm）。
>
> 📚 生态总览 → [ECOSYSTEM.md](https://github.com/zhaomaota97/focus-infra/blob/main/docs/ECOSYSTEM.md)

---

## 它解决什么问题

一个代账会计同时管几十家小微企业，每月重复同一套动作：**取票 → 做账 → 结转 → 出表 → 报税**。
真正需要人的只有判断，其余都是机械搬运。账账包把这条链路固化成可追溯的流水线：

```
税务局导出的发票 Excel ─┐
                        ├─→ 发票池 ─→ 模板引擎 ─→ 记账凭证 ─→ 期末结转 ─→ 账簿 / 报表
口头的无票业务 ─────────┘
```

三条硬约束（不是技巧，是模型的地基）：① **一张凭证只由一个模板生成**，除红利冲外没有手工拼分录；
② **一张发票只进一组凭证**，唯一键（数电 20 位号码 / 代码 + 号码）先查重再入账；
③ **凭证必带类型**（普通 / 结转 / 红字），利润表只汇总普通凭证的损益发生额，否则结转会把损益结平、报表全是 0。

规模参考：一家客户一个年度约 1000 张凭证、账套 JSON 约 0.7 MB；20 家 × 3 年约 46 MB ——
这也是后端最终从「整包 JSON」演进成关系表的原因。

---

## 特性

- **模板引擎**：18 类凭证模板 + 票据凭证模板（票据类型 × 结算方式 × 业务类型），模板「试算」可先预览生成的分录。
- **发票合并**：按号码合并同一张发票的多个明细行，避免拆成多张凭证。
- **五步期末结转**：转出未交增值税 → 计提附加税 → 结转损益 → 计提所得税 → 再结转损益；每步幂等，依赖顺序写死在引擎里。
- **六类账簿 + 六张报表**：总账、明细账、多栏账、科目余额表、凭证汇总表、数量金额式；资产负债表、利润表、现金流量表（简易 / 标准）、纳税一览表、勾稽自检。
- **凭证回收站**：软删除（`deleted_at`），可恢复也可彻底清除；**快照**恢复前自动留安全快照；登录/改密/凭证增删改/结账全部进 `audit_logs`。
- **多租户**：`users → enterprises → 业务数据`，授权表 `user_enterprises`（owner/editor/viewer），`admin` 可见全部账套；业务路由统一 `/api/enterprises/{eid}` 前缀，权限在依赖注入层校验。
- **前后端同一个镜像**：Vite 构建 `dist/`，FastAPI 直接托管（SPA 回退、gzip、30 天静态缓存），部署只有一个容器。
- **启动即迁移**：`alembic upgrade head && uvicorn …`，迁移与应用同镜像、同生命周期。
- **真正的登录**：bcrypt（72 字节截断）+ JWT（HS256，默认 7 天），未登录 401、越权 403。
- **纯逻辑测试**：`src/bookkeeping/**/*.ts` 编译到 Node 跑断言，不依赖浏览器、不碰真实数据。

---

## 🖼 界面预览

> 真实截图（从线上环境抓取，非示意稿）。

<p align="center">
  <img src="https://raw.githubusercontent.com/zhaomaota97/focus-infra/main/docs/assets/shots/shot-voucherledger-login.png" alt="登录页" width="100%" />
</p>
<p align="center"><sub>登录页</sub></p>

---

## 🧭 生态位

整套系统长这样（本仓库用 **粗体** 标出）：

```mermaid
flowchart LR
    C["浏览器<br/>React + Arco Pro"] --> T["Traefik<br/>focus-infra"]
    T --> S["<b>voucherledger</b><br/>FastAPI + dist"]
    T --> A["focus-auth<br/>统一账号"]
    T --> U["focus-updates<br/>OTA"]
    T --> L["focus-llm<br/>AI 网关"]
    S --> D["focus-db<br/>PostgreSQL"]
    S --> F["宿主机 /data/storage<br/>附件"]
```

| 仓库 | 职责 | 与本仓库的关系 |
|---|---|---|
| [focus-auth](https://github.com/zhaomaota97/focus-auth) | 统一账号（Logto + 短信桥） | 无代码耦合：目前用**自己的** `users` 表 + JWT（见「已知边界」） |
| [focus-db](https://github.com/zhaomaota97/focus-db) | 共享 PostgreSQL | **写入** `platform-postgres` 的 `voucherledger` 库（独立库、独立账号） |
| [focus-infra](https://github.com/zhaomaota97/focus-infra) | Traefik 边缘 + 可复用部署流水线 | **被部署**：`type: docker` + `ssh`，含卷挂载、gzip、健康检查回滚 |
| [focus-updates](https://github.com/zhaomaota97/focus-updates) | 自建 OTA 更新服务 | 无直接依赖（Web 应用，发布即刷新） |
| [focus-llm](https://github.com/zhaomaota97/focus-llm) | 统一 LLM 网关 + 积分计费 | 当前无直接调用（凭证生成靠规则模板，不靠模型） |
| [caixin-app](https://github.com/zhaomaota97/caixin-app) | 看财新 App 阅读器 | 无直接依赖 |
| [caixin-web](https://github.com/zhaomaota97/caixin-web) | 看财新 Web 阅读器 + API | 无直接依赖（同一套「前后端一体 + Traefik」部署范式） |
| [recall-api](https://github.com/zhaomaota97/recall-api) | Recall 后端 | 无直接依赖 |
| [recall-web](https://github.com/zhaomaota97/recall-web) | Recall 网页端 | 无直接依赖 |
| [recall-app](https://github.com/zhaomaota97/recall-app) | Recall App | 无直接依赖 |
| [voucherledger](https://github.com/zhaomaota97/voucherledger) | 账账包（代账工作台） | **本仓库** |
| [focus-website](https://github.com/zhaomaota97/focus-website) | 官网 / 导航 / 下载页 | 无直接依赖（官网可作为入口链到 `zzb.*`） |

> 完整架构图、四条主线（账号 / 部署 / 分发 / AI）见 [ECOSYSTEM.md](https://github.com/zhaomaota97/focus-infra/blob/main/docs/ECOSYSTEM.md)。

---

## 业务域

| 域 | 数据表 | 关键约束 |
|---|---|---|
| 账号 | `users`、`user_enterprises` | 账号唯一；`role ∈ {admin,user}`；`status ∈ {active,disabled}` |
| 账套 | `enterprises` | `eid` 唯一（前端沿用 `kd-…` 形式）；`owner_user_id` 可空 |
| 科目 / 期初 | `accounts`、`openings` | `(enterprise_id, code)` 唯一；期初 `(enterprise_id, period, account_code)` 唯一 |
| 凭证 | `vouchers`、`voucher_entries` | `(enterprise_id, number)` 唯一；分录按 `seq` 排序；软删除 |
| 发票 | `invoices` | 主键是字符串 `id`（数电 20 位号码）；`lines` 为 JSON 明细 |
| 附件 | `attachments` | 按 `sha256` 索引；可先上传后挂接（`voucher_id` 可空） |
| 模板 | `voucher_templates`、`ticket_types`、`ticket_voucher_templates` | 模板名 / 票据类型编码在账套内唯一 |
| 现金流 | `cashflow_items`、`cashflow_openings` | 科目 → 现金流项目映射，账套内科目唯一 |
| 账簿 / 报表 / 期间 | 不落表 | 由凭证 + 科目 + 期初请求时计算；结账状态存 `app_settings` |
| 审计 / 快照 / 设置 | `audit_logs`、快照、`app_settings` | 日志只追加，`user_id`/`enterprise_id` 均 `SET NULL` |

金额统一 `Numeric(18, 2)`、单位「元」；外部账套导出的是「分」，导入时除以 100；数量/单价/外币用 `(18, 4)` / `(18, 6)`。
主键：账号/账套/科目/模板类用 `Integer`，业务大表用 `BigInteger` 并对 SQLite 做 `with_variant(Integer)`；
时间戳由 `TimestampMixin` 统一；结构易变的规则与明细（模板 `entries`、发票 `lines`、现金流 `cashflow_json`）放 JSON。

---

## 架构

### 请求链路（前后端一体镜像）

```mermaid
sequenceDiagram
    participant B as 浏览器
    participant T as Traefik
    participant F as FastAPI
    participant P as PostgreSQL
    participant V as /data/storage

    B->>T: GET /（SPA）
    T->>F: 转发
    F-->>B: dist/index.html
    B->>T: GET /api/static/assets/*.js
    F-->>B: 静态文件（Cache-Control: 30 天）
    B->>T: POST /api/auth/login
    F->>P: 查 users + bcrypt 校验
    F-->>B: { token, user }
    B->>T: GET /api/enterprises/{eid}/book
    F->>F: 解码 JWT → current_user → resolve_enterprise
    F->>P: 查 vouchers + entries
    F-->>B: 分组后的账簿 JSON
    B->>T: POST /api/enterprises/{eid}/attachments/batch
    F->>V: 落盘 sha256[0:16].ext
    F->>P: INSERT attachments
```

容器内 uvicorn 听 `8080`，前端 `vite base = /api/static/`，静态资源地址就是 `/api/static/assets/xxx.js`，
由 Traefik 原样反代回同一容器 —— 这样静态资源也能吃到后端中间件的 gzip。
`main.py` 为此挂了三个前缀：`/assets`（直连调试）、`/app-assets`（旧路径备用）、`/api/static`（**生产使用**）。

### 数据模型

```mermaid
erDiagram
    USER ||--o{ USER_ENTERPRISE : "被授权"
    ENTERPRISE ||--o{ USER_ENTERPRISE : "授权"
    ENTERPRISE ||--o{ ACCOUNT : "科目表"
    ENTERPRISE ||--o{ OPENING : "期初"
    ENTERPRISE ||--o{ VOUCHER : "凭证"
    VOUCHER ||--o{ VOUCHER_ENTRY : "分录"
    VOUCHER ||--o{ ATTACHMENT : "附件"
    VOUCHER ||--o{ INVOICE : "来源"
    ENTERPRISE ||--o{ VOUCHER_TEMPLATE : "凭证模板"
    ENTERPRISE ||--o{ TICKET_VOUCHER_TEMPLATE : "票据模板"
    ENTERPRISE ||--o{ CASHFLOW_ITEM : "现金流映射"
    ENTERPRISE ||--o{ AUDIT_LOG : "操作日志"
```

`vouchers` 软删除（回收站可恢复）；`voucher_entries`、`user_enterprises` 随父级 `CASCADE`；
`attachments.voucher_id` 是 `SET NULL`（删凭证不删文件）；日志的 `user_id`/`enterprise_id` 也是 `SET NULL`。

---

## 技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 前端 | React 17 + Arco Design Pro | 企业后台版式，主题色可换 |
| 构建 | Vite 2 + TypeScript 4.5 | `base: '/api/static/'`，产物交给后端托管 |
| 后端 | FastAPI 0.115 + Python 3.12 | 11 个 router，全部同步端点（DB 阻塞操作） |
| ORM / 迁移 | SQLAlchemy 2.0 + Alembic 1.14 | 兼容 SQLite 与 PostgreSQL；`compare_type=True` |
| 认证 | python-jose（HS256）+ bcrypt | `HTTPBearer(auto_error=False)` 自行抛 401 |
| 数据库 | PostgreSQL 16（生产）/ SQLite（本地） | SQLite 时显式 `PRAGMA foreign_keys=ON` |
| 打包 | 多阶段 Docker | node:20 构建 → python:3.12-slim 运行 |

---

## 目录结构

```
voucherledger/
├── api/
│   ├── app/            main.py 入口；config.py 配置；db.py 会话；models.py 15 张表
│   │   ├── security.py bcrypt / JWT / 账套权限
│   │   └── routers/    auth admin enterprises templates book cashflow
│   │                   ledger recycle audit snapshots state
│   ├── migrations/     初始 / 分录扩展 / 凭证审核 / 头像（alembic）
│   ├── scripts/        bootstrap / seed / 附件导入 / 规则导入 / 冒烟测试
│   └── seed/           现金流项目、票据模板、60 报表基准
├── src/
│   ├── bookkeeping/    纯函数业务层：types / closing / statements / opening
│   │                   templateEngine / kingdeeImport / remote
│   ├── pages/          bookkeeping（凭证、账簿、报表、结账、设置）、admin、login
│   ├── branding.ts     产品名、标语、页脚（改名只改这里）
│   └── routes.ts utils/ 菜单路由、鉴权、API 客户端
├── server/             旧版本地服务（SQLite 单文档存档，见「已知边界」）
├── tests/              纯逻辑测试（tsc 编译后跑 Node）
├── Dockerfile          node 构建前端 → python 运行后端
├── .github/workflows/deploy.yml
└── start.bat           Windows 一键本地运行
```

---

## 快速开始

```bash
npm install --legacy-peer-deps                  # Arco Pro 模板依赖较老，需要 legacy

python -m venv .venv && .venv\Scripts\activate  # macOS/Linux: source .venv/bin/activate
pip install -r api/requirements.txt

set DATABASE_URL=sqlite:///./api/dev.db         # bash: export DATABASE_URL=...
set JWT_SECRET=<本机随机串>
cd api && alembic upgrade head && cd ..

cd api && uvicorn app.main:app --reload --port 8789
npm run dev                                     # 另开终端 → http://localhost:3000
```

前端 `vite.config.ts` 把 `/api` 代理到 `http://127.0.0.1:8789`，本地开发不需要配 CORS。
首次需要建库、建账号并导入历史账套（种子在 `api/seed/`）：

```bash
python api/scripts/bootstrap.py        # 建表 + 管理员/预置账号 + 导入账套，结束打印初始口令
python api/scripts/seed_templates.py   # 单独灌模板类种子（现金流项目、票据模板）
```

管理员初始口令仅用于首登，**任何非本机环境都应在首次登录后立刻改密**。

---

## 环境变量

全部通过 `pydantic-settings` 从环境变量 / `.env` 读取，代码里没有硬编码凭据。

| 名称 | 必填 | 说明 | 默认值 |
|---|---|---|---|
| `DATABASE_URL` | **是**（生产） | SQLAlchemy URL；PG 用 `postgresql+psycopg://…`，本地可 `sqlite:///./api/dev.db` | 本地 PG 占位串 |
| `JWT_SECRET` | **是**（生产） | JWT 签名密钥，必须覆盖；轮换会让所有 token 立即失效 | `change-me-in-production` |
| `JWT_ALGORITHM` / `JWT_EXPIRE_MINUTES` | 否 | 签名算法 / 有效期 | `HS256` / `10080`（7 天） |
| `CORS_ORIGINS` | 否 | 允许的前端源，逗号分隔；同源部署可留空 | 本地开发两条 + `127.0.0.1:3000` |
| `STORAGE_DIR` | 否 | 附件根目录 | `./storage`（容器内 `/data/storage`） |
| `APP_ENV` / `APP_NAME` | 否 | 仅用于 `/api/health` 展示 | `dev` / `voucherledger-api` |

真实值放 `/srv/stack/voucherledger/.env`（600）。`JWT_SECRET` 泄露等于所有账号失守。

---

## 接口一览

统一前缀 `/api`。除 `/api/health`、`/api/auth/register|login` 外都需要 `Authorization: Bearer <JWT>`；
业务接口都在 `/api/enterprises/{eid}` 下。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register`、`/api/auth/login` | → `{token, user}`；新账号不自动授予账套；禁用账号 403 |
| GET | `/api/auth/me` | 用户信息 + 已授权账套 id + 引导状态 |
| PUT / POST | `/api/auth/profile`、`/api/auth/change-password`、`/api/auth/logout` | 显示名与头像（只接受 `data:image/*`）/ 改密 / 无状态登出 |
| GET / PUT / POST | `/api/admin/users`、`/users/{user_id}`、`/stats`、`/audit`、`/settings`、`/settings/{key}`、`/backups` | 管理空间：用户、统计、日志、设置、备份 |
| GET | `/api/enterprises`、`/book?period=`、`/vouchers/next-number` | 账套列表（按授权过滤，admin 全量）/ 账簿 / 下一个凭证号 |
| POST | `/vouchers/{vid}/entries`、`/save-as-template`、`/soft-delete`；`/vouchers/{vid}/attachments` | 保存分录、存为模板、进回收站、挂附件 |
| CRUD | `/templates`、`/ticket-templates`、`/ticket-types` | 凭证模板与票据模板 |
| GET / PUT | `/cashflow/items`、`/cashflow/opening`；GET `/cashflow/item-names` | 现金流映射与期初 |
| GET | `/attachments`、`/attachments/{aid}/file` | 附件列表 / 下载 |
| POST / DELETE | `/attachments/batch`、`/attachments/{aid}`、`/attachments/{aid}/link` | 批量导入（按文件名匹配票号或凭证号）/ 删除 / 重新挂接 |
| GET | `/report/trial`、`/report/general`、`/report/detail`、`/report/multicolumn` | 试算、总账、明细、多栏 |
| GET / POST | `/periods`、`/periods/close`、`/periods/unclose` | 结账状态、结账、反结账 |
| GET / POST / DELETE | `/recycle`、`/recycle/{vid}/restore`、`/recycle/{vid}` | 回收站 |
| GET / POST | `/snapshots`、`/snapshots/{name}`、`/snapshots/{name}/restore` | 快照与恢复 |
| GET / PUT | `/voucher-words`、`/currencies`、`/print-templates`、`/settle-templates`、`/summaries`、`/settings/{key}`、`/audit?limit=` | 字典、配置与账套日志 |
| GET / PUT / POST | `/api/state`、`/state/reset-maker`、`/state/repair-entries` | 整包状态兼容层与数据修复工具 |

**错误码**：`400` 参数不合法 / 旧密码错误；`401` 未带 token / 过期 / 账号禁用；`403` 越权（非 admin 进管理接口、
访问未授权账套）；`404` 账套或凭证不存在；`409` 账号重复注册。健康检查 `GET /api/health` → `{ok, app, env}`。

---

## 数据库迁移

```
api/migrations/versions/
├── d0325e0923fa_initial_schema.py       # 初始表结构
├── c7d8e9f0a1b2_voucher_entry_extras.py # 分录行级扩展：数量/单价/外币/现金流项目
├── d8e9f0a1b2c3_voucher_review.py       # 凭证审核字段
└── b1f2c3d4e5f6_add_avatar.py           # 用户头像
```

`env.py` 直接读 `settings.database_url`（没走 `config.set_main_option`，因为 `configparser` 会把 URL 里的
`%` 当插值符 —— 密码带 `%` 会炸），并开启 `compare_type=True`。容器启动命令是：

```sh
alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8080 \
  --proxy-headers --forwarded-allow-ips '*'
```

即「迁移先行，失败就不起服务」—— 宁可 502 让流水线健康检查失败并回滚，也不要让新代码跑在旧表结构上写出脏数据。

```bash
cd api
alembic current                  # 当前版本
alembic upgrade head             # 升级
alembic downgrade -1             # 回退一步（仅在明确知道数据兼容时）
alembic revision --autogenerate -m "add xxx"
```

---

## 附件存储

```
STORAGE_DIR/invoice-images/<sha256 前 16 位>.<ext>
```

| 决策 | 原因 |
|---|---|
| 文件名用内容哈希 | 同一张发票重复上传天然去重 |
| 库内存相对路径 | 换挂载点 / 搬迁服务器不用改数据 |
| 扩展名白名单 | `jpg jpeg png webp gif pdf ofd xlsx xls doc docx csv txt zip`，其余拒收 |
| 先上传后挂接 | 批量导入时文件可能先到、凭证后建；`voucher_id` 允许为空，事后再 `link` |
| 生产 bind mount | `/opt/voucherledger-app/shared/storage:/data/storage:rw`，容器重建数据仍在 |

下载走 `GET /attachments/{aid}/file`，用 `FileResponse` 回原文件名（不是哈希名）。

---

## 部署与回滚

```yaml
# .github/workflows/deploy.yml
jobs:
  deploy:
    uses: zhaomaota97/focus-infra/.github/workflows/deploy-app.yml@v2
    with:
      app: voucherledger
      type: docker
      domain: zzb.focus.beer
      port: 8080
      health_path: /api/health
      memory_limit: 768m
      transport: ssh
      use_env_file: true
      data_network: true
      compress: true
      volumes: /opt/voucherledger-app/shared/storage:/data/storage:rw
    secrets: inherit
```

| 输入 | 为什么这么设 |
|---|---|
| `type: docker` | 自带多阶段 `Dockerfile`：node 构建前端 → python 跑 FastAPI |
| `health_path: /api/health` | 迁移失败或 DB 不通时健康检查失败，自动回滚 |
| `volumes` | 附件必须落宿主机，容器重建不丢 |

部署链路：`push main` → 构建镜像 → 推阿里云 ACR → 服务器从 ACR 内网拉取 →
容器启动执行 `alembic upgrade head` → 健康检查 `/api/health` 通过则 Traefik 路由 `zzb.*`，失败自动回滚上一镜像。

| 回滚场景 | 做法 | 注意事项 |
|---|---|---|
| 新镜像健康检查失败 | 流水线自动回滚到上一镜像 | 已在 ACR 里，无需重新构建 |
| 已上线但业务有问题 | 手动重部上一版镜像（ACR 保留最近两个） | 若含迁移，先确认旧代码能读新表结构 |
| 迁移本身有问题 | `alembic downgrade -1` | **先备份数据库**；加列可逆，数据重写类不可逆 |
| 附件损坏 / 误删 | 从宿主机 `shared/storage` 的备份恢复 | 库里存的是相对路径，文件回位即恢复 |

> 数据库与附件是两个独立持久化面：镜像可随时回滚，**数据回滚必须自己负责**；变更表结构前先 `pg_dump`。

---

## 排障 FAQ

<details>
<summary><b>登录后所有接口 401 / 看不到账套</b></summary>

前端把 token 存在 `localStorage.vl_token`，`apiClient.ts` / `remote.ts` 每次请求读取并加 `Authorization`。
若后端 `JWT_SECRET` 被轮换（或前后端读到不同 `.env`），旧 token 立即失效，重新登录即可。
「能登录但看不到账套」是权限问题：新注册账号**不自动授予任何账套**（零数据），需在管理空间授权或把
`owner_user_id` 指过去；`resolve_enterprise()` 同时校验存在与访问权 —— 不存在 404、无权 403。
</details>

<details>
<summary><b>Excel 导入后金额差 100 倍 / 结转后利润表全是 0</b></summary>

两个都是「语义丢在导入环节」的典型：**金额** —— 外部账套导出的是「分」，本系统统一「元」，
导入逻辑里有除以 100 的换算，自定义脚本容易漏；**凭证类型** —— 利润表只汇总「普通」凭证的损益发生额，
「结转」凭证用于把损益科目结平，导入时若丢了类型，结转凭证会被当成普通凭证，报表自然被结平。
分别检查 `kingdeeImport.ts` / `importInvoices.ts` 的金额处理、以及模板生成时的类型赋值。
</details>

<details>
<summary><b>容器起来就退出（迁移失败）/ 附件下载 404</b></summary>

前者：`CMD` 是 `alembic upgrade head && uvicorn …`，迁移失败直接非零退出。常见原因 `DATABASE_URL` 写成
`postgresql://` 而不是 `postgresql+psycopg://`（驱动不对）、数据库不可达、账号没有建表权限；进容器跑
`alembic current` 定位。后者：库里存相对 `STORAGE_DIR` 的路径，文件必须在同一挂载点 —— 检查 `volumes` 是否挂上、
`STORAGE_DIR` 是否与挂载路径一致（容器内 `/data/storage`）、是否换机器只迁了库没迁附件。
</details>

### 已知边界

- **账号体系尚未接入 focus-auth**：当前是自己的 `users` 表 + HS256 JWT，与生态里其他应用的「Logto 统一账号」不是同一套（生态位表里「无代码耦合」即指此）；
- **前端仍有账套 id 常量**：`utils/apiClient.ts` 里 `EID` 写死为一个账套，多账套切换在部分模块尚未打通，方向见 `MULTIUSER.md`；
- **旧服务保留**：`server/server.py`（SQLite 整包 JSON + HTTP Basic）是历史单机模式，仍可用（`start.bat`），不参与生产部署；`DEPLOY.md` 中 `VL_AUTH`/systemd 部分对应旧服务；
- **无并发冲突检测**：两人同时改同一张凭证以后保存者为准，强一致需在 `vouchers` 上加 `version` 列比对；
- **无自动化 UI 测试**：`tests/` 只覆盖纯逻辑，`scripts/` 下的浏览器脚本是人工排查用的；报表请求时计算，大账套首屏会慢。

---

## 许可与声明

- 代码以 MIT 许可发布，可自由参考与二次开发。
- 仓库内**不含**真实凭据：数据库口令、`JWT_SECRET`、服务器地址全部通过服务器 `.env`（600）或 GitHub Secrets 注入；`data/` 与真实账套数据在 `.gitignore` 中。
- 仓库里的示例账套、发票号、金额均为脱敏或合成的测试数据，与任何真实企业无关。
- 会计处理逻辑依据通用小企业会计准则实现，**不构成任何税务或审计意见**；实际报税前请自行核对。
- 本项目为个人自托管实践，非商业产品。

---

## 🔗 生态导航

<table>
  <tr>
    <td align="center" width="25%"><b>账号</b><br/><a href="https://github.com/zhaomaota97/focus-auth">focus-auth</a></td>
    <td align="center" width="25%"><b>数据</b><br/><a href="https://github.com/zhaomaota97/focus-db">focus-db</a></td>
    <td align="center" width="25%"><b>部署</b><br/><a href="https://github.com/zhaomaota97/focus-infra">focus-infra</a></td>
    <td align="center" width="25%"><b>OTA</b><br/><a href="https://github.com/zhaomaota97/focus-updates">focus-updates</a></td>
  </tr>
  <tr>
    <td align="center"><b>AI 网关</b><br/><a href="https://github.com/zhaomaota97/focus-llm">focus-llm</a></td>
    <td align="center"><b>阅读器 App</b><br/><a href="https://github.com/zhaomaota97/caixin-app">caixin-app</a></td>
    <td align="center"><b>阅读器 Web</b><br/><a href="https://github.com/zhaomaota97/caixin-web">caixin-web</a></td>
    <td align="center"><b>官网</b><br/><a href="https://github.com/zhaomaota97/focus-website">focus-website</a></td>
  </tr>
  <tr>
    <td align="center"><b>Recall API</b><br/><a href="https://github.com/zhaomaota97/recall-api">recall-api</a></td>
    <td align="center"><b>Recall Web</b><br/><a href="https://github.com/zhaomaota97/recall-web">recall-web</a></td>
    <td align="center"><b>Recall App</b><br/><a href="https://github.com/zhaomaota97/recall-app">recall-app</a></td>
    <td align="center"><b>账账包</b><br/><a href="https://github.com/zhaomaota97/voucherledger">voucherledger</a></td>
  </tr>
</table>

<p align="center"><sub>Focus Suite · 自托管 · 统一账号 · 统一部署</sub></p>
