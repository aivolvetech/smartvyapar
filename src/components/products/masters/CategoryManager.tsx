import React, { useState, useEffect } from 'react';
import { ProductCategoryData } from '../../../../shared/types/ipc';

import { Button, Input, Modal, SearchableSelect, Textarea } from '../../ui';
import MasterList from './MasterList';

export default function CategoryManager() {
  const [categories, setCats] = useState<ProductCategoryData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [parentCategoryId, setParentId] = useState('');
  const [displayOrder, setDisplayOrder] = useState('0');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState<{ [key: string]: string }>({});

  const loadCategories = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await (window as any).smartVyapar.listCategories(false);
      if (res.success) {
        setCats(res.data || []);
      } else {
        setError(res.error || 'Failed to load categories.');
      }
    } catch {
      setError('Communication failure.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCategories();
  }, []);

  const validate = (): boolean => {
    const errs: { [key: string]: string } = {};
    if (!name.trim()) errs.name = 'Category name is required.';
    const order = Number(displayOrder);
    if (isNaN(order) || order < 0) errs.displayOrder = 'Must be non-negative.';
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate() || submitting) return;

    setSubmitting(true);
    try {
      const sv = (window as any).smartVyapar;
      const input = {
        name: name.trim(),
        description: description.trim() || undefined,
        parentCategoryId: parentCategoryId || undefined,
        displayOrder: Number(displayOrder) || 0,
      };

      let res;
      if (editingId) {
        res = await sv.updateCategory(editingId, input);
      } else {
        res = await sv.createCategory(input);
      }

      if (res.success) {
        setName('');
        setEditorOpen(false);
        setDescription('');
        setParentId('');
        setDisplayOrder('0');
        setEditingId(null);
        setFormErrors({});
        loadCategories();
      } else {
        setFormErrors({ _form: res.error || 'Operation failed.' });
      }
    } catch (err: any) {
      setFormErrors({ _form: err.message || 'Error occurred.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (c: ProductCategoryData) => {
    setEditorOpen(true);
    setEditingId(c.id);
    setName(c.name);
    setDescription(c.description || '');
    setParentId(c.parentCategoryId || '');
    setDisplayOrder(String(c.displayOrder));
    setFormErrors({});
  };

  const handleCancel = () => {
    setEditorOpen(false);
    setEditingId(null);
    setName('');
    setDescription('');
    setParentId('');
    setDisplayOrder('0');
    setFormErrors({});
  };

  const toggleActive = async (c: ProductCategoryData) => {
    try {
      setError(null);
      const res = await (window as any).smartVyapar.updateCategory(c.id, { isActive: !c.isActive });
      if (res.success) {
        loadCategories();
      } else {
        setError(res.error || 'Failed to change status.');
      }
    } catch {
      setError('Communication error.');
    }
  };

  // Helper to map parent names
  const getParentName = (parentId: string | null) => {
    if (!parentId) return '—';
    const parent = categories.find(c => c.id === parentId);
    return parent ? parent.name : '—';
  };

  // Safe category list for parenting selection (excludes self and circular descendants)
  // Depth maximum 3 levels: only categories that are at depth 1 or 2 are candidates for parent
  const parentCandidates = categories.filter(c => {
    if (!c.isActive) return false;
    if (editingId) {
      if (c.id === editingId) return false;
      if (c.parentCategoryId === editingId) return false;
    }
    return true; // Simple check, deeper checks done at service layer
  });

  return <>
    <MasterList<ProductCategoryData> rows={categories} label="Category" columns={[{ label: 'Name', value: (row) => row.name }, { label: 'Parent', value: (row) => getParentName(row.parentCategoryId) }, { label: 'Display order', value: (row) => row.displayOrder }, { label: 'Description', value: (row) => row.description }]}
      loading={loading} error={error} onRetry={loadCategories}
      onNew={() => { handleCancel(); setEditorOpen(true); }}
      actions={(row) => [
        { key: 'edit', label: 'Edit', onClick: () => handleEdit(row) },
        { key: 'status', label: row.isActive ? 'Deactivate' : 'Activate', danger: row.isActive, onClick: () => void toggleActive(row) },
      ]} />
    <Modal open={editorOpen} title={editingId ? 'Edit Category' : 'New Category'} maxWidth={520}
      onClose={() => { if (!submitting) handleCancel(); }}>
      <div className="sv-master-form">
        {formErrors._form && <p className="sv-field-error" role="alert">{formErrors._form}</p>}
        <form onSubmit={handleSubmit} className="form-layout" noValidate>
          <div className="form-group">
            <label htmlFor="cat-name">Category Name *</label>
            <Input
              id="cat-name"
              type="text"
              className={`form-input ${formErrors.name ? 'form-input-error' : ''}`}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Grocery"
              disabled={submitting}
            />
            {formErrors.name && <span className="form-error-msg">{formErrors.name}</span>}
          </div>

          <div className="form-group">
            <label htmlFor="cat-desc">Description</label>
            <Textarea
              id="cat-desc"
              className="form-input"
              style={{ resize: 'vertical', minHeight: '60px', fontFamily: 'inherit' }}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Optional category description"
              disabled={submitting}
            />
          </div>

          <div className="form-group">
            <label>Parent Category (Up to 3 levels)</label>
            <SearchableSelect ariaLabel="Parent category" value={parentCategoryId} onChange={setParentId}
              disabled={submitting} options={[
                { value: '', label: 'Root category' },
                ...parentCandidates.map((category) => ({ value: category.id, label: category.name })),
              ]} />
          </div>

          <div className="form-group">
            <label htmlFor="cat-order">Display Order</label>
            <Input
              id="cat-order"
              type="number"
              min="0"
              className={`form-input ${formErrors.displayOrder ? 'form-input-error' : ''}`}
              value={displayOrder}
              onChange={e => setDisplayOrder(e.target.value)}
              placeholder="0"
              disabled={submitting}
            />
            {formErrors.displayOrder && <span className="form-error-msg">{formErrors.displayOrder}</span>}
          </div>

          <div className="sv-master-footer">
            <Button type="button"  onClick={handleCancel} disabled={submitting} >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting} >
              {submitting ? 'Saving...' : editingId ? 'Update Category' : 'Create Category'}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  </>;
}
