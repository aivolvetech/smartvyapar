import { formatWeight, formatTotalWeight } from '../../../shared/models/weight';
import { buildHsnGstSummary } from '../../../shared/models/freight';
import type { PurchaseInvoiceLine } from '../../../shared/models/supplier-purchase';
import { useEffect, useRef, useState } from 'react';
import { Edit2, Printer, Send, XCircle } from 'lucide-react';
import PurchaseCancelDialog from './PurchaseCancelDialog';
import PurchaseSummary from './PurchaseSummary';
import {
  ActivityTimeline,
  BackToListButton,
  Button,
  ErrorState,
  LoadingState,
  SummaryGrid, SummaryCard, HsnGstSummaryCard,
  PageLayout,
  PageSection,
  RecordDetailsCard,
  RecordHeader,
  TransactionLayout,
  formatDateDisplay,
  formatDateTimeDisplay,
  formatINR,
} from '../ui';
import { useEscapeLayer } from '../../utils/escapeNavigation';

export default function PurchaseView({
  purchaseId,
  onBack,
  onEdit,
  onOpenSupplier,
  canPost = true,
  canCancel = true,
  canPrint = true,
}: {
  purchaseId: string;
  onBack: () => void;
  onEdit?: () => void;
  canPost?: boolean;
  canCancel?: boolean;
  canPrint?: boolean;
  onOpenSupplier?: (supplierId: string) => void;
}) {
  const [detail, setDetail] = useState<any>(null);
  const [error, setError] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [printError, setPrintError] = useState('');
  const printable = useRef<HTMLDivElement>(null);

  const load = async () => {
    const res = await (window as any).smartVyapar.getPurchaseById(purchaseId);
    if (res.success) setDetail(res.data);
    else setError(res.error || 'Purchase not found.');
  };

  useEffect(() => {
    void load();
  }, [purchaseId]);

  useEscapeLayer('detail', Boolean(detail && !cancelOpen), onBack);

  const post = async () => {
    const res = await (window as any).smartVyapar.postPurchase(purchaseId);
    if (!res.success) setError(res.error || 'Submission failed.');
    else setDetail(res.data);
  };

  const cancel = async (reason: string) => {
    const res = await (window as any).smartVyapar.cancelPurchase(purchaseId, reason);
    if (!res.success) setError(res.error || 'Cancel failed.');
    else {
      setCancelOpen(false);
      setDetail(res.data);
    }
  };

  const print = async () => {
    if (!printable.current) return;
    setPrintError('');
    const documentClone = printable.current.cloneNode(true) as HTMLDivElement;
    documentClone.querySelectorAll('[data-print-exclude], button').forEach((node) => node.remove());
    try {
      const response = await window.smartVyapar.printWindow({ html: documentClone.innerHTML });
      if (!response.success) setPrintError(response.error || 'Printing failed.');
    } catch (failure) {
      setPrintError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  if (error) return <><BackToListButton label="Back to Purchases" onClick={onBack}/>
    <ErrorState message={error} onRetry={()=>{setError('');void load();}} /></>;
  if (!detail) return <LoadingState message="Loading purchase details…" />;

  const p = detail.invoice;
  const lines:PurchaseInvoiceLine[] = detail.lines;
  const weight = formatTotalWeight(lines);
  const missing = lines.filter(l=>!l.weight).length;
  const fromMaster = p.status!=='DRAFT' && lines.some(l=>l.weightFromMaster);
  const hsnRows=buildHsnGstSummary({lines:lines.map(l=>({
    hsnSac:l.hsnSacCodeSnapshot || '',gstRate:l.taxRateSnapshot ?? 0,taxableAmount:l.taxableAmount,
    cgstAmount:l.cgstAmount,sgstAmount:l.sgstAmount,igstAmount:l.igstAmount,cessAmount:l.cessAmount
  }))});
  const timeline = [
    ...(p.createdAt
      ? [{
          id: 'created',
          action: 'Purchase Draft Created',
          status: 'DRAFT',
          timestamp: p.createdAt,
          reference: p.purchaseNumber,
          tone: 'info' as const,
        }]
      : []),
    ...(p.postedAt
      ? [{
          id: 'posted',
          action: 'Purchase Submitted to Stock & Ledger',
          status: 'POSTED',
          timestamp: p.postedAt,
          reference: p.supplierInvoiceNumber || p.purchaseNumber,
          tone: 'success' as const,
        }]
      : []),
    ...(p.cancelledAt
      ? [{
          id: 'cancelled',
          action: 'Purchase Cancelled',
          status: 'CANCELLED',
          timestamp: p.cancelledAt,
          description: p.cancellationReason || undefined,
          tone: 'danger' as const,
        }]
      : []),
  ];

  return (
    <PageLayout>
      <div ref={printable} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <RecordHeader
          title={p.purchaseNumber || 'Draft Purchase'}
          subtitle={`${detail.supplier.name} · Invoice Date: ${formatDateDisplay(p.invoiceDate)}`}
          status={p.status}
          actions={
            <div data-print-exclude style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <BackToListButton label="Back to Purchases" onClick={onBack} />
              {canPrint && <Button onClick={() => void print()}>
                <Printer size={14} /> Print Invoice
              </Button>}
              {p.status === 'DRAFT' && onEdit && (
                <Button onClick={onEdit}>
                  <Edit2 size={14} /> Edit Draft
                </Button>
              )}
              {p.status === 'DRAFT' && canPost && (
                <Button variant="primary" onClick={post}>
                  <Send size={14} /> Submit Purchase
                </Button>
              )}
              {p.status === 'POSTED' && canCancel && (
                <Button variant="danger" onClick={() => setCancelOpen(true)}>
                  <XCircle size={14} /> Cancel Purchase
                </Button>
              )}
            </div>
          }
        />

        <div data-print-exclude>
          <SummaryGrid>
            <SummaryCard label="Supplier" value={detail.supplier.name} hint={detail.supplier.supplierCode}/>
            <SummaryCard label="Receiving Stock Location" value={p.stockLocationName || '—'} hint={p.branchName}/>
            <SummaryCard label="Total Weight" value={weight || '—'} hint={missing ? missing+' lines without weight' : lines.length+' purchase lines'}/>
            <SummaryCard label="Purchase Total" value={formatINR(p.grandTotal)} hint={p.supplierInvoiceNumber || p.purchaseNumber}/>
          </SummaryGrid>
        </div>
        {printError && <ErrorState message={printError} />}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
          <RecordDetailsCard
            title="Purchase & Supplier Details"
            items={[
              { label: 'Purchase Number', value: p.purchaseNumber || 'Draft' },
              { label: 'Branch', value: p.branchName || '—' },
              {
                label: 'Supplier',
                value: onOpenSupplier ? (
                  <button type="button" className="sv-link-btn" onClick={() => onOpenSupplier(detail.supplier.id)}>
                    {detail.supplier.name}
                  </button>
                ) : (
                  detail.supplier.name
                ),
              },
              { label: 'Supplier Code', value: detail.supplier.supplierCode || '—' },
              { label: 'Supplier Invoice No.', value: p.supplierInvoiceNumber || '—' },
              { label: 'Invoice Date', value: formatDateDisplay(p.invoiceDate) },
              { label: 'Receiving Stock Location', value: p.stockLocationName || '—' },
              { label: 'Due Date', value: formatDateDisplay(p.dueDate) },
            ]}
          />
          <RecordDetailsCard
            title="System & Audit Information"
            items={[
              { label: 'Created Date & Time', value: formatDateTimeDisplay(p.createdAt) },
              { label: 'Submission Date & Time', value: formatDateTimeDisplay(p.postedAt) },
              { label: 'Last Updated', value: formatDateTimeDisplay(p.updatedAt) },
              { label: 'Notes', value: p.notes || '—' },
              ...(p.cancellationReason ? [{ label: 'Cancellation Reason', value: p.cancellationReason }] : []),
            ]}
          />
        </div>

        <TransactionLayout
          main={
            <PageSection title="Purchase Line Items">
              {fromMaster && <p className="sv-section-sub">Weight estimated from the current Product Master for this older purchase.</p>}
              <div className="sv-table-wrap">
                <table className="sv-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th className="sv-num">Qty</th>
                      <th className="sv-num">Wt.</th>
                      <th className="sv-num">Unit Price</th>
                      <th className="sv-num">Discount</th>
                      <th className="sv-num">Taxable</th>
                      <th className="sv-num">Tax</th>
                      <th className="sv-num">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map(l => (
                      <tr key={l.id}>
                        <td>
                          <strong>{l.productNameSnapshot}</strong>
                          <div style={{ fontSize: 12, color: 'var(--sv-text-secondary)' }}>{l.productCodeSnapshot}{l.hsnSacCodeSnapshot && ' · HSN/SAC '+l.hsnSacCodeSnapshot}</div>
                          {l.inventoryTransactionId && <details data-print-exclude style={{fontSize:11,color:'var(--sv-text-secondary)'}}>
                            <summary style={{cursor:'pointer'}}>Inventory reference</summary>
                            <code style={{overflowWrap:'anywhere'}}>{l.inventoryTransactionId}</code>
                          </details>}
                        </td>
                        <td className="sv-num">{l.transactionQuantity ?? l.quantity} {l.unitNameSnapshot}</td>
                        <td className="sv-num" style={{whiteSpace:'nowrap',fontWeight:600,color:'#17509b'}}>{formatWeight(l)}</td>
                        <td className="sv-num">{formatINR(l.unitPrice)}</td>
                        <td className="sv-num">{formatINR(l.discountAmount)}</td>
                        <td className="sv-num">{formatINR(l.taxableAmount)}</td>
                        <td className="sv-num">{formatINR((l.cgstAmount || 0) + (l.sgstAmount || 0) + (l.igstAmount || 0) + (l.cessAmount || 0))}</td>
                        <td className="sv-num" style={{ fontWeight: 600 }}>{formatINR(l.lineTotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </PageSection>
          }
          summary={<PurchaseSummary totals={p} weights={lines} />}
        />

        <HsnGstSummaryCard rows={hsnRows} note="Grouped by HSN/SAC and GST rate from purchase lines."/>
        <div data-print-exclude>
          <PageSection title="Purchase Activity Timeline">
            <ActivityTimeline items={timeline} />
          </PageSection>
        </div>
      </div>
      <PurchaseCancelDialog open={cancelOpen} onConfirm={cancel} onCancel={() => setCancelOpen(false)} />
    </PageLayout>
  );
}
