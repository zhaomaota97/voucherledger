# 账页 · 代账工作台

> Voucher Ledger — 面向代账会计的记账系统（前端原型）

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

**当前是前端原型，没有后端**：账套、发票、凭证都由 `src/bookkeeping/mockData.ts` 生成，状态存在内存里，刷新即还原。

## 本地运行

```bash
npm install --legacy-peer-deps
npm run dev
```

默认地址 `http://127.0.0.1:5174`，测试账号 `admin` / `admin`。

## 目录

```
src/
  bookkeeping/          数据层：类型、样例数据、发票解析、凭证生成
    types.ts            Invoice / Voucher / VoucherEntry
    mockData.ts         3 个账套的样例数据与报表数据
    importInvoices.ts   Excel/CSV 解析：列名别名、脏数据清洗、按票号合并
    utils.ts            凭证生成、口头记账模板、金额格式化
    enterprise.tsx      账套上下文（切换客户、读写数据）
  pages/bookkeeping/    七个业务页面
  routes.ts             菜单与路由（只保留代账相关）
```
