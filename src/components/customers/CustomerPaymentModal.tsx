import { useState, useEffect } from 'react';
import UPIQRCode from '../pos/UPIQRCode';

export type PaymentTabMode = 'DUE' | 'ADVANCE';

interface CustomerSummary {
  id: string;
  name: string;
  customerCode: string;
  phone?: string | null;
  outstanding: number;
}

interface Props {
  customer: CustomerSummary;
  initialMode: PaymentTabMode;
  onClose: () => void;
  onSuccess: () => void;
}

export default function CustomerPaymentModal({
  customer,
  initialMode,
  onClose,
  onSuccess,
}: Props) {
  const [activeTab, setActiveTab] = useState<PaymentTabMode>(initialMode);
  const [loadingShop, setLoadingShop] = useState(true);
  const [shop, setShop] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Pending Invoices for Due Payment
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [pendingInvoices, setPendingInvoices] = useState<any[]>([]);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>('');

  // Form inputs
  const [amount, setAmount] = useState<number>(0);
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [upiConfirmed, setUpiConfirmed] = useState(false);

  // Load shop settings
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await (window as any).smartVyapar.getShop();
        if (res.success && active) {
          setShop(res.data);
        }
      } catch (err: any) {
        console.error('Failed to load shop settings', err);
      } finally {
        if (active) setLoadingShop(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Fetch pending sales invoices if in DUE mode
  useEffect(() => {
    if (activeTab !== 'DUE') return;
    let active = true;
    setLoadingInvoices(true);
    (async () => {
      try {
        const res = await (window as any).smartVyapar.getSalesHistory({
          customerId: customer.id,
          status: 'POSTED',
          pageSize: 100,
        });
        if (res.success && active) {
          const unpaid = (res.data.items || []).filter((inv: any) => inv.outstandingAmount > 0.001);
          setPendingInvoices(unpaid);
          if (unpaid.length > 0) {
            setSelectedInvoiceId(unpaid[0].id);
            setAmount(unpaid[0].outstandingAmount);
          } else {
            setSelectedInvoiceId('');
            setAmount(customer.outstanding > 0 ? customer.outstanding : 0);
          }
        }
      } catch (err: any) {
        if (active) setError(err.message || 'Failed to retrieve pending invoices.');
      } finally {
        if (active) setLoadingInvoices(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [activeTab, customer.id, customer.outstanding]);

  // When switching tabs, reset relevant states
  const handleTabChange = (tab: PaymentTabMode) => {
    setActiveTab(tab);
    setError('');
    setSuccessMsg('');
    setUpiConfirmed(false);
    setReferenceNumber('');
    setNotes('');

    if (tab === 'DUE') {
      if (pendingInvoices.length > 0) {
        setSelectedInvoiceId(pendingInvoices[0].id);
        setAmount(pendingInvoices[0].outstandingAmount);
      } else {
        setSelectedInvoiceId('');
        setAmount(customer.outstanding > 0 ? customer.outstanding : 0);
      }
    } else {
      setSelectedInvoiceId('');
      setAmount(1000); // Friendly default advance
    }
  };

  const handleInvoiceSelect = (inv: any) => {
    setSelectedInvoiceId(inv.id);
    setAmount(inv.outstandingAmount);
    setError('');
  };

  // UPI QR Code URI Generator
  const isUpi = paymentMode === 'UPI';
  const hasMerchantUpi = !!shop?.merchantUpiId;
  const generateUpiUri = () => {
    if (!shop?.merchantUpiId || amount <= 0) return '';
    const pa = encodeURIComponent(shop.merchantUpiId);
    const pn = encodeURIComponent(shop.name || 'Smart Vyapar Shop');
    const am = amount.toFixed(2);
    const tr = selectedInvoiceId || `CUST-${customer.id.substring(0, 8)}`;
    const tn = encodeURIComponent(
      activeTab === 'DUE'
        ? `Due Pay ${customer.name}`
        : `Advance Pay ${customer.name}`
    );
    return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=INR&tr=${tr}&tn=${tn}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (amount <= 0 || isNaN(amount)) {
      setError('Amount must be greater than zero.');
      return;
    }

    if (isUpi) {
      if (!hasMerchantUpi) {
        setError('Merchant UPI ID is not configured in Shop Settings. Please set UPI ID or choose Cash/Card/Bank.');
        return;
      }
      if (!upiConfirmed) {
        setError('Please verify and confirm that UPI payment was received.');
        return;
      }
    }

    setSaving(true);
    try {
      if (activeTab === 'DUE' && selectedInvoiceId) {
        // Record payment against specific invoice
        const selectedInv = pendingInvoices.find(i => i.id === selectedInvoiceId);
        if (selectedInv && amount > selectedInv.outstandingAmount + 0.001) {
          setError(`Amount cannot exceed the invoice outstanding balance of Rs ${selectedInv.outstandingAmount.toFixed(2)}.`);
          setSaving(false);
          return;
        }

        const payload: any = {
          invoiceId: selectedInvoiceId,
          paymentMode,
          amount,
          referenceNumber: referenceNumber.trim() || null,
        };
        if (isUpi) {
          payload.paymentContext = {
            upiConfirmed: true,
            confirmedUpiAmount: amount,
          };
        }

        const res = await (window as any).smartVyapar.receiveCustomerPayment(payload);
        if (res.success) {
          setSuccessMsg(`Due payment of Rs ${amount.toFixed(2)} recorded successfully!`);
          setTimeout(() => {
            onSuccess();
          }, 900);
        } else {
          setError(res.error || 'Failed to record invoice payment.');
        }
      } else {
        // Record direct ledger payment (Advance or Account Due)
        const payload: any = {
          customerId: customer.id,
          amount,
          paymentMode,
          referenceNumber: referenceNumber.trim() || null,
          notes: notes.trim() || null,
          isAdvance: activeTab === 'ADVANCE',
        };
        if (isUpi) {
          payload.paymentContext = {
            upiConfirmed: true,
            confirmedUpiAmount: amount,
          };
        }

        const res = await (window as any).smartVyapar.recordCustomerPayment(payload);
        if (res.success) {
          setSuccessMsg(
            activeTab === 'ADVANCE'
              ? `Advance deposit of Rs ${amount.toFixed(2)} added to customer account!`
              : `Account payment of Rs ${amount.toFixed(2)} recorded successfully!`
          );
          setTimeout(() => {
            onSuccess();
          }, 900);
        } else {
          setError(res.error || 'Failed to record payment in ledger.');
        }
      }
    } catch (err: any) {
      setError(err.message || 'Error occurred while saving payment.');
    } finally {
      setSaving(false);
    }
  };

  const isDuePositive = customer.outstanding > 0.001;
  const isAdvanceBalance = customer.outstanding < -0.001;

  return (
    <div className="modal-backdrop" style={{ zIndex: 9999 }}>
      <div
        className="modal-content card-surface"
        style={{
          maxWidth: '580px',
          width: '95%',
          maxHeight: '90vh',
          overflowY: 'auto',
          borderRadius: '12px',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.3), 0 10px 10px -5px rgba(0, 0, 0, 0.2)',
          border: '1px solid var(--border-color)',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            borderBottom: '1px solid var(--border-color)',
            paddingBottom: '0.85rem',
            marginBottom: '1rem',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.25rem', color: 'var(--text-primary)' }}>
                {customer.name}
              </h3>
              <span className="info-key" style={{ fontSize: '0.8rem' }}>
                ({customer.customerCode})
              </span>
            </div>
            {customer.phone && (
              <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                📞 {customer.phone}
              </span>
            )}
          </div>

          <div style={{ textAlign: 'right' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block' }}>
              Current Status
            </span>
            <span
              style={{
                fontWeight: 700,
                fontSize: '0.95rem',
                color: isDuePositive ? '#ef4444' : isAdvanceBalance ? '#3b82f6' : 'var(--text-secondary)',
              }}
            >
              {isDuePositive
                ? `Due: Rs ${customer.outstanding.toFixed(2)}`
                : isAdvanceBalance
                ? `Adv: Rs ${Math.abs(customer.outstanding).toFixed(2)}`
                : 'Rs 0.00 (Cleared)'}
            </span>
          </div>
        </div>

        {/* Tab Selection */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '0.5rem',
            marginBottom: '1rem',
            background: 'var(--bg-app)',
            padding: '4px',
            borderRadius: '8px',
          }}
        >
          <button
            type="button"
            className="app-btn"
            onClick={() => handleTabChange('DUE')}
            style={{
              background: activeTab === 'DUE' ? '#10b981' : 'transparent',
              color: activeTab === 'DUE' ? '#ffffff' : 'var(--text-primary)',
              border: 'none',
              fontWeight: 600,
              padding: '0.5rem',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <span>💰</span> Due Payment (बकाया)
          </button>
          <button
            type="button"
            className="app-btn"
            onClick={() => handleTabChange('ADVANCE')}
            style={{
              background: activeTab === 'ADVANCE' ? '#3b82f6' : 'transparent',
              color: activeTab === 'ADVANCE' ? '#ffffff' : 'var(--text-primary)',
              border: 'none',
              fontWeight: 600,
              padding: '0.5rem',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <span>📥</span> Advance Payment (अग्रिम)
          </button>
        </div>

        {error && <div className="inline-error" style={{ marginBottom: '0.75rem' }}>{error}</div>}
        {successMsg && (
          <div
            style={{
              background: 'rgba(16, 185, 129, 0.15)',
              color: '#10b981',
              padding: '0.75rem',
              borderRadius: '6px',
              marginBottom: '0.75rem',
              fontWeight: 600,
              textAlign: 'center',
            }}
          >
            ✓ {successMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {/* TAB 1: DUE PAYMENT SPECIFICS */}
          {activeTab === 'DUE' && (
            <div>
              {loadingInvoices ? (
                <div style={{ padding: '0.5rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                  Checking unpaid invoices...
                </div>
              ) : pendingInvoices.length > 0 ? (
                <div style={{ marginBottom: '0.5rem' }}>
                  <label className="form-label" style={{ marginBottom: '0.3rem' }}>
                    Select Unpaid Bill to Clear:
                  </label>
                  <div
                    style={{
                      maxHeight: '130px',
                      overflowY: 'auto',
                      border: '1px solid var(--border-color)',
                      borderRadius: '6px',
                      background: 'var(--bg-app)',
                    }}
                  >
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                      <thead>
                        <tr style={{ background: 'var(--card-bg)', borderBottom: '1px solid var(--border-color)', textAlign: 'left' }}>
                          <th style={{ padding: '4px 8px' }}>Bill No</th>
                          <th style={{ padding: '4px 8px' }}>Date</th>
                          <th style={{ padding: '4px 8px', textAlign: 'right' }}>Total</th>
                          <th style={{ padding: '4px 8px', textAlign: 'right' }}>Due</th>
                          <th style={{ padding: '4px 8px', textAlign: 'center' }}>Select</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingInvoices.map(inv => {
                          const isSel = selectedInvoiceId === inv.id;
                          return (
                            <tr
                              key={inv.id}
                              onClick={() => handleInvoiceSelect(inv)}
                              style={{
                                cursor: 'pointer',
                                background: isSel ? 'rgba(16, 185, 129, 0.12)' : 'transparent',
                                borderBottom: '1px solid var(--border-color)',
                              }}
                            >
                              <td style={{ padding: '4px 8px', fontWeight: 600 }}>{inv.invoiceNumber}</td>
                              <td style={{ padding: '4px 8px', color: 'var(--text-secondary)' }}>{inv.invoiceDate}</td>
                              <td style={{ padding: '4px 8px', textAlign: 'right' }}>Rs {inv.grandTotal.toFixed(2)}</td>
                              <td style={{ padding: '4px 8px', textAlign: 'right', color: '#ef4444', fontWeight: 600 }}>
                                Rs {inv.outstandingAmount.toFixed(2)}
                              </td>
                              <td style={{ padding: '4px 8px', textAlign: 'center' }}>
                                <input
                                  type="radio"
                                  name="selInv"
                                  checked={isSel}
                                  onChange={() => handleInvoiceSelect(inv)}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    background: 'var(--bg-app)',
                    padding: '0.6rem 0.8rem',
                    borderRadius: '6px',
                    fontSize: '0.85rem',
                    color: 'var(--text-secondary)',
                    marginBottom: '0.5rem',
                  }}
                >
                  ℹ️ No bill-specific pending invoices found. Payment will be credited directly towards customer's account/opening due.
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ADVANCE PAYMENT SPECIFICS */}
          {activeTab === 'ADVANCE' && (
            <div
              style={{
                background: 'rgba(59, 130, 246, 0.08)',
                padding: '0.65rem 0.85rem',
                borderRadius: '6px',
                borderLeft: '3px solid #3b82f6',
                fontSize: '0.85rem',
                color: 'var(--text-primary)',
              }}
            >
              📥 <strong>Advance Deposit:</strong> Customer ka advance balance credit hoga. Ye amount future purchases aur bills me adjust kiya ja sakega.
            </div>
          )}

          {/* Amount input & Quick Chips */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="form-label" htmlFor="pay-amt">
                {activeTab === 'DUE' ? 'Payment Amount (₹) *' : 'Advance Amount (₹) *'}
              </label>
              <div style={{ display: 'flex', gap: '4px' }}>
                {activeTab === 'ADVANCE' && (
                  <>
                    {[500, 1000, 2000, 5000].map(val => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setAmount(val)}
                        style={{
                          background: 'var(--bg-app)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '4px',
                          padding: '2px 6px',
                          fontSize: '0.75rem',
                          cursor: 'pointer',
                        }}
                      >
                        +{val}
                      </button>
                    ))}
                  </>
                )}
              </div>
            </div>
            <input
              id="pay-amt"
              type="number"
              step="0.01"
              min="0.01"
              className="form-input"
              style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)' }}
              value={amount || ''}
              onChange={e => setAmount(parseFloat(e.target.value) || 0)}
              required
            />
          </div>

          {/* Payment Mode Selector */}
          <div>
            <label className="form-label">Payment Mode</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.5rem' }}>
              {(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'] as const).map(mode => {
                const isSelected = paymentMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setPaymentMode(mode);
                      setUpiConfirmed(false);
                    }}
                    style={{
                      padding: '0.5rem 0.25rem',
                      borderRadius: '6px',
                      border: isSelected ? '2px solid var(--accent-color)' : '1px solid var(--border-color)',
                      background: isSelected ? 'rgba(124, 58, 237, 0.12)' : 'var(--bg-app)',
                      color: isSelected ? 'var(--accent-color)' : 'var(--text-primary)',
                      fontWeight: isSelected ? 700 : 500,
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                      textAlign: 'center',
                    }}
                  >
                    {mode === 'CASH' && '💵 Cash'}
                    {mode === 'UPI' && '📱 UPI / QR'}
                    {mode === 'CARD' && '💳 Card'}
                    {mode === 'BANK_TRANSFER' && '🏦 Bank Transfer'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* UPI QR Display when UPI selected */}
          {isUpi && (
            <div
              style={{
                background: 'var(--bg-app)',
                padding: '0.75rem',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                textAlign: 'center',
              }}
            >
              {hasMerchantUpi ? (
                <>
                  <div style={{ marginBottom: '0.5rem' }}>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Scan QR to Pay:</span>
                    <strong style={{ display: 'block', fontSize: '1.1rem', color: '#10b981' }}>
                      ₹{amount.toFixed(2)}
                    </strong>
                  </div>
                  <div style={{ background: '#ffffff', padding: '8px', display: 'inline-block', borderRadius: '6px' }}>
                    <UPIQRCode value={generateUpiUri()} size={150} />
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    UPI ID: <strong>{shop?.merchantUpiId}</strong>
                  </div>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.4rem',
                      marginTop: '0.65rem',
                      cursor: 'pointer',
                      fontSize: '0.85rem',
                      color: upiConfirmed ? '#10b981' : 'var(--text-primary)',
                      fontWeight: 600,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={upiConfirmed}
                      onChange={e => setUpiConfirmed(e.target.checked)}
                    />
                    I confirm payment of ₹{amount.toFixed(2)} received in Shop UPI
                  </label>
                </>
              ) : (
                <div style={{ color: '#ef4444', fontSize: '0.85rem', padding: '0.5rem' }}>
                  ⚠️ Shop UPI ID is not configured. Go to <strong>Shop Settings</strong> to enter Merchant UPI ID.
                </div>
              )}
            </div>
          )}

          {/* Reference & Notes */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
            <div>
              <label className="form-label" htmlFor="ref-num">
                Ref / Txn No
              </label>
              <input
                id="ref-num"
                type="text"
                className="form-input"
                placeholder={isUpi ? 'UPI UTR / Txn ID' : paymentMode === 'CARD' ? 'Card Auth Code' : 'Ref / Cheque No'}
                value={referenceNumber}
                onChange={e => setReferenceNumber(e.target.value)}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="pay-notes">
                Notes
              </label>
              <input
                id="pay-notes"
                type="text"
                className="form-input"
                placeholder={activeTab === 'ADVANCE' ? 'Advance deposit' : 'Due clearance notes'}
                value={notes}
                onChange={e => setNotes(e.target.value)}
              />
            </div>
          </div>

          {/* Action buttons */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '0.65rem',
              borderTop: '1px solid var(--border-color)',
              paddingTop: '0.85rem',
              marginTop: '0.5rem',
            }}
          >
            <button
              type="button"
              className="app-btn"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="app-btn btn-primary"
              disabled={saving || amount <= 0 || (isUpi && (!hasMerchantUpi || !upiConfirmed))}
              style={{
                background: activeTab === 'DUE' ? '#10b981' : '#3b82f6',
                borderColor: activeTab === 'DUE' ? '#10b981' : '#3b82f6',
                color: '#ffffff',
                fontWeight: 600,
                minWidth: '150px',
              }}
            >
              {saving
                ? 'Recording...'
                : activeTab === 'DUE'
                ? `Record Due Payment (₹${amount.toFixed(2)})`
                : `Record Advance (₹${amount.toFixed(2)})`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
