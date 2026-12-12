import React from 'react';
import { useHistory, useLocation } from 'react-router-dom';
import VoucherTemplateEditor from '@/components/VoucherTemplateEditor';

export default function VoucherTemplateEditPage() {
  const history = useHistory();
  const location = useLocation();
  const id = new URLSearchParams(location.search).get('id') || undefined;
  return (
    <div style={{ padding: 12 }}>
      <VoucherTemplateEditor templateId={id} onDone={() => history.push('/bookkeeping/templates')} />
    </div>
  );
}
