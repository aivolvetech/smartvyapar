import { useLayoutEffect, useRef, useState } from 'react';
import { Modal } from '../ui';
import SupplierForm from './SupplierForm';
import SupplierList from './SupplierList';
import SupplierView from './SupplierView';

export default function SupplierModule({ onNavigateToImport }: { onNavigateToImport?: () => void }) {
  const workspace = useRef<HTMLDivElement>(null);
  const [viewId, setViewId] = useState<string>();
  const [editor, setEditor] = useState<{ id?: string }>();
  const [revision, setRevision] = useState(0);
  useLayoutEffect(() => { workspace.current?.closest('main')?.scrollTo({ top: 0 }); }, [viewId]);
  return <div ref={workspace} className="sv-master-workspace">
    <div hidden={!!viewId}>
      <SupplierList onCreate={() => setEditor({})} onEdit={(id) => setEditor({ id })}
        onView={setViewId} onImport={onNavigateToImport} revision={revision} />
    </div>
    {viewId && <SupplierView key={viewId + ':' + revision} supplierId={viewId}
      onBack={() => setViewId(undefined)} onEdit={() => setEditor({ id: viewId })} />}
    {editor && <Modal open title={editor.id ? 'Edit Supplier' : 'New Supplier'} maxWidth={800}
      onClose={() => setEditor(undefined)}>
      <div className="sv-master-form">
        <SupplierForm supplierId={editor.id} onCancel={() => setEditor(undefined)} onSaved={() => {
          setEditor(undefined);
          setRevision((value) => value + 1);
        }} />
      </div>
    </Modal>}
  </div>;
}
