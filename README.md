# 账板正 · 代账工作台

> **专于代账，准于毫厘** —— 为代账而生的新一代账务系统，不为多余功能买单

代账会计一个人要管几十家小企业，每个月重复做同样的事：取票 → 做账 → 结转 → 出表 → 报税。
这个项目把这条链路固化成一个模型：**只认记账凭证上的分录**，其余全部由它推导。

## 核心模型

```
税务局导出的发票 Excel ─┐
                        ├─→ 发票池 ─→ 模板引擎 ─→ 记账凭证 ─→ 期末结转 ─→ 账簿 / 报表
口头记账（无票业务） ────┘
```

三条硬约束：

1. **一张凭证只由一个模板生成** —— 除红冲外没有手工拼分录，每一笔账都能追溯到规则
2. **一张发票只进一组凭证** —— 唯一键（数电 20 位号码 / 代码 + 号码）先查重再入账
3. **凭证必带类型** —— 普通 / 结转 / 红字；利润表只汇总普通凭证的损益发生额，否则结转会把损益科目结平

期末结转按依赖顺序跑五步：转出未交增值税 → 计提附加税 → 结转损益 → 计提所得税 → 再结转损益。

## 页面

| 路由 | 页面 | 内容 |
| --- | --- | --- |
| `/bookkeeping/blueprint` | 业务全景 | 流程图、三条硬约束、结转五步 |
| `/bookkeeping/invoices` | 发票与归组 | 导入、去重、按票号合并多行、命中模板 |
| `/bookkeeping/ledger` | 财务台账 | 凭证 + 发票按组展示，展开看分录与原件 |
| `/bookkeeping/review` | 凭证审核 | 逐张审核，含入账前检查与借贷平衡 |
| `/bookkeeping/closing` | 结转结账 | 结转预检、结账前校验、执行结账 |
| `/bookkeeping/reports` | 账簿报表 | 资产负债表、利润表、现金流量表、科目余额表、总账、明细账 |
| `/bookkeeping/templates` | 凭证模板 | 模板规则、命中发票、合并策略、版本 |

## 技术栈

React 17 + Arco Design Pro + Vite 2 + TypeScript。

## 数据与存档

- **本地优先**：读写先走浏览器内存 + localStorage，界面即时响应、不卡顿
- **服务端镜像**：`npm run server` 启动后，整份状态会防抖写入 SQLite（`data/voucherledger.db`）
- 启动时先向服务端要一次存档：服务端更新则覆盖本地，避免新浏览器覆盖旧数据
- 服务没启动时自动降级为纯浏览器存储，不影响使用
- **备份**：数据管理页可导出/导入 JSON；或者直接复制 `data/voucherledger.db`

> `data/` 已加入 `.gitignore`，真实业务数据不会进代码仓库。

## 日常使用（无需命令行）

**双击项目根目录的 `start.bat`** 即可：

1. 首次运行会自动装依赖、构建前端
2. 启动本地服务并打开浏览器（http://127.0.0.1:8787）
3. 关闭窗口即停止服务

数据在 `data/voucherledger.db`，会自动备份到 `data/backups/`（最多保留 30 份）。

**换电脑**：把整个项目文件夹（含 `data/`）拷过去，或者用数据管理页的「导出备份 / 恢复备份」。

> 改了代码之后要先 `npm run build`（bat 只在 `dist/` 缺失时自动构建）。

## 本地运行（开发）

```bash
npm install --legacy-peer-deps

npm run server   # 本地存档服务：http://127.0.0.1:8787
npm run dev      # 开发模式：http://localhost:3000
```

生产部署：`npm run build` 之后只跑 `npm run server`，它会同时托管 `dist/` 静态站点（含 SPA 路由回退）。

## 测试

```bash
npm test
```

55 项纯逻辑断言，覆盖：期间切片与跨月、期初解析与结转、五步结转金额与幂等、期间锁定、六张表计算与勾稽、科目表推断与校验、发票脏数据解析、导入计划与提交、CSV 导出。

测试只编译 `src/bookkeeping/**/*.ts` 到 `tests/.build/` 在 Node 里跑，**不依赖浏览器、不依赖服务、不碰 `data/` 里的真实数据**。

测试账号 `admin` / `admin`。

## 目录

```
server/server.py       本地服务：SQLite 存档 + 静态托管（Python 标准库，零依赖）
src/
  bookkeeping/         数据层
    types.ts           Invoice / Voucher / Enterprise
    mockData.ts        样例账套与期初数据    importInvoices.ts  Excel/CSV 解析：列名别名、脏数据清洗、按票号合并
    utils.ts           凭证生成、口头记账模板、格式化
    closing.ts         五步结转引擎（幂等重算、负债计提）
    statements.ts      报表引擎：科目余额表 / 利润表 / 资产负债表（按科目类别驱动，兼容 5xxx/6xxx）
    opening.ts         期初余额、试算平衡
    storage.ts         localStorage 存档 + 导入导出
    remote.ts          SQLite 服务端同步
    export.ts          CSV 导出
    kingdeeImport.ts   外部账套导入：解析凭证/科目表/期初
    enterprise.tsx     账套上下文（切换客户、建账、期初）
  pages/
    bookkeeping/       代账业务页面（全部功能页）
    login/             登录页
  routes.ts            菜单与路由
```

> 系统只保留代账业务页面，Arco Design Pro 自带的演示页（仪表盘、列表页、表单页等）与样例数据已全部移除。

