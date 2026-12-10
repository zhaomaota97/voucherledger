import React, { useMemo } from 'react';
import { Spin, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';
import {
  aggregateTrialByLevel,
  computeBalanceSheetByAccounts,
  computeIncomeByAccounts,
  computeTrialBalance,
} from '@/bookkeeping/statements';
import { formatMoney } from '@/bookkeeping/utils';
import { parsePeriod, slicePeriod } from '@/bookkeeping/period';
import { describeExpiry, isShareLinkValid, readPortalParams } from '@/bookkeeping/shareLink';
import { listPortalPeriods, periodLabelOf, resolvePortalPeriod } from '@/bookkeeping/portal';
import BRAND from '@/branding';

const { Title, Text } = Typography;

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * 客户看账（只读门户）。
 *
 * 用 /portal?e=<账套 id> 打开，不显示菜单、不能编辑，
 * 只呈现客户关心的几件事：本期收入利润、资产负债概况、应收应付、最近凭证摘要。
 */
export default function PortalPage() {
  const { enterpriseId, token } = readPortalParams(window.location.search);
  const { enterprises, allData, accounts, enterprise } = useEnterprise();

  const target = enterprises.find((item) => item.id === enterpriseId) || enterprise;
  const raw = allData[target.id];
  const currentKey = parsePeriod(target.period).key;
  const availablePeriods = listPortalPeriods(target, raw);
  const requestedPeriod = new URLSearchParams(window.location.search).get('p') || '';
  const { periodKey, fallback } = resolvePortalPeriod(availablePeriods, currentKey, requestedPeriod);
  const shareValid = isShareLinkValid(raw?.share);
  const tokenValid = shareValid && raw?.share?.token === token;
  // 只呈现选中期间的数据，跨期混算会失真
  const data = raw ? slicePeriod(raw, periodKey) : undefined;
  const opening = raw?.openings?.[periodKey] ?? [];
  const vouchers = data?.vouchers || [];

  const view = useMemo(() => {
    if (!data) return null;
    const year = periodKey.slice(0, 4);
    // 本年累计：同一年度、不晚于当前期间的凭证
    const ytdVouchers = (raw?.vouchers || []).filter((voucher) => {
      const key = voucher.date.slice(0, 7);
      return key.slice(0, 4) === year && key <= periodKey;
    });

    const sheet = computeBalanceSheetByAccounts(vouchers, opening, accounts);
    const income = computeIncomeByAccounts(vouchers, accounts);
    const incomeYtd = computeIncomeByAccounts(ytdVouchers, accounts);
    const trial = aggregateTrialByLevel(computeTrialBalance(vouchers, opening), 1);
    const pick = (prefix: string) =>
      round2(
        trial
          .filter((row) => row.code.startsWith(prefix))
          .reduce((sum, row) => sum + row.endingDebit - row.endingCredit, 0)
      );
    return {
      sheet,
      income,
      incomeYtd,
      cash: pick('1001') + pick('1002') + pick('1012'),
      receivable: pick('1122'),
      payable: pick('2202'),
      recent: [...vouchers]
        .sort((left, right) => right.date.localeCompare(left.date) || right.number.localeCompare(left.number))
        .slice(0, 8),
    };
  }, [data, raw, vouchers, opening, accounts, periodKey]);

  // 链接里没带账套、且本机有多个客户时，给一个简单选择
  if (!enterprises.length) {
    return (
      <div style={pageStyle}>
        <Spin />
      </div>
    );
  }

  if (!enterpriseId || !target) {
    return (
      <div style={pageStyle}>
        <div style={cardStyle}>
          <Title heading={5}>链接无效</Title>
          <Text type="secondary">请向您的会计索取正确的看账链接。</Text>
        </div>
      </div>
    );
  }

  if (!tokenValid) {
    const link = raw?.share;
    const expired = Boolean(link) && !shareValid;
    const missingToken = !token;
    return (
      <div style={pageStyle}>
        <div style={cardStyle}>
          <Title heading={5}>
            {expired ? '看账链接已失效' : missingToken ? '看账链接缺少访问令牌' : '看账链接不正确'}
          </Title>
          <Text type="secondary">
            {expired
              ? `有效期状态：${describeExpiry(link)}。请联系您的会计重新获取链接。`
              : missingToken
                ? '请使用会计发给您的完整链接打开（链接里带有访问令牌）。'
                : '这个链接的访问令牌与当前账套不匹配，可能会计重新生成过链接，请索取最新的。'}
          </Text>
        </div>
      </div>
    );
  }

  const money = (value: number) => (
    <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(value)}</span>
  );

  return (
    <div className="portal-page" style={pageStyle}>
      <style>{PRINT_CSS}</style>
      <div style={{ maxWidth: 960, width: '100%', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="portal-no-print" style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" style={printButtonStyle} onClick={() => window.print()}>
            打印 / 另存为 PDF
          </button>
        </div>
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
            <div>
              <div style={{ fontSize: 13, color: '#4e5969', letterSpacing: 2 }}>{BRAND.name} · 客户看账</div>
              <Title heading={4} style={{ margin: '6px 0 2px' }}>
                {target.name}
              </Title>
              <Text type="secondary">
                {periodLabelOf(periodKey)} · {target.standard} · 数据由您的会计维护，此页面只读
              </Text>
            </div>
            {view && (
              <div style={{ textAlign: 'right' }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  本期净利润
                </Text>
                <div
                  style={{
                    fontSize: 26,
                    fontWeight: 700,
                    color: view.income.netProfit >= 0 ? '#00b42a' : '#f53f3f',
                  }}
                >
                  {money(view.income.netProfit)}
                </div>
              </div>
            )}
          </div>
        </div>


        {availablePeriods.length > 1 && (
          <div style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <Text bold>查看其他月份</Text>
              <Text type="secondary" style={{ fontSize: 12 }}>
                共 {availablePeriods.length} 个月
              </Text>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {availablePeriods.map((key) => (
                <a
                  key={key}
                  href={buildPeriodHref(key)}
                  style={{
                    padding: '4px 12px',
                    borderRadius: 4,
                    border: '1px solid ' + (key === periodKey ? '#165dff' : '#e5e6eb'),
                    background: key === periodKey ? '#165dff' : '#fff',
                    color: key === periodKey ? '#fff' : '#4e5969',
                    fontSize: 13,
                    textDecoration: 'none',
                  }}
                >
                  {periodLabelOf(key)}
                </a>
              ))}
            </div>
            {fallback && (
              <Text type="secondary" style={{ fontSize: 12, marginTop: 8, display: 'block' }}>
                您要查看的月份暂不可用，已显示最近月份。
              </Text>
            )}
          </div>
        )}

        {!view ? (
          <div style={cardStyle}>
            <Text type="secondary">这个账套还没有数据。</Text>
          </div>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
              {[
                { label: '本期收入', value: view.income.revenue },
                { label: '本期费用', value: round2(view.income.admin + view.income.selling + view.income.finance + view.income.tax) },
                { label: '货币资金', value: view.cash },
                { label: '资产总计', value: view.sheet.assetTotal },
              ].map((item) => (
                <div key={item.label} style={cardStyle}>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {item.label}
                  </Text>
                  <div style={{ fontSize: 20, fontWeight: 600, marginTop: 6 }}>{money(item.value)}</div>
                </div>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div style={cardStyle}>
                <Title heading={6} style={{ marginTop: 0 }}>
                  资产与负债
                </Title>
                {[
                  { label: '资产总计', value: view.sheet.assetTotal },
                  { label: '负债合计', value: view.sheet.liabilityTotal },
                  { label: '所有者权益', value: view.sheet.equityTotal },
                  { label: '应收账款', value: view.receivable },
                  { label: '应付账款', value: view.payable },
                ].map((item) => (
                  <div key={item.label} style={rowStyle}>
                    <span style={{ color: '#4e5969' }}>{item.label}</span>
                    <span style={{ fontWeight: 600 }}>{money(item.value)}</span>
                  </div>
                ))}
                {!view.sheet.balanced && (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    说明：本期尚未结转损益，资产与负债权益存在差额 {money(view.sheet.unbalancedBy)}，结转后自动平。
                  </Text>
                )}
              </div>

              <div style={cardStyle}>
                <Title heading={6} style={{ marginTop: 0 }}>
                  资产负债表
                </Title>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  截至 {target.period}
                </Text>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginTop: 8 }}>
                  <div>
                    <div style={tableHeadStyle}>资产</div>
                    {view.sheet.assets.map((row) => (
                      <div key={row.code} style={rowStyle}>
                        <span style={{ color: '#4e5969' }}>
                          {row.code} {row.name}
                        </span>
                        <span style={{ fontWeight: 600 }}>{money(row.ending)}</span>
                      </div>
                    ))}
                    <div style={{ ...rowStyle, borderBottom: 'none', fontWeight: 700 }}>
                      <span>资产总计</span>
                      <span>{money(view.sheet.assetTotal)}</span>
                    </div>
                  </div>
                  <div>
                    <div style={tableHeadStyle}>负债和所有者权益</div>
                    {[...view.sheet.liabilities, ...view.sheet.equity].map((row) => (
                      <div key={row.code} style={rowStyle}>
                        <span style={{ color: '#4e5969' }}>
                          {row.code} {row.name}
                        </span>
                        <span style={{ fontWeight: 600 }}>{money(row.ending)}</span>
                      </div>
                    ))}
                    <div style={{ ...rowStyle, borderBottom: 'none', fontWeight: 700 }}>
                      <span>负债和所有者权益总计</span>
                      <span>{money(round2(view.sheet.liabilityTotal + view.sheet.equityTotal))}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div style={cardStyle}>
                <Title heading={6} style={{ marginTop: 0 }}>
                  利润表
                </Title>
                <div style={tableHeadStyle}>项目 · 本期 / 本年累计</div>
                {[
                  { label: '一、营业收入', current: view.income.revenue, ytd: view.incomeYtd.revenue },
                  { label: '减：营业成本', current: view.income.cost, ytd: view.incomeYtd.cost },
                  { label: '　　税金及附加', current: view.income.tax, ytd: view.incomeYtd.tax },
                  { label: '　　销售费用', current: view.income.selling, ytd: view.incomeYtd.selling },
                  { label: '　　管理费用', current: view.income.admin, ytd: view.incomeYtd.admin },
                  { label: '　　财务费用', current: view.income.finance, ytd: view.incomeYtd.finance },
                  { label: '二、利润总额', current: view.income.profitBeforeTax, ytd: view.incomeYtd.profitBeforeTax },
                  { label: '减：所得税费用', current: view.income.incomeTax, ytd: view.incomeYtd.incomeTax },
                ].map((row) => (
                  <div key={row.label} style={rowStyle}>
                    <span style={{ color: '#4e5969' }}>{row.label}</span>
                    <span style={{ display: 'flex', gap: 20, fontVariantNumeric: 'tabular-nums' }}>
                      <span style={{ minWidth: 92, textAlign: 'right', fontWeight: 600 }}>{money(row.current)}</span>
                      <span style={{ minWidth: 92, textAlign: 'right', color: '#86909c' }}>{money(row.ytd)}</span>
                    </span>
                  </div>
                ))}
                <div style={{ ...rowStyle, borderBottom: 'none', fontWeight: 700 }}>
                  <span>三、净利润</span>
                  <span style={{ display: 'flex', gap: 20, fontVariantNumeric: 'tabular-nums' }}>
                    <span style={{ minWidth: 92, textAlign: 'right' }}>{money(view.income.netProfit)}</span>
                    <span style={{ minWidth: 92, textAlign: 'right', color: '#86909c' }}>
                      {money(view.incomeYtd.netProfit)}
                    </span>
                  </span>
                </div>
              </div>

              <div style={cardStyle}>
                <Title heading={6} style={{ marginTop: 0 }}>
                  最近凭证
                </Title>
                {view.recent.length === 0 ? (
                  <Text type="secondary">本期暂无凭证</Text>
                ) : (
                  view.recent.map((voucher) => (
                    <div key={voucher.id} style={rowStyle}>
                      <span style={{ color: '#4e5969' }}>
                        {voucher.date.slice(5)} · {voucher.summary || voucher.number}
                      </span>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {money(round2(voucher.entries.reduce((sum, entry) => sum + entry.debit, 0)))}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}

        <div style={{ textAlign: 'center', color: '#86909c', fontSize: 12, paddingBottom: 24 }}>
          {BRAND.footer} · {BRAND.tagline}
        </div>
      </div>
    </div>
  );
}

/** 同一令牌下的其他期间链接：只换 p 参数，令牌不变 */
const buildPeriodHref = (key: string) => {
  const params = readPortalParams(window.location.search);
  return (
    '/portal?e=' +
    encodeURIComponent(params.enterpriseId) +
    '&t=' +
    encodeURIComponent(params.token) +
    '&p=' +
    encodeURIComponent(key)
  );
};

const PRINT_CSS = `
@media print {
  body { background: #fff !important; }
  .portal-no-print { display: none !important; }
  .portal-card { box-shadow: none !important; border: 1px solid #e5e6eb; break-inside: avoid; }
  @page { size: A4; margin: 14mm 12mm; }
}
`;

const tableHeadStyle: React.CSSProperties = {
  fontSize: 12,
  color: '#86909c',
  paddingBottom: 6,
  borderBottom: '1px solid #e5e6eb',
};

const printButtonStyle: React.CSSProperties = {
  border: '1px solid var(--color-border-2)',
  background: '#fff',
  borderRadius: 4,
  padding: '6px 14px',
  cursor: 'pointer',
  fontSize: 13,
};

const pageStyle: React.CSSProperties = {
  minHeight: '100vh',
  background: '#f2f3f5',
  padding: '32px 16px',
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'flex-start',
};

const cardStyle: React.CSSProperties = {
  background: '#fff',
  borderRadius: 8,
  padding: '18px 20px',
  boxShadow: '0 2px 10px rgba(0,0,0,0.04)',
};

const rowStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 12,
  padding: '7px 0',
  borderBottom: '1px solid #f2f3f5',
  fontSize: 13,
};
