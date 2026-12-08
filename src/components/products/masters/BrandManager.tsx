import React, { useState, useEffect } from 'react';
import { BrandData } from '../../../../shared/types/ipc';

import { Button, Input, Modal, Textarea } from '../../ui';
import MasterList from './MasterList';

export default function BrandManager() {
  const [brands, setBrands] = useState<BrandData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState<{ [key: string]: string }>({});

  const loadBrands = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await (window as any).smartVyapar.listBrands(false);
      if (res.success) {
        setBrands(res.data || []);
      } else {
        setError(res.error || 'Failed to load brands.');
      }
    } catch {
      setError('Communication failure.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBrands();
  }, []);

  const validate = (): boolean => {
    const errs: { [key: string]: string } = {};
    if (!name.trim()) errs.name = 'Brand name is required.';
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
      };

      let res;
      if (editingId) {
        res = await sv.updateBrand(editingId, input);
      } else {
        res = await sv.createBrand(input);
      }

      if (res.success) {
        setName('');
        setEditorOpen(false);
        setDescription('');
        setEditingId(null);
        setFormErrors({});
        loadBrands();
      } else {
        setFormErrors({ _form: res.error || 'Operation failed.' });
      }
    } catch (err: any) {
      setFormErrors({ _form: err.message || 'Error occurred.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (b: BrandData) => {
    setEditorOpen(true);
    setEditingId(b.id);
    setName(b.name);
    setDescription(b.description || '');
    setFormErrors({});
  };

  const handleCancel = () => {
    setEditorOpen(false);
    setEditingId(null);
    setName('');
    setDescription('');
    setFormErrors({});
  };

  const toggleActive = async (b: BrandData) => {
    try {
      setError(null);
      const res = await (window as any).smartVyapar.updateBrand(b.id, { isActive: !b.isActive });
      if (res.success) {
        loadBrands();
      } else {
        setError(res.error || 'Failed to change status.');
      }
    } catch {
      setError('Communication error.');
    }
  };

  return <>
    <MasterList<BrandData> rows={brands} label="Brand" columns={[{ label: 'Name', value: (row) => row.name }, { label: 'Description', value: (row) => row.description }]}
      loading={loading} error={error} onRetry={loadBrands}
      onNew={() => { handleCancel(); setEditorOpen(true); }}
      actions={(row) => [
        { key: 'edit', label: 'Edit', onClick: () => handleEdit(row) },
        { key: 'status', label: row.isActive ? 'Deactivate' : 'Activate', danger: row.isActive, onClick: () => void toggleActive(row) },
      ]} />
    <Modal open={editorOpen} title={editingId ? 'Edit Brand' : 'New Brand'} maxWidth={520}
      onClose={() => { if (!submitting) handleCancel(); }}>
      <div className="sv-master-form">
        {formErrors._form && <p className="sv-field-error" role="alert">{formErrors._form}</p>}
        <form onSubmit={handleSubmit} className="form-layout" noValidate>
          <div className="form-group">
            <label htmlFor="b-name">Brand Name *</label>
            <Input
              id="b-name"
              type="text"
              className={`form-input ${formErrors.name ? 'form-input-error' : ''}`}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Tata"
              disabled={submitting}
            />
            {formErrors.name && <span className="form-error-msg">{formErrors.name}</span>}
          </div>

          <div className="form-group">
            <label htmlFor="b-desc">Description</label>
            <Textarea
              id="b-desc"
              className="form-input"
              style={{ resize: 'vertical', minHeight: '60px', fontFamily: 'inherit' }}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Optional brand description"
              disabled={submitting}
            />
          </div>

          <div className="sv-master-footer">
            <Button type="button"  onClick={handleCancel} disabled={submitting} >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting} >
              {submitting ? 'Saving...' : editingId ? 'Update Brand' : 'Create Brand'}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  </>;
}
