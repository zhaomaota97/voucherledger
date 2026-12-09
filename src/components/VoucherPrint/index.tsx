import React from 'react';
import { Button } from '@arco-design/web-react';
import { IconPrinter } from '@arco-design/web-react/icon';
import type { Enterprise, Voucher } from '@/bookkeeping/types';
import { toChineseAmount } from '@/bookkeeping/amount';
import { formatMoney } from '@/bookkeeping/utils';

const round2 = (value: number) => Math.round(value * 100) / 100;

const PRINT_CSS = `
@media print {
  body * { visibility: hidden !important; }
  .voucher-print-sheet, .voucher-print-sheet * { visibility: visible !important; }
  .voucher-print-overlay {
    position: absolute !important;
    left: 0 !important;
    top: 0 !important;
    width: 100% !important;
    background: none !important;
    padding: 0 !important;
    display: block !important;
    overflow: visible !important;
  }
  .voucher-print-sheet {
    position: static !important;
    width: 100% !important;
    max-width: none !important;
    box-shadow: none !important;
    border: 0 !important;
    margin: 0 !important;
    break-after: page;
    page-break-after: always;
  }
  .voucher-print-sheet:last-child { break-after: auto; page-break-after: auto; }
  .voucher-print-actions { display: none !important; }
  @page { size: A4; margin: 16mm 12mm; }
}
`;

const cellHeader: React.CSSProperties = {
  border: '1px solid #1d2129',
  padding: '7px 8px',
  fontWeight: 600,
  background: '#f7f8fa',
  textAlign: 'center',
};

const cell: React.CSSProperties = {
  border: '1px solid #1d2129',
  padding: '7px 8px',
  verticalAlign: 'top',
};

/** 一张记账凭证的纸质版式，单张与批量打印共用 */
export function VoucherSheet({ voucher, enterprise }: { voucher: Voucher; enterprise: Enterprise }) {
  const debit = round2(voucher.entries.reduce((sum, entry) => sum + entry.debit, 0));
  const credit = round2(voucher.entries.reduce((sum, entry) => sum + entry.credit, 0));

  return (
    <div
      className="voucher-print-sheet"
      style={{
        width: 820,
        maxWidth: '100%',
        background: '#fff',
        color: '#1d2129',
        padding: '26px 30px 20px',
        boxShadow: '0 18px 50px rgba(0,0,0,0.25)',
        fontFamily: '"SimSun", "Songti SC", serif',
        marginBottom: 16,
      }}
    >
      <div style={{ textAlign: 'center', marginBottom: 10 }}>
        <div style={{ fontSize: 22, letterSpacing: 8, fontWeight: 700 }}>记 账 凭 证</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginTop: 8 }}>
          <span>{enterprise.name}</span>
          <span>{voucher.date}</span>
          <span>第 {voucher.number} 号</span>
        </div>
      </div>

      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead>
          <tr>
            <th style={cellHeader}>摘　要</th>
            <th style={{ ...cellHeader, width: 190 }}>会计科目</th>
            <th style={{ ...cellHeader, width: 130 }}>借方金额</th>
            <th style={{ ...cellHeader, width: 130 }}>贷方金额</th>
          </tr>
        </thead>
        <tbody>
          {voucher.entries.map((entry) => (
            <tr key={entry.id}>
              <td style={cell}>{entry.summary}</td>
              <td style={cell}>
                {entry.accountCode} {entry.accountName}
              </td>
              <td style={{ ...cell, textAlign: 'right' }}>{entry.debit ? formatMoney(entry.debit) : ''}</td>
              <td style={{ ...cell, textAlign: 'right' }}>{entry.credit ? formatMoney(entry.credit) : ''}</td>
            </tr>
          ))}
          <tr>
            <td style={{ ...cell, fontWeight: 700 }} colSpan={2}>
              合计：人民币（大写）{toChineseAmount(debit)}
            </td>
            <td style={{ ...cell, textAlign: 'right', fontWeight: 700 }}>{formatMoney(debit)}</td>
            <td style={{ ...cell, textAlign: 'right', fontWeight: 700 }}>{formatMoney(credit)}</td>
          </tr>
        </tbody>
      </table>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 12,
          marginTop: 14,
          paddingTop: 8,
          borderTop: '1px solid #1d2129',
        }}
      >
        <span>制单：张会计</span>
        <span>审核：＿＿＿＿</span>
        <span>记账：＿＿＿＿</span>
        <span>附件：{voucher.invoiceIds.length} 张</span>
      </div>
      <div style={{ marginTop: 8, fontSize: 11, color: '#86909c' }}>
        依据模板：{voucher.templateName} · {enterprise.period}
      </div>
    </div>
  );
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1000,
  background: 'rgba(17, 25, 21, 0.45)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'flex-start',
  gap: 16,
  padding: 24,
  overflow: 'auto',
};

const actionsStyle: React.CSSProperties = {
  position: 'sticky',
  bottom: 0,
  display: 'flex',
  gap: 8,
  padding: '10px 14px',
  borderRadius: 8,
  background: 'rgba(255,255,255,0.95)',
  boxShadow: '0 6px 20px rgba(0,0,0,0.18)',
};

/** 单张凭证打印 */
export function VoucherPrint({
  voucher,
  enterprise,
  onClose,
}: {
  voucher: Voucher;
  enterprise: Enterprise;
  onClose: () => void;
}) {
  return (
    <div className="voucher-print-overlay" style={overlayStyle}>
      <style>{PRINT_CSS}</style>
      <VoucherSheet voucher={voucher} enterprise={enterprise} />
      <div className="voucher-print-actions" style={actionsStyle}>
        <Button icon={<IconPrinter />} type="primary" onClick={() => window.print()}>
          打印凭证
        </Button>
        <Button onClick={onClose}>关闭</Button>
      </div>
    </div>
  );
}

/** 批量打印：整月凭证按顺序连续打印，每张一页 */
export function VoucherBatchPrint({
  vouchers,
  enterprise,
  onClose,
}: {
  vouchers: Voucher[];
  enterprise: Enterprise;
  onClose: () => void;
}) {
  return (
    <div className="voucher-print-overlay" style={overlayStyle}>
      <style>{PRINT_CSS}</style>
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        {vouchers.map((voucher) => (
          <VoucherSheet key={voucher.id} voucher={voucher} enterprise={enterprise} />
        ))}
      </div>
      <div className="voucher-print-actions" style={actionsStyle}>
        <Button icon={<IconPrinter />} type="primary" onClick={() => window.print()}>
          打印全部（{vouchers.length} 张）
        </Button>
        <Button onClick={onClose}>关闭</Button>
      </div>
    </div>
  );
}
