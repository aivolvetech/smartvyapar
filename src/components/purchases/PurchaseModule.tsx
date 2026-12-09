import { useEffect, useState } from 'react';
import PurchaseForm from './PurchaseForm';
import PurchaseList from './PurchaseList';
import PurchaseView from './PurchaseView';
import TransactionCsvWizard from '../import/TransactionCsvWizard';
import { Button, PageHeader } from '../ui';

type Route = { page: 'LIST' } | { page: 'CREATE' } | { page: 'IMPORT' } | { page: 'EDIT'; id: string } | { page: 'VIEW'; id: string };

export default function PurchaseModule({
  initialStatus = '',
  onCreateRoute,
}: {
  initialStatus?: '' | 'DRAFT' | 'POSTED' | 'CANCELLED';
  onCreateRoute?: () => void;
}) {
  const [route, setRoute] = useState<Route>({ page: 'LIST' });
  useEffect(() => {
    setRoute((prev) => (prev.page === 'CREATE' && initialStatus === '' ? prev : { page: 'LIST' }));
  }, [initialStatus]);

  return (
    <section aria-label="Purchases">
      {route.page === 'IMPORT' && (
        <>
          <PageHeader
            group="Purchase"
            title="Import Purchase CSV"
            description="Upload, map, validate, and post supplier purchase invoices from CSV."
            actions={<Button onClick={() => setRoute({ page: 'LIST' })}>Back to Purchases</Button>}
          />
          <TransactionCsvWizard kind="purchase" onOpen={(id) => setRoute({ page: 'VIEW', id })} />
        </>
      )}
      {route.page === 'LIST' && (
        <PurchaseList
          initialStatus={initialStatus}
          onCreate={() => {
            onCreateRoute?.();
            setRoute({ page: 'CREATE' });
          }}
          onImport={() => setRoute({ page: 'IMPORT' })}
          onView={(id) => setRoute({ page: 'VIEW', id })}
          onEdit={(id) => setRoute({ page: 'EDIT', id })}
        />
      )}
      {route.page === 'CREATE' && (
        <>
          <PageHeader
            group="Purchase"
            title="New Purchase Bill"
            description="Create a supplier purchase draft or post directly to stock and supplier ledger."
            actions={<Button onClick={() => setRoute({ page: 'LIST' })}>Back to Purchases</Button>}
          />
          <PurchaseForm onSaved={(id) => setRoute({ page: 'VIEW', id })} onCancel={() => setRoute({ page: 'LIST' })} />
        </>
      )}
      {route.page === 'EDIT' && (
        <>
          <PageHeader
            group="Purchase"
            title="Edit Draft Purchase"
            description="Update supplier invoice details and line items before posting."
            actions={<Button onClick={() => setRoute({ page: 'LIST' })}>Back to Purchases</Button>}
          />
          <PurchaseForm purchaseId={route.id} onSaved={(id) => setRoute({ page: 'VIEW', id })} onCancel={() => setRoute({ page: 'LIST' })} />
        </>
      )}
      {route.page === 'VIEW' && (
        <>
          <PageHeader
            group="Purchase"
            title="Purchase Details"
            description="Review supplier purchase lines, tax breakdown, and posting status."
            actions={<Button onClick={() => setRoute({ page: 'LIST' })}>Back to Purchases</Button>}
          />
          <PurchaseView purchaseId={route.id} onBack={() => setRoute({ page: 'LIST' })} onEdit={() => setRoute({ page: 'EDIT', id: route.id })} />
        </>
      )}
    </section>
  );
}
