import React from 'react';
import { useHistory, useLocation } from 'react-router-dom';
import AttachViewer from '@/components/AttachViewer';

/**
 * 附件预览（独立页签）
 * URL: /bookkeeping/attachments-view?voucher=记-202610-001
 */
export default function AttachmentsViewPage() {
  const history = useHistory();
  const location = useLocation();
  const voucher = new URLSearchParams(location.search).get('voucher') || '';

  return (
    <div style={{ padding: 12 }}>
      <AttachViewer
        asPage
        visible
        voucherNumber={voucher}
        onClose={() => history.goBack()}
        onChanged={() => undefined}
      />
    </div>
  );
}
