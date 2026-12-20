import { useWorkspaceAccess } from '../../navigation/workspaceAccess';
import { useEffect, useState } from 'react';
import { CustomerDetail, CustomerRelatedKind } from '../../../shared/models/customer';
import { Wallet, CreditCard, CalendarDays, UserRound, Contact, FileCheck, BriefcaseBusiness, MapPin, Building2, Truck, Pencil, NotebookPen } from 'lucide-react';
import CustomerRelatedList from './CustomerRelatedList';
import CustomerLedgerList from './CustomerLedgerList';
import CustomerOpeningBalanceDialog from './CustomerOpeningBalanceDialog';
import CustomerPaymentModal from './CustomerPaymentModal';
import type { PaymentTabMode } from './CustomerPaymentModal';
import { BackToListButton, Button, Toast, RecordHeader, RecordDetailsCard, SummaryGrid, SummaryCard, PageLayout, PageSection, Tabs, ActivityTimeline, formatINR } from '../ui';
import { useEscapeLayer } from '../../utils/escapeNavigation';

interface ViewProps {
  customerId: string;
  relatedKinds?:CustomerRelatedKind[];
  onBack: () => void;
  onEdit: () => void;
}

export default function CustomerView({ customerId, onBack, onEdit,relatedKinds=[] }: ViewProps) {
  const can = useWorkspaceAccess();
  const [tab,setTab]=useState<'profile'|'ledger'|'pricing'|CustomerRelatedKind>('profile');
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [error, setError] = useState('');
  const [showObDialog, setShowObDialog] = useState(false);
  const [hasOpeningBalance, setHasOpeningBalance] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const [paymentMode, setPaymentMode] = useState<PaymentTabMode>();
  const [paymentMessage, setPaymentMessage] = useState('');

  useEscapeLayer('detail', !showObDialog && !paymentMode, onBack);

  const loadCustomer = async () => {
    setError('');
    try {
      const res = await (window as any).smartVyapar.getCustomerById(customerId);
      if (res.success) {
        setDetail(res.data);
        
        // Check if opening balance already exists in the ledger
        const ledgerRes = await (window as any).smartVyapar.getCustomerLedger(customerId, { page: 1, pageSize: 50 });
        if (ledgerRes.success) {
          const hasOb = ledgerRes.data.hasOpeningBalance ?? (ledgerRes.data.items || []).some((e: {entryType:string}) => e.entryType === 'OPENING_BALANCE');
          setHasOpeningBalance(hasOb);
        }
      } else {
        setError(res.error || 'Customer not found.');
      }
    } catch (err: any) {
      setError(err.message || 'Error communicating with main process.');
    }
  };

  useEffect(() => {
    loadCustomer();
  }, [customerId, refreshKey]);

  if (error) return <div className="inline-error">{error}</div>;
  if (!detail) return <div className="card-surface">Loading customer details...</div>;

  const { customer, priceBookName, outstandingSummary } = detail;

  const showPostObButton = !customer.isWalkIn && !hasOpeningBalance;

  return (
    <PageLayout className="sv-record-compact">
      <div className="sv-record-navigation"><div><span className="sv-page-desc">Masters / Customers / Profile</span><h1 className="sv-page-title">Customer 360</h1></div><BackToListButton label="Back to Customers" onClick={onBack}/></div>
      <RecordHeader avatar={customer.name.trim().split(/\s+/).slice(0,2).map(w=>w.charAt(0).toUpperCase()).join("")||"C"} title={customer.name} subtitle={[customer.customerCode,customer.customerType,customer.city,customer.state].filter(Boolean).join(' · ')} status={customer.isActive?'Active':'Inactive'} statusTone={customer.isActive?'success':'neutral'} actions={<>
        <Button variant="primary" disabled={!can('customers.editDraft')} onClick={onEdit}><Pencil size={15}/> Edit Profile</Button>
        {can('customers.post')&&showPostObButton&&<Button onClick={()=>setShowObDialog(true)}>Post Opening Balance</Button>}
        {can('customers.post')&&!customer.isWalkIn&&customer.isActive&&<Button onClick={()=>setPaymentMode('ADVANCE')}>Advance</Button>}
        {can('customers.post')&&!customer.isWalkIn&&customer.isActive&&outstandingSummary.outstanding>0.001&&<Button onClick={()=>setPaymentMode('DUE')}>Receive Payment</Button>}
      </>}/>
      <SummaryGrid>
        <SummaryCard label="Current Outstanding" value={formatINR(Math.abs(outstandingSummary.outstanding))} hint={outstandingSummary.outstanding<0?'Advance':outstandingSummary.outstanding>0.001?'Receivable':'Settled'} icon={<Wallet size={18}/>}/>
        <SummaryCard label="Credit Limit" value={customer.creditLimit?formatINR(customer.creditLimit):'No limit'} icon={<CreditCard size={18}/>}/>
        <SummaryCard label="Payment Terms" value={customer.paymentTermsDays?customer.paymentTermsDays+' days':'Immediate'} icon={<CalendarDays size={18}/>}/>
      </SummaryGrid>
      <PageSection className="sv-record-tab-strip"><Tabs items={[{key:'profile',label:'Profile'},...relatedKinds.map(key=>({key,label:({orders:'Orders',invoices:'Invoices',returns:'Returns',credit:'Credit Notes',debit:'Debit Notes',payments:'Payments'} as const)[key]})),{key:'ledger',label:'Ledger'},{key:'pricing',label:'Price Book'}]} active={tab} onChange={setTab}/></PageSection>
      {tab==='profile'&&<>
        <div className="sv-record-grid-two">
          <RecordDetailsCard columns={2} icon={<UserRound size={18}/>} title="Customer Information" items={[{label:'Customer Code',value:customer.customerCode},{label:'Customer Name',value:customer.name},{label:'Customer Type',value:customer.customerType},{label:'Status',value:customer.isActive?'Active':'Inactive'},{label:'Contact Person',value:customer.contactPerson||null}]}/>
          <RecordDetailsCard columns={2} icon={<Contact size={18}/>} title="Contact Details" items={[{label:'Primary Phone',value:customer.phone||null},{label:'Alternate Phone',value:customer.alternatePhone||null},{label:'Email Address',value:customer.email||null}]}/>
          <RecordDetailsCard columns={2} icon={<FileCheck size={18}/>} title="Tax Registration" items={[{label:'GSTIN',value:customer.gstNumber||null},{label:'PAN',value:customer.panNumber||null}]}/>
          <RecordDetailsCard columns={2} icon={<BriefcaseBusiness size={18}/>} title="Commercial Details" items={[{label:'Price Book',value:priceBookName||(customer.priceBookId?'Assigned price book unavailable':'Default pricing')},{label:'Retailer TDS',value:customer.tdsRate?customer.tdsRate+'%':'Off'},{label:'Default Discount',value:customer.defaultDiscountPercent+'%'},{label:'Credit Limit',value:formatINR(customer.creditLimit)},{label:'Credit Terms',value:customer.paymentTermsDays+' days'}]}/>
        </div>
        <PageSection title="Address Information" className="sv-record-address">
          <div className="sv-record-grid-two">
            <RecordDetailsCard columns={1} icon={<Building2 size={17}/>} title="Billing Address" items={[{label:'Address Line 1',value:customer.billingAddressLine1||null},{label:'Address Line 2',value:customer.billingAddressLine2||null}]}/>
            <RecordDetailsCard columns={1} icon={<Truck size={17}/>} title="Shipping Address" items={[{label:'Address Line 1',value:customer.shippingAddressLine1||null},{label:'Address Line 2',value:customer.shippingAddressLine2||null}]}/>
          </div>
          <RecordDetailsCard columns={4} icon={<MapPin size={17}/>} title="Location Details" items={[{label:'City',value:customer.city||null},{label:'State',value:customer.state||null},{label:'Postal Code',value:customer.postalCode||null},{label:'Country',value:customer.country||null}]}/>
        </PageSection>
        <RecordDetailsCard columns={1} icon={<NotebookPen size={17}/>} title="Additional Information" items={[{label:'Notes',value:customer.notes||null}]}/>
        <PageSection title="Record Activity"><ActivityTimeline items={[{id:customer.id+'-created',action:'Customer created',timestamp:customer.createdAt},{id:customer.id+'-updated',action:'Last profile update',timestamp:customer.updatedAt}]}/></PageSection>
      </>}
      {tab!=='profile'&&tab!=='ledger'&&tab!=='pricing'&&<CustomerRelatedList key={tab+':'+refreshKey} customerId={customer.id} kind={tab}/>}
      {tab==='ledger'&&<CustomerLedgerList key={refreshKey} customerId={customer.id}/>}
      {tab==='pricing'&&<RecordDetailsCard title="Assigned Price Book" items={[{label:'Price Book',value:priceBookName||(customer.priceBookId?'Assigned price book unavailable':'Default pricing')},{label:'Retailer TDS',value:customer.tdsRate?customer.tdsRate+'%':'Off'},{label:'Default Discount',value:customer.defaultDiscountPercent+'%'}]}/>}
      {showObDialog && (
        <CustomerOpeningBalanceDialog
          customerId={customer.id}
          customerName={customer.name}
          onClose={() => setShowObDialog(false)}
          onPosted={() => {
            setShowObDialog(false);
            setRefreshKey(prev => prev + 1);
          }}
        />
      )}

      <Toast message={paymentMessage} onDismiss={() => setPaymentMessage('')} />
      {paymentMode && <CustomerPaymentModal customer={customer} initialMode={paymentMode}
        onClose={() => setPaymentMode(undefined)} onSuccess={(message) => {
          setPaymentMessage(message);
          setPaymentMode(undefined);
          setRefreshKey((value) => value + 1);
        }} />}
    </PageLayout>
  );
}
