# 账无忧云端报表与结转参数（抓取快照）

来源：账簿 ip6.kdzwy.com:34（dbid=9400001143556），经浏览器会话内 fetch 取得。

## 文件说明

- 60-balance-YYYYMM.json：资产负债表取数结果（/report/report?m=getReportValue&reporttype=balance）
- 60-profit-YYYYMM.json：利润表取数结果（m=getProfiltValue）
- 60-cash-202611.json：现金流量表取数结果（m=getCashReportValue）
- 70-acctByJz.json：结转销售成本的科目映射（1405/5001/5401）
- 70-acctBySc.json：生产领料科目映射
- 70-acctByZzsjm.json：增值税减免科目与金额（saleAmount 85,099.07 / VAT 850.93）
- 70-smallTax.json：小规模纳税人附加税税率（城建税 7%、减半征收）
- 70-accrueVch.json：计提所得税参数（应交所得税 2221006 / 所得税费用 5801 / 利润总额 3,778.28）
- 70-sccbParam.json：结转生产成本比例（pro=80）
- cloud-reports.json：整理后的 12 个月关键指标（货币资金/资产总计/负债合计/营业收入）

## 重要发现

账无忧自身的资产负债表在 2026-11 **不平衡**：

- 资产总计 10,050.83（其「流动资产合计」漏加了货币资金 19,771.91）
- 负债和所有者权益总计 50,550.83

云端报表页也会弹出「资产负债表不平，请检查报表项目公式设置！」。
因此**不要把云端资产负债表当作正确性基准**；应以凭证重算结果为准。

现金流量表期末现金 19,771.91 与云端一致，可用作现金口径校验。
