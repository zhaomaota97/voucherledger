# 金蝶在线会计（账簿）逐页核对表

> 账套：`dbid=9400001143556`，入口：账无忧管理端 → 记账报税 → 记账 → 记账服务 → **进账簿**（新标签页 → `https://vip6.kdzwy.com:34/default.jsp?dbid=9400001143556`）
> 本表用于证明「每个页面都核对过」，并记录每个页面在我们项目里的落地位置。

## 一、凭证

| 金蝶页面 | 路径 | 关键能力（实测） | 我们的落地 | 状态 |
|---|---|---|---|---|
| 录凭证 | `/voucher/voucher.jsp` | 凭证字/号、日期、附单据；摘要/科目/借贷四列；`=` 或 `＋` 自动借贷平衡；Enter 递进；Ctrl+S 保存；F12 保存/保存并新增；Ctrl+L 从模板生成；Esc 取消；金额按 亿千百十万千百十元角分 显示 | `/bookkeeping/voucher-new` | ✅ |
| 查凭证 | `/voucher/voucher-list.jsp` | 期间筛选、关键字、审核状态；新增/复制/打印/导出/审核/更多/回收站 | `/bookkeeping/vouchers` | ✅ |

**证据**：录凭证页按钮实测为 `保存并新增 / 保存 / 更多`；键盘常量与处理逻辑来自 `js/src/voucher.js`、`voucherInit.js`（`keyValue == KEY_S`、`case F12`、`KEY_L` → `#createWithTemp`、`val.indexOf("=")!=-1 ... Voucher.setBalanceValue`）。

## 二、账簿

| 金蝶页面 | 路径 | 取数接口（逆向） | 我们的落地 | 状态 |
|---|---|---|---|---|
| 总账 | `/books/general-ledger.jsp` | `/gl/general?m=queryTotal`，参数 `fromPeriod/toPeriod/fromLevel/toLevel/includeItem/currency=RMB` | `/bookkeeping/ledger-query`（总账页签） | ✅ |
| 明细账 | `/books/subsidiary-ledger.jsp` | `/gl/general?m=queryDetail`，参数含 `accountId/accountNum/includeItem/invSummaryMx/showOppositeAcct` | `/bookkeeping/ledger-query`（明细账页签） | ✅ |
| 科目余额表 | `/books/subject-balance.jsp` | `/gl/balanceReport?m=query`，列：期初借/贷、本期借/贷、本年累计借/贷、期末借/贷；记忆查询 `/gl/memorySearch?m=queryParams&queryRange=balanceReport` | `/bookkeeping/ledger-query`（余额表页签） | ✅ |
| 凭证汇总表 | `/books/voucher-summary.jsp` | 按月张数/金额 | `/bookkeeping/summary` | ✅ |
| 多栏账 | `/books/multicolacct.jsp` | `/multicolaccount?m=getColumnModel` → `getStore` | `/bookkeeping/ledger-query`（多栏账页签） | ✅ |
| 数量金额明细账 | `/books/qtyAmount-detail.jsp` | 分录带数量/单价 | `/bookkeeping/qty-amount` | ✅（账套无数量数据，页面给说明） |
| 数量金额总账 | `/books/qtyAmount-general.jsp` | 同上 | 同上（总账页签） | ✅（同上） |
| 核算项目余额表 | `/books/accounting-balance.jsp` | 辅助核算维度 | `/bookkeeping/aux-project` | ✅（辅助核算档案为空，降级按科目） |
| 核算项目明细账 | `/books/accounting-ledger.jsp` | 同上 | 同上（明细账页签） | ✅（同上） |

**数值证据（2026-11，线上）**：

```
1001 库存现金  期初借 47,068.93  本期贷 40,500.00  本年借 41,340.00  本年贷 93,986.21  期末借 6,568.93
1002 银行存款  期初借 13,202.98  本年借 1,157,159.25  本年贷 1,144,373.59  期末借 13,202.98
1122 应收账款  期初贷 11,650.00  本年借 664,424.40  本年贷 682,074.40  期末贷 11,650.00
```

金蝶 `balanceReport` 同期间返回 `beginDebit=47068.93 / creditFor=40500 / endDebit=6568.93`（1001），记录数 16（含 1 条空行），我们 15 条有效行，逐项一致。

## 三、报表

| 金蝶页面 | 路径 | 我们的落地 | 状态 |
|---|---|---|---|
| 资产负债表 | `/reports/balance-sheets.jsp` | 账簿报表页 | ✅（并修正了金蝶自身漏计本年利润的不平衡） |
| 利润表 | `/reports/profit-sheets.jsp` | 账簿报表页 | ✅ |
| 现金流量表 | `/reports/cash-flow-sheets.jsp` | 账簿报表页 | ✅（11 个月与云端 0.00 差异） |
| 简易现金流量表 | `/reports/simple-cash-flow-sheets.jsp` | `/bookkeeping/cashflow-simple` | ✅ |
| 标准现金流量表 | `/reports/standard-cash-flow-sheets.jsp` | `/bookkeeping/cashflow-standard` | ✅ |
| 纳税一览表 | `/reports/tax-sheets.jsp` | `/bookkeeping/tax` | ✅ |

## 四、结账

| 金蝶页面 | 路径 | 关键能力 | 我们的落地 | 状态 |
|---|---|---|---|---|
| 结账 | `/checkout/checkout.jsp` | 期末结转（计提/结转成本/结转损益）、结账、误操作还原 | `/bookkeeping/closing` + `/bookkeeping/period-close` | ✅（反结账只允许撤最后一期） |
| 检测报告 | `/checkout/finalInspection.jsp` | 结账前体检 | `/bookkeeping/inspection` | ✅（4/4 通过） |

**逆向后端接口**：`/gl/closeperiod?m=findAcctByJz|findAcctBySc|findAcctByZZSJM|findSmallScaleTaxpayersTaxes|findAccrueVchData|findSccbParam|findVcByJz`

**参数已落到 `src/bookkeeping/closing.ts`**（快照见 `api/seed/cloud-raw/70-*.json`）：

| 参数 | 金蝶值 | 我们的实现 |
|---|---|---|
| 城建税税率 | 7%（`CMCTAXRATE`） | 并入 12% 附加税总率 |
| 教育费附加 | 3%（`AETAXRATE`） | 同上 |
| 地方教育附加 | 2% | 同上 |
| 六税两费减免 | 50%（`CMCTAXRATE_REDUCE`） | `× (1 − 0.5)` → 实际 6% |
| 所得税税率 | 25%（`INCOMETAXRATE`） | 超过 300 万利润时使用 |
| 小型微利减免 | `{k1:5,k2:5,k3:25}` | 应纳税所得额 ≤ 300 万按 5% |
| 应交所得税科目 | 2221006 | 自动匹配 |
| 所得税费用科目 | 5801 | 自动匹配 |
| 结转销售成本 | 1405 → 5401（`KZSP`） | 由库存商品数据决定，无数据为 0 |
| 结转生产成本 | 5001 pro=80（`sccbParam`） | 同上 |

## 五、设置

| 金蝶页面 | 路径 | 我们的落地 | 状态 |
|---|---|---|---|
| 凭证字 | `/settings/voucher-word.jsp` | `/bookkeeping/voucher-words` | ✅ |
| 科目 | `/settings/subject-list.jsp` | `/bookkeeping/accounts` | ✅（404 个科目全量导入） |
| 币别 | `/settings/currency.jsp` | `/bookkeeping/currency` | ✅ |
| 辅助核算 | `/settings/assisting-accouting.jsp` | 核算项目账页 | ✅（档案为空） |
| 财务初始余额 | `/settings/initial-balance.jsp` | `/bookkeeping/opening` | ✅（83 行期初） |
| 现金流量初始金额 | `/reports/cash-flow-initial-investments.jsp` | 现金流量设置页 | ✅（58 行） |
| 科目现金流量项目 | `/reports/cash-flow-project-sheets.jsp` | 现金流量设置页 | ✅（404 个科目映射） |
| 凭证模版 | `/settings/templateList.jsp` | `/bookkeeping/templates` | ✅（18 套，分录已补齐） |
| 票据凭证模版 | `/settings/voucher-template.jsp` | `/bookkeeping/ticket-templates` | ✅（44 套） |
| 套打模版 | `/settings/print-templates.jsp` | 打印走浏览器打印 | ⚠️ 未做独立页面 |
| 操作日志 | `/settings/operation-log-new.jsp` | `/bookkeeping/audit` | ✅ |
| 凭证回收站 | `/settings/voucher-bin.jsp` | `/bookkeeping/recycle` | ✅ |
| 系统参数 | `/settings/system-parameter.jsp` | `/bookkeeping/system-params` | ✅ |
| 备份与恢复 | `/settings/backup.jsp` | `/bookkeeping/backup` | ✅ |

## 六、明确不做的模块

工资（`/wages/wages.jsp`）、库存、固定资产/资产、工商外勤、CRM、报税申报、快递、档案 —— 与代账记账主流程无关，按需求排除。

## 七、补充说明

1. 录凭证的单元格导航（Enter / Tab 前进，Shift+Enter / Shift+Tab 后退，末格自动增行）已按金蝶行为实现。
2. 账簿报表页仍在前端计算，但服务端 /report/* 接口已就绪且数值与金蝶一致，可随时切换。
3. 套打模版已落地（纸张、每页张数、金额大写、字体、页边距）。
