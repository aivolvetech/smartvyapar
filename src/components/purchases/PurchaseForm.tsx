import {Rules,useRules} from '../accounts/DistributorRules';
import {schemeLine} from '../../../shared/models/distributor';
import { useLocationProductStock } from '../ui/useLocationProductStock';
import { calculateLineWeight, type LineWeight } from '../../../shared/models/weight';
import { useEffect, useState } from 'react';
import { useTransactionLocations } from '../ui/useTransactionLocations';
import { SupplierListItem } from '../../../shared/models/supplier-purchase';
import PurchaseLineEditor from './PurchaseLineEditor';
import PurchasePostDialog from './PurchasePostDialog';
import PurchaseSummary from './PurchaseSummary';
import {
  Button,
  ErrorState,
  FormActionFooter,
  FormField,
  FormGrid,
  FormSection,
  Input,
  Select,
  Textarea,
  TransactionLayout,
} from '../ui';

export default function PurchaseForm({ purchaseId, onSaved, onCancel, canPost = true }: {
  purchaseId?: string; onSaved: (id: string) => void; onCancel: () => void; canPost?: boolean;
}) {
  const locationContext = useTransactionLocations('allowPurchaseReceipt');
  const [stockLocationId, setStockLocationId] = useState('');
  const selectedLocationId = stockLocationId || (purchaseId ? '' : locationContext.defaultId);
  const locationValid = locationContext.writable && locationContext.locations.some(l => l.id === selectedLocationId);
  const [suppliers, setSuppliers] = useState<SupplierListItem[]>([]);
  const schemes=useRules('scheme');
  const [supplierId, setSupplierId] = useState('');
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [invoiceDiscountType, setInvoiceDiscountType] = useState('NONE');
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState(0);
  const [savedLabels,setSavedLabels] = useState<Record<string,string>>({});
  const [lines, setLines] = useState<any[]>([]);
  const stock = useLocationProductStock(locationValid ? selectedLocationId : undefined, 'purchase', true, 0, Object.keys(savedLabels));
  const productsById = new Map(stock.products.map(p=>[p.id,p] as const));
  const [totals, setTotals] = useState<any>(null);
  const [error, setError] = useState('');
  const [postOpen, setPostOpen] = useState(false);
  const formValid = locationValid && Boolean(supplierId && invoiceDate && lines.length && lines.every(l => l.productId && Number.isFinite(l.quantity) && l.quantity > 0 && Number.isFinite(l.unitPrice) && l.unitPrice >= 0));

  const input = () => ({ supplierId, supplierInvoiceNumber, invoiceDate, dueDate, notes, invoiceDiscountType, invoiceDiscountValue, lines:lines.map(({unitNameSnapshot,...line})=>line), stockLocationId: selectedLocationId });

  useEffect(() => {
    (async () => {
      const sup = await (window as any).smartVyapar.getSuppliers({ page: 1, pageSize: 200, sortBy: 'name', sortDirection: 'ASC', isActive: true });
      if (sup.success) setSuppliers(sup.data.items);
      if (purchaseId) {
        const res = await (window as any).smartVyapar.getPurchaseById(purchaseId);
        if (res.success && res.data) {
          const p = res.data.invoice;
          setSupplierId(p.supplierId);
          setStockLocationId(p.stockLocationId || '');
          setSupplierInvoiceNumber(p.supplierInvoiceNumber || '');
          setInvoiceDate(p.invoiceDate);
          setDueDate(p.dueDate || '');
          setNotes(p.notes || '');
          setInvoiceDiscountType(p.invoiceDiscountType);
          setInvoiceDiscountValue(p.invoiceDiscountValue);
          // Display metadata stays outside the purchase payload.
          const labels:Record<string,string> = {};
          for (const line of res.data.lines) {
            labels[line.productId] = [line.productNameSnapshot,line.productCodeSnapshot]
              .filter(Boolean).join(' · ');
          }
          setSavedLabels(labels);
          setLines(res.data.lines.map((l: any) => ({ productId: l.productId, unitId:l.unitId, unitNameSnapshot:l.unitNameSnapshot, quantity: l.transactionQuantity ?? l.quantity, unitPrice: l.unitPrice, mrp: l.mrp, discountType: l.discountType, discountValue: l.discountValue, taxRateId: l.taxRateId })));

        }
      }
    })();
  }, [purchaseId]);

  const calculationKey=JSON.stringify(input());
  const [quoteKey,setQuoteKey]=useState('');
  const [quoteError,setQuoteError]=useState('');
  useEffect(() => {
    setQuoteError('');
    if (!supplierId || !locationValid || !lines.length) return;
    let active=true;
    const timer=setTimeout(async()=>{
      try {
        const request=input();
        // Reference uniqueness is checked on save with the actual draft ID.
        const res=await (window as any).smartVyapar.calculatePurchase(purchaseId ? {...request,supplierInvoiceNumber:undefined} : request);
        if(!active) return;
        if(!res.success) throw Error(res.error || 'Could not calculate purchase.');
        setTotals(res.data);
        setQuoteKey(calculationKey);
      } catch(err) {
        if(active) setQuoteError(err instanceof Error ? err.message : 'Could not calculate purchase.');
      }
    },200);
    return ()=>{ active=false; clearTimeout(timer); };
  },[calculationKey,locationValid,purchaseId]);
  const currentTotals=quoteKey===calculationKey && !quoteError ? totals : null;
  const weights:LineWeight[]=lines.map((line,index)=>{
    const calculated=currentTotals?.lines?.[index];
    if(calculated) return calculated;
    const product=productsById.get(line.productId);
    return product && !line.unitId ? calculateLineWeight(product,line.quantity) : {};
  });

  const save = async () => {
    setError('');
    if (!formValid) { setError('Select a receiving location, supplier, invoice date and valid product lines.'); return; }
    const res = purchaseId
      ? await (window as any).smartVyapar.updatePurchaseDraft(purchaseId, input())
      : await (window as any).smartVyapar.createPurchaseDraft(input());
    if (!res.success) { setError(res.error || 'Purchase save failed.'); return; }
    onSaved(res.data.invoice.id);
  };

  const post = async () => {
    setPostOpen(false);
    if (!formValid) { setError('Select a receiving location, supplier, invoice date and valid product lines.'); return; }
    const id = purchaseId;
    if (!id) {
      const res = await (window as any).smartVyapar.createPurchaseDraft(input());
      if (!res.success) { setError(res.error || 'Purchase save failed.'); return; }
      const posted = await (window as any).smartVyapar.postPurchase(res.data.invoice.id);
      if (!posted.success) { setError(posted.error || 'Submission failed.'); return; }
      onSaved(posted.data.invoice.id);
      return;
    }
    const saveRes = await (window as any).smartVyapar.updatePurchaseDraft(id, input());
    if (!saveRes.success) { setError(saveRes.error || 'Purchase save failed.'); return; }
    const posted = await (window as any).smartVyapar.postPurchase(id);
    if (!posted.success) { setError(posted.error || 'Submission failed.'); return; }
    onSaved(posted.data.invoice.id);
  };

  return (
    <TransactionLayout
      main={
        <>
          <FormSection title={purchaseId ? 'Edit Purchase Draft' : 'Create Purchase'}>
            {error && <ErrorState message={error} />}
            {locationContext.error && <ErrorState message={locationContext.error} />}
            <FormGrid columns={3}>
              <FormField label="Receiving Stock Location" required>
                <Select required value={selectedLocationId} disabled={locationContext.loading || !locationContext.writable} onChange={e => setStockLocationId(e.target.value)}>
                  <option value="">Select receiving location</option>
                  {locationContext.locations.map(l => <option key={l.id} value={l.id}>{l.name} ({l.code})</option>)}
                </Select>
              </FormField>
              <FormField label="Supplier" required>
                <Select required value={supplierId} onChange={e => setSupplierId(e.target.value)}>
                  <option value="">Select supplier</option>
                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.supplierCode} - {s.name}</option>)}
                </Select>
              </FormField>
              <FormField label="Supplier Invoice">
                <Input value={supplierInvoiceNumber} onChange={e => setSupplierInvoiceNumber(e.target.value)} />
              </FormField>
              <FormField label="Invoice Date" required>
                <Input required type="date" value={invoiceDate} onChange={e => setInvoiceDate(e.target.value)} />
              </FormField>
              <FormField label="Due Date">
                <Input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
              </FormField>
              <FormField label="Invoice Discount">
                <Select value={invoiceDiscountType} onChange={e => setInvoiceDiscountType(e.target.value)}>
                  <option value="NONE">NONE</option>
                  <option value="PERCENT">PERCENT</option>
                  <option value="AMOUNT">AMOUNT</option>
                </Select>
              </FormField>
              <FormField label="Discount Value">
                <Input type="number" min="0" step="0.01" value={invoiceDiscountValue} onChange={e => setInvoiceDiscountValue(Number(e.target.value))} />
              </FormField>
            </FormGrid>
            <div style={{ marginTop: 14 }}>
              <FormField label="Notes">
                <Textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
              </FormField>
            </div>
          </FormSection>
          {quoteError && <ErrorState message={quoteError}/>}
          <Rules state={schemes} options={suppliers.map(s=>({id:s.id,label:s.supplierCode+' · '+s.name}))}/>
          {schemes.data?.rules.some(r=>r.target===supplierId)&&<Button type="button" variant="secondary" onClick={()=>{
            const proposed=lines.map(l=>schemeLine(l,schemes.data?.rules??[],supplierId,invoiceDate));
            const changed=proposed.flatMap((l,i)=>l===lines[i]?[]:['Line '+(i+1)+' · Qty '+lines[i].quantity+' → '+l.quantity+' · Discount ₹'+l.discountValue]);
            if(!changed.length){window.alert('No eligible lines. Existing discounts are kept.');return}
            if(window.confirm(['Apply supplier scheme? Enter paid quantity before applying. Review before posting.',...changed].join('\n')))setLines(proposed);
          }}>Apply supplier scheme</Button>}
          <PurchaseLineEditor stock={stock} weights={weights} savedLabels={savedLabels} lines={lines} setLines={setLines} stockLocationId={locationValid ? selectedLocationId : undefined} />
          <div className="sv-card">
            <FormActionFooter
              left={<Button variant="outline" onClick={onCancel}>Cancel</Button>}
            >
              <Button variant="secondary" disabled={!formValid} onClick={save}>Save Draft</Button>
              {canPost && <Button variant="primary" disabled={!formValid} onClick={() => setPostOpen(true)}>Submit Purchase</Button>}
            </FormActionFooter>
          </div>
          <PurchasePostDialog open={postOpen} onConfirm={post} onCancel={() => setPostOpen(false)} />
        </>
      }
      summary={<PurchaseSummary totals={currentTotals} weights={weights} />}
    />
  );
}
