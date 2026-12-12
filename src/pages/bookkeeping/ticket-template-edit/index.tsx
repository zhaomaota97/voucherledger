import React from 'react';
import { useHistory, useLocation } from 'react-router-dom';
import TicketTemplateEditor from '@/components/TicketTemplateEditor';

export default function TicketTemplateEditPage() {
  const history = useHistory();
  const location = useLocation();
  const id = new URLSearchParams(location.search).get('id') || undefined;
  return (
    <div style={{ padding: 12 }}>
      <TicketTemplateEditor templateId={id} onDone={() => history.push('/bookkeeping/ticket-templates')} />
    </div>
  );
}
