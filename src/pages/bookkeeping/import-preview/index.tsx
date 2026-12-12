import React from 'react';
import { Button, Space } from '@arco-design/web-react';
import { useHistory } from 'react-router-dom';
import { ImportPreviewModal } from '@/components/ImportPreview';
import { clearPendingImportPlan, getPendingImportPlan } from '@/bookkeeping/importPlanStore';
import { commitImportPlan } from '@/bookkeeping/importPlan';
import { useEnterprise } from '@/bookkeeping/enterprise';

/**
 * 导入预览（独立页签）
 * 由「财务台账 / 发票与归组」在解析完发票后打开，确认后把计划落到账套。
 */
export default function ImportPreviewPage() {
  const history = useHistory();
  const { updateData, log } = useEnterprise() as any;
  const { plan, from } = getPendingImportPlan();

  if (!plan) {
    return (
      <div style={{ padding: 24 }}>
        <Space direction="vertical">
          <span>没有待确认的导入任务（可能已经导入或页面已刷新）。</span>
          <Button onClick={() => history.push(from || '/bookkeeping/ledger')}>返回</Button>
        </Space>
      </div>
    );
  }

  const confirm = () => {
    updateData((current: any) => commitImportPlan(current, plan));
    log?.('导入发票', `${plan.fresh.length} 张发票，生成 ${plan.vouchers.length} 张凭证`);
    clearPendingImportPlan();
    history.push(from || '/bookkeeping/ledger');
  };

  const cancel = () => {
    clearPendingImportPlan();
    history.push(from || '/bookkeeping/ledger');
  };

  return (
    <div style={{ padding: 16 }}>
      <ImportPreviewModal asPage plan={plan} onConfirm={confirm} onCancel={cancel} />
    </div>
  );
}
