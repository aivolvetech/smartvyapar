import React, { useState, useEffect } from 'react';
import { UnitOfMeasureData } from '../../../../shared/types/ipc';

import { Button, Input, Modal } from '../../ui';
import MasterList from './MasterList';

export default function UnitManager() {
  const [units, setUnits] = useState<UnitOfMeasureData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [decimalAllowed, setDecimalAllowed] = useState(false);
  const [decimalPlaces, setDecimalPlaces] = useState('3');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState<{ [key: string]: string }>({});

  const loadUnits = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await (window as any).smartVyapar.listUnits(false);
      if (res.success) {
        setUnits(res.data || []);
      } else {
        setError(res.error || 'Failed to load units.');
      }
    } catch {
      setError('Communication failure.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUnits();
  }, []);

  const validate = (): boolean => {
    const errs: { [key: string]: string } = {};
    if (!name.trim()) errs.name = 'Name is required.';
    if (!shortName.trim()) errs.shortName = 'Short name is required.';
    if (decimalAllowed) {
      const d = Number(decimalPlaces);
      if (isNaN(d) || d < 0 || d > 6) {
        errs.decimalPlaces = 'Must be between 0 and 6.';
      }
    }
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
        shortName: shortName.trim(),
        decimalAllowed,
        decimalPlaces: decimalAllowed ? Number(decimalPlaces) : 0,
      };

      let res;
      if (editingId) {
        res = await sv.updateUnit(editingId, input);
      } else {
        res = await sv.createUnit(input);
      }

      if (res.success) {
        setName('');
        setEditorOpen(false);
        setShortName('');
        setDecimalAllowed(false);
        setDecimalPlaces('3');
        setEditingId(null);
        setFormErrors({});
        loadUnits();
      } else {
        setFormErrors({ _form: res.error || 'Operation failed.' });
      }
    } catch (err: any) {
      setFormErrors({ _form: err.message || 'Error occurred.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (u: UnitOfMeasureData) => {
    setEditorOpen(true);
    setEditingId(u.id);
    setName(u.name);
    setShortName(u.shortName);
    setDecimalAllowed(u.decimalAllowed);
    setDecimalPlaces(String(u.decimalPlaces));
    setFormErrors({});
  };

  const handleCancel = () => {
    setEditorOpen(false);
    setEditingId(null);
    setName('');
    setShortName('');
    setDecimalAllowed(false);
    setDecimalPlaces('3');
    setFormErrors({});
  };

  const toggleActive = async (u: UnitOfMeasureData) => {
    try {
      setError(null);
      const res = await (window as any).smartVyapar.updateUnit(u.id, { isActive: !u.isActive });
      if (res.success) {
        loadUnits();
      } else {
        setError(res.error || 'Failed to change status.');
      }
    } catch {
      setError('Communication error.');
    }
  };

  return <>
    <MasterList<UnitOfMeasureData> rows={units} label="Unit" columns={[{ label: 'Name', value: (row) => row.name }, { label: 'Short name', value: (row) => row.shortName }, { label: 'Decimal places', value: (row) => row.decimalAllowed ? row.decimalPlaces : 'Whole units' }]}
      loading={loading} error={error} onRetry={loadUnits}
      onNew={() => { handleCancel(); setEditorOpen(true); }}
      actions={(row) => [
        { key: 'edit', label: 'Edit', onClick: () => handleEdit(row) },
        { key: 'status', label: row.isActive ? 'Deactivate' : 'Activate', danger: row.isActive, onClick: () => void toggleActive(row) },
      ]} />
    <Modal open={editorOpen} title={editingId ? 'Edit Unit' : 'New Unit'} maxWidth={520}
      onClose={() => { if (!submitting) handleCancel(); }}>
      <div className="sv-master-form">
        {formErrors._form && <p className="sv-field-error" role="alert">{formErrors._form}</p>}
        <form onSubmit={handleSubmit} className="form-layout" noValidate>
          <div className="form-group">
            <label htmlFor="u-name">Unit Name *</label>
            <Input
              id="u-name"
              type="text"
              className={`form-input ${formErrors.name ? 'form-input-error' : ''}`}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Kilogram"
              disabled={submitting}
            />
            {formErrors.name && <span className="form-error-msg">{formErrors.name}</span>}
          </div>

          <div className="form-group">
            <label htmlFor="u-short">Short Name (Symbol) *</label>
            <Input
              id="u-short"
              type="text"
              className={`form-input ${formErrors.shortName ? 'form-input-error' : ''}`}
              value={shortName}
              onChange={e => setShortName(e.target.value)}
              placeholder="e.g. KG"
              disabled={submitting}
            />
            {formErrors.shortName && <span className="form-error-msg">{formErrors.shortName}</span>}
          </div>

          <div className="form-group">
            <label className="form-checkbox-row">
              <input
                type="checkbox"
                checked={decimalAllowed}
                onChange={e => setDecimalAllowed(e.target.checked)}
                disabled={submitting}
              />
              Allow Fractional/Decimal Quantities
            </label>
          </div>

          {decimalAllowed && (
            <div className="form-group">
              <label htmlFor="u-decimals">Decimal Places</label>
              <Input
                id="u-decimals"
                type="number"
                min="0"
                max="6"
                className={`form-input ${formErrors.decimalPlaces ? 'form-input-error' : ''}`}
                value={decimalPlaces}
                onChange={e => setDecimalPlaces(e.target.value)}
                disabled={submitting}
              />
              {formErrors.decimalPlaces && <span className="form-error-msg">{formErrors.decimalPlaces}</span>}
            </div>
          )}

          <div className="sv-master-footer">
            <Button type="button"  onClick={handleCancel} disabled={submitting} >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting} >
              {submitting ? 'Saving...' : editingId ? 'Update Unit' : 'Create Unit'}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  </>;
}
