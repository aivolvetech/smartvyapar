import { useState } from 'react';
import { Button, Input, Modal, Select, Textarea } from '../ui';
import { CustomerOpeningBalanceType } from '../../../shared/models/customer';

interface DialogProps {
  customerId: string;
  customerName: string;
  onClose: () => void;
  onPosted: () => void;
}

export default function CustomerOpeningBalanceDialog({ customerId, customerName, onClose, onPosted }: DialogProps) {
  const [openingDate, setOpeningDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [balanceType, setBalanceType] = useState<CustomerOpeningBalanceType>('RECEIVABLE');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const amt = Number(amount);
    if (isNaN(amt) || amt <= 0) {
      setError('Amount must be a positive number greater than zero.');
      return;
    }

    if (!referenceNumber.trim()) {
      setError('Reference number is required.');
      return;
    }

    const confirmPost = window.confirm(
      'Are you sure you want to post this opening balance?\nThis will create an immutable ledger entry that cannot be edited or deleted.'
    );
    if (!confirmPost) return;

    setSubmitting(true);
    try {
      const res = await (window as any).smartVyapar.postCustomerOpeningBalance({
        customerId,
        openingDate,
        amount: amt,
        balanceType,
        referenceNumber: referenceNumber.trim(),
        notes: notes.trim() || undefined,
      });

      if (res.success) {
        onPosted();
      } else {
        setError(res.error || 'Failed to post opening balance.');
      }
    } catch (err: any) {
      setError(err.message || 'Communication error with main process.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open title="Post Opening Balance" maxWidth={520} onClose={() => { if (!submitting) onClose(); }}>
      <div className="sv-master-form">
        <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
          Customer: <strong>{customerName}</strong>
        </p>

        {error && <div className="sv-field-error" role="alert" style={{ marginBottom: '1rem' }}>{error}</div>}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label className="form-label" htmlFor="ob-date">Opening Date</label>
            <Input
              id="ob-date"
              type="date"
              className="form-input"
              value={openingDate}
              onChange={e => setOpeningDate(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="sv-master-filters">
            <div>
              <label className="form-label" htmlFor="ob-amount">Amount (Rs)</label>
              <Input
                id="ob-amount"
                type="number"
                step="0.01"
                min="0.01"
                className="form-input"
                placeholder="0.00"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                disabled={submitting}
                required
              />
            </div>

            <div>
              <label className="form-label" htmlFor="ob-type">Balance Type</label>
              <Select
                id="ob-type"
                className="form-input"
                value={balanceType}
                onChange={e => setBalanceType(e.target.value as CustomerOpeningBalanceType)}
                disabled={submitting}
                required
              >
                <option value="RECEIVABLE">Receivable (Debit)</option>
                <option value="ADVANCE">Advance (Credit)</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="form-label" htmlFor="ob-ref">Reference Number</label>
            <Input
              id="ob-ref"
              type="text"
              className="form-input"
              placeholder="e.g. OB-2026-01"
              value={referenceNumber}
              onChange={e => setReferenceNumber(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div>
            <label className="form-label" htmlFor="ob-notes">Notes</label>
            <Textarea
              id="ob-notes"
              className="form-input"
              rows={2}
              placeholder="Optional notes"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="sv-master-footer">
            <Button type="button"  onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Posting...' : 'Post Balance'}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
