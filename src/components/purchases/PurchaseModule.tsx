import { useEffect, useState } from 'react';
import PurchaseForm from './PurchaseForm';
import PurchaseList from './PurchaseList';
import PurchaseView from './PurchaseView';
import TransactionCsvWizard from '../import/TransactionCsvWizard';
import { Button, PageHeader } from '../ui';
import type { Capability } from '../../../shared/models/feature-control';

type Route = { page: 'LIST' } | { page: 'CREATE' } | { page: 'IMPORT' } | { page: 'EDIT'; id: string } | { page: 'VIEW'; id: string };

export default function PurchaseModule({
  initialStatus = '',
  onCreateRoute,
  capabilities,
  readOnly = false,
  scopeLabel,
}: {
  initialStatus?: '' | 'DRAFT' | 'POSTED' | 'CANCELLED';
  onCreateRoute?: () => void;
  capabilities?: Capability[];
  readOnly?: boolean;
  scopeLabel?: string;
}) {
  const can = (action: Capability) => (!readOnly || action === 'documents.print') && (!capabilities || capabilities.includes(action));
  const [route, setRoute] = useState<Route>({ page: 'LIST' });
  const [period,setPeriod]=useState<{year:number;month:number|null}>({year:new Date().getFullYear(),month:null});
  useEffect(() => {
    setRoute((prev) => (prev.page === 'CREATE' && initialStatus === '' ? prev : { page: 'LIST' }));
  }, [initialStatus]);

  return (
    <section aria-label="Purchases">
      {scopeLabel && <p className="sv-section-title">{scopeLabel}{readOnly ? ' — Read only' : ''}</p>}
      {route.page === 'IMPORT' && (
        <>
          <PageHeader
            group="Purchase"
            title="Import Purchase CSV"
            description="Upload, map, validate, and submit supplier purchase invoices from CSV."
            actions={<Button onClick={() => setRoute({ page: 'LIST' })}>Back to Purchases</Button>}
          />
          <TransactionCsvWizard kind="purchase" onOpen={(id) => setRoute({ page: 'VIEW', id })} />
        </>
      )}
      {route.page === 'LIST' && (
        <PurchaseList
          initialStatus={initialStatus}
          period={period} onPeriod={setPeriod}
          onCreate={can('purchase.create') ? () => {
            onCreateRoute?.();
            setRoute({ page: 'CREATE' });
          } : undefined}
          onImport={can('purchase.import') ? () => setRoute({ page: 'IMPORT' }) : undefined}
          onView={(id) => setRoute({ page: 'VIEW', id })}
          onEdit={can('purchase.editDraft') ? (id) => setRoute({ page: 'EDIT', id }) : undefined}
        />
      )}
      {route.page === 'CREATE' && (
        <>
          <PageHeader
            group="Purchase"
            title="New Purchase Bill"
            description="Create a supplier purchase draft or submit directly to stock and supplier ledger."
            actions={<Button onClick={() => setRoute({ page: 'LIST' })}>Back to Purchases</Button>}
          />
          <PurchaseForm canPost={can('purchase.post')} onSaved={(id) => setRoute({ page: 'VIEW', id })} onCancel={() => setRoute({ page: 'LIST' })} />
        </>
      )}
      {route.page === 'EDIT' && (
        <>
          <PageHeader
            group="Purchase"
            title="Edit Draft Purchase"
            description="Update supplier invoice details and line items before submission."
            actions={<Button onClick={() => setRoute({ page: 'LIST' })}>Back to Purchases</Button>}
          />
          <PurchaseForm purchaseId={route.id} canPost={can('purchase.post')} onSaved={(id) => setRoute({ page: 'VIEW', id })} onCancel={() => setRoute({ page: 'LIST' })} />
        </>
      )}
      {route.page === 'VIEW' && (
        <>
          <PageHeader
            group="Purchase"
            title="Purchase Details"
            description="Review supplier purchase lines, tax breakdown, and submission status."
            actions={<Button onClick={() => setRoute({ page: 'LIST' })}>Back to Purchases</Button>}
          />
          <PurchaseView purchaseId={route.id} onBack={() => setRoute({ page: 'LIST' })}
            onEdit={can('purchase.editDraft') ? () => setRoute({ page: 'EDIT', id: route.id }) : undefined}
            canPost={can('purchase.post')} canCancel={can('purchase.cancel')} canPrint={can('documents.print')} />
        </>
      )}
    </section>
  );
}
