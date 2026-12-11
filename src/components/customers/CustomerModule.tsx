import { useLayoutEffect, useRef, useState } from 'react';
import type { Customer, CustomerRelatedKind } from '../../../shared/models/customer';
import { Modal, PageHeader } from '../ui';
import CustomerList from './CustomerList';
import CustomerForm from './CustomerForm';
import CustomerView from './CustomerView';

export default function CustomerModule({onNavigateToImport,canBulkStatus=false,relatedKinds=[],ownHeader=false}:{onNavigateToImport?:()=>void;canBulkStatus?:boolean;relatedKinds?:CustomerRelatedKind[];ownHeader?:boolean}={}) {
  const workspace = useRef<HTMLDivElement>(null);
  const [viewId, setViewId] = useState<string>();
  const [editor, setEditor] = useState<{ customer?: Customer }>();
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useLayoutEffect(() => { workspace.current?.closest('main')?.scrollTo({ top: 0 }); }, [viewId]);

  async function edit(id: string) {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const result = await window.smartVyapar.getCustomerById(id);
      if (!result.success || !result.data) throw new Error(result.error || 'Could not load customer.');
      setEditor({ customer: result.data.customer });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not load customer.');
    } finally {
      setLoading(false);
    }
  }

  return <div ref={workspace} className="sv-master-workspace">
    {error && <p className="sv-field-error" role="alert">{error}</p>}
    {loading && <p role="status">Loading customer…</p>}
    <div hidden={!!viewId}>
      {ownHeader&&<PageHeader group="Masters" title="Customers" description="Retailer & customer directory, credit limits, and payments."/>}
      <CustomerList onView={setViewId} onEdit={(item) => void edit(item.id)}
        onCreate={() => setEditor({})} onImport={onNavigateToImport} canBulkStatus={canBulkStatus} refreshTrigger={refreshTrigger} />
    </div>
    {viewId && <CustomerView key={viewId + ':' + refreshTrigger} customerId={viewId} relatedKinds={relatedKinds}
      onBack={() => { setViewId(undefined); setRefreshTrigger((value) => value + 1); }}
      onEdit={() => void edit(viewId)} />}
    {editor && <Modal open title={editor.customer ? 'Edit Customer' : 'New Customer'} maxWidth={860}
      onClose={() => setEditor(undefined)}>
      <div className="sv-master-form">
        <CustomerForm customer={editor.customer} onCancel={() => setEditor(undefined)} onSave={() => {
          setEditor(undefined);
          setRefreshTrigger((value) => value + 1);
        }} />
      </div>
    </Modal>}
  </div>;
}
