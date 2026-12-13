import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Modal } from '../ui';
import ProductList from './ProductList';
import ProductForm from './ProductForm';
import ProductView from './ProductView';
import MastersHome from './masters/MastersHome';

type ProductRoute =
  | { page: 'LIST' }
  | { page: 'CREATE' }
  | { page: 'EDIT'; productId: string }
  | { page: 'VIEW'; productId: string }
  | { page: 'MASTERS' };

export default function ProductModule({
  onNavigateToImport,
  initialSection = 'LIST',
  hideTabs = false,
  readOnly = false,
  initialMasterTab = 'units',
}: {
  onNavigateToImport?: () => void;
  hideTabs?: boolean;
  readOnly?: boolean;
  initialSection?: 'LIST' | 'MASTERS';
  initialMasterTab?: 'units' | 'categories' | 'brands' | 'taxRates';
}) {
  const can = useWorkspaceAccess();
  const [revision, setRevision] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const [route, setRoute] = useState<ProductRoute>({ page: initialSection });
  useEffect(() => {
    setRoute({ page: initialSection });
  }, [initialSection, initialMasterTab]);

  const viewingProduct = route.page === 'VIEW';
  useLayoutEffect(() => {
    root.current?.closest('main')?.scrollTo({ top: 0 });
  }, [viewingProduct]);

  if (hideTabs) {
    const editing = route.page === 'CREATE' || route.page === 'EDIT';
    const close = () => setRoute({ page: 'LIST' });
    return <div ref={root} className="sv-master-workspace">
      {route.page === 'VIEW' ? <ProductView productId={route.productId}
        readOnly={readOnly} onEdit={(productId) => setRoute({ page: 'EDIT', productId })} onBack={close} />
        : <ProductList onView={(productId) => setRoute({ page: 'VIEW', productId })}
          onEdit={(productId) => setRoute({ page: 'EDIT', productId })}
          onCreate={() => setRoute({ page: 'CREATE' })} onImport={onNavigateToImport} revision={revision} readOnly={readOnly} />}
      {editing && (!readOnly || can(route.page === 'EDIT' ? 'products.editDraft' : 'products.create')) && <Modal open title={route.page === 'EDIT' ? 'Edit Product' : 'New Product'} maxWidth={1000} onClose={close} dismissible={false}>
        <div className="sv-master-form">
          <ProductForm productId={route.page === 'EDIT' ? route.productId : undefined} onCancel={close}
            onSuccess={() => { setRevision((value) => value + 1); close(); }} />
        </div>
      </Modal>}
    </div>;
  }

  return (
    <div className="product-module" ref={root}>
      {/* Sub-navigation tabs for the Product Module */}
      <div className="sub-nav" style={{ padding: '0 var(--space-lg)', borderBottom: '1px solid var(--border-color)' }}>
        <button
          className={`sub-nav-btn ${route.page === 'LIST' || route.page === 'VIEW' ? 'active' : ''}`}
          onClick={() => setRoute({ page: 'LIST' })}
        >
          📦 Product List
        </button>
        <button
          className={`sub-nav-btn ${route.page === 'CREATE' || route.page === 'EDIT' ? 'active' : ''}`}
          onClick={() => setRoute({ page: 'CREATE' })}
        >
          ＋ Add Product
        </button>
        <button
          className={`sub-nav-btn ${route.page === 'MASTERS' ? 'active' : ''}`}
          onClick={() => setRoute({ page: 'MASTERS' })}
        >
          ⚙️ Product Masters
        </button>
      </div>

      <div className="module-body">
        {route.page === 'LIST' && (
          <ProductList
            onView={(id) => setRoute({ page: 'VIEW', productId: id })}
            onEdit={(id) => setRoute({ page: 'EDIT', productId: id })}
            onCreate={() => setRoute({ page: 'CREATE' })}
            onImport={onNavigateToImport}
          />
        )}

        {route.page === 'CREATE' && (
          <ProductForm
            onSuccess={() => setRoute({ page: 'LIST' })}
            onCancel={() => setRoute({ page: 'LIST' })}
          />
        )}

        {route.page === 'EDIT' && (
          <ProductForm
            productId={route.productId}
            onSuccess={() => setRoute({ page: 'LIST' })}
            onCancel={() => setRoute({ page: 'LIST' })}
          />
        )}

        {route.page === 'VIEW' && (
          <ProductView
            productId={route.productId}
            onEdit={(id) => setRoute({ page: 'EDIT', productId: id })}
            onBack={() => setRoute({ page: 'LIST' })}
          />
        )}

        {route.page === 'MASTERS' && <MastersHome initialTab={initialMasterTab} />}
      </div>
    </div>
  );
}
