import React from 'react';
import { Button, Message, Space } from '@arco-design/web-react';
import { useHistory } from 'react-router-dom';
import { ImportPreviewModal } from '@/components/ImportPreview';
import { clearPendingImportPlan, getPendingImportPlan, takePendingInvoiceFiles } from '@/bookkeeping/importPlanStore';
import { commitImportPlan } from '@/bookkeeping/importPlan';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { enterpriseApi } from '@/utils/apiClient';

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

  const confirm = async () => {
    const filesByNumber = takePendingInvoiceFiles();
    updateData((current: any) => commitImportPlan(current, plan));
    log?.('导入发票', `${plan.fresh.length} 张发票，生成 ${plan.vouchers.length} 张凭证`);
    clearPendingImportPlan();

    // 电子发票原件归档：按发票号找到对应凭证，把原件挂到凭证组上
    if (filesByNumber.size) {
      const numberById = new Map(plan.fresh.map((invoice) => [invoice.id, invoice.number]));
      let uploaded = 0;
      let failed = 0;
      for (const voucher of plan.vouchers) {
        const files = voucher.invoiceIds.flatMap((id) => filesByNumber.get(numberById.get(id) || '') || []);
        if (!files.length) continue;
        let ok = false;
        for (let attempt = 0; attempt < 5 && !ok; attempt += 1) {
          try {
            await enterpriseApi.uploadAttachmentsBatch(files, voucher.id);
            uploaded += files.length;
            ok = true;
          } catch {
            await new Promise((r) => setTimeout(r, 700));
          }
        }
        if (!ok) failed += files.length;
      }
      if (uploaded) Message.success(`已归档 ${uploaded} 个电子发票原件到对应凭证`);
      if (failed) Message.warning(`${failed} 个原件归档失败，可在凭证附件里手动补传`);
    }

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
