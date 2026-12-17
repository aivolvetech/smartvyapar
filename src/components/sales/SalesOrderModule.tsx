import './sales-workflow.css';
import type { Capability } from '../../../shared/models/feature-control';
import { convertToBaseQuantity } from '../../../shared/models/base-quantity';
import { calculateLineWeight, formatTotalWeight, formatWeight, type LineWeight } from '../../../shared/models/weight';
import { appendQuickSalesLines } from '../../../shared/models/quick-sales-lines';
import type {QuickSalesCsvResult} from '../../../shared/models/sales-order';
import { calculateSalesLineDiscount } from '../../../shared/models/sales-line-discount';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useTransactionLocations } from '../ui/useTransactionLocations';
import {
  Package, FileCheck, Hourglass, Link2, CheckCircle2, Download, Eye, FileSpreadsheet, FileText, Lock, Pencil, Plus, RefreshCw, ShoppingBag, Trash2, Upload, XCircle,
} from 'lucide-react';
import {
  SalesOrderDetail, SalesOrderInput, SalesOrderLine, SalesOrderLineInput, SalesOrderRequest, SalesOrderStatus, SalesOrderSummary,
} from '../../../shared/models/sales-order';
import type { POSCart } from '../../../shared/types/pos';
import { SALES_CSV_COLUMNS } from '../../../shared/types/transaction-csv';
import {
  buildHsnGstSummary, DEFAULT_FREIGHT_CONFIG, type FreightConfig,
} from '../../../shared/models/freight';
import TransactionCsvWizard from '../import/TransactionCsvWizard';
import { saveCsv } from '../import/saveCsv';
import {
  ActivityTimeline, BackToListButton, Button, CustomerLookup, CustomerLookupRecord, DataColumn,
  DataTable, DatePicker, DocumentLineEditor, DocumentTotals, DropdownMenu, EmptyState, ErrorState, FilterBar,
  FinancialSummary, FormField, FormSection, HsnGstSummaryCard, Input, LoadingState, Modal, PageHeader, PageLayout, PageSection,
  Pagination, PlaceOfSupplyLookup, ProductLookup, ProductLookupRecord, RecordDetailsCard, RecordHeader, Select, StatusBadge,
  StickyActionFooter, SummaryCard, SummaryGrid, Tabs, Textarea, Toast, TransactionLayout, formatDateDisplay,
  formatDateTimeDisplay,
} from '../ui';
import {MonthlyTransactionOverview,monthlyCount} from '../ui/MonthlyTransactionOverview';
import {monthBounds,type MonthlyTransactionRow} from '../../../shared/models/monthly-transactions';
import { useEscapeLayer } from '../../utils/escapeNavigation';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const linePriceKey = (line: SalesOrderLineInput) =>
  JSON.stringify([line.productCode.trim().toLowerCase(), line.uom.trim().toLowerCase()]);
const quoteRateKey = (order: SalesOrderInput, line: SalesOrderLineInput) =>
  JSON.stringify([order.retailerCode.trim().toLowerCase(), order.orderDate, order.stockLocationId, linePriceKey(line)]);

type Preview = { totalPaise: number; lines: SalesOrderLine[]; calculated: POSCart };

function calculateOrderLineAmounts(line: SalesOrderLineInput, pricePaise: number, retailerDiscount = 0) {
  const percent = Math.min(100, (line.discountPercent ?? retailerDiscount) + (line.extraDiscountPercent ?? 0));
  const { grossPaise, discountPaise } = calculateSalesLineDiscount(
    pricePaise, line.quantity || 0, 'PERCENT', percent, line.extraDiscountAmount,
  );
  const appliedDiscount = Math.min(grossPaise, discountPaise);
  return { gross: grossPaise / 100, discount: appliedDiscount / 100, taxable: (grossPaise - appliedDiscount) / 100 };
}

function DiscountInput({
  label, value, onValueChange, max, width,
}: {
  label: string;
  value: number;
  onValueChange: (value: number) => void;
  max?: number;
  width?: number;
}) {
  const [draft, setDraft] = useState<string>();
  const decimal = max === undefined ? /^\d*(?:\.\d{0,2})?$/ : /^\d*(?:\.\d*)?$/;
  return <Input
    aria-label={label}
    type="text"
    inputMode="decimal"
    style={width ? { width, textAlign: 'right' } : undefined}
    value={draft ?? (value || '')}
    onChange={(event) => {
      const text = event.target.value;
      const number = Number(text);
      if (!decimal.test(text) || (text !== '.' && (!Number.isFinite(number) || number > (max ?? Infinity)))) return;
      setDraft(text);
      onValueChange(number || 0);
    }}
    onBlur={() => setDraft(undefined)}
  />;
}

const emptyLine = (): SalesOrderLineInput => ({ productCode: '', uom: '', quantity: 1 });
const emptyOrder = (): SalesOrderInput => ({
  retailerCode: '',
  reference: `SO-${Date.now().toString().slice(-6)}`,
  orderDate: new Date().toLocaleDateString('en-CA'),
  lines: [emptyLine()],
});

const actions: Partial<Record<SalesOrderStatus, [SalesOrderStatus, string][]>> = {
  DRAFT: [['CONFIRMED', 'Confirm Order'], ['INVOICED', 'Convert to Invoice'], ['CANCELLED', 'Cancel Order']],
  CONFIRMED: [['INVOICED', 'Convert to Invoice'], ['CANCELLED', 'Cancel Order']],
  INVOICED: [['DISPATCHED', 'Mark Dispatched']],
  DISPATCHED: [['CLOSED', 'Close Order']],
};

type OrderTab = 'BACKORDER' | '' | 'DRAFT' | 'CONFIRMED' | 'INVOICED' | 'DISPATCHED' | 'CANCELLED';

async function call<T>(request: SalesOrderRequest): Promise<T> {
  const response = await window.smartVyapar.salesOrders(request);
  if (!response.success) throw new Error(response.error || 'Sales order action failed.');
  return response.data as T;
}

export default function SalesOrderModule({
  onPos,
  onInvoices,
  onCreateReturn,
  orderEntryOnly = false,
  capabilities,
  initialStatus = '',
}: {
  onPos?: () => void;
  onCreateReturn?: (invoiceId: string) => void;
  onInvoices?: (id:string) => void;
  orderEntryOnly?: boolean;
  capabilities?: Capability[];
  initialStatus?: OrderTab;
}) {
  const canEdit = !capabilities || capabilities.includes('salesOrders.editDraft');
  const canCreate = !capabilities || capabilities.includes('salesOrders.create');
  const canImport = !capabilities || capabilities.includes('salesOrders.import');
  const canAdvance = (status: SalesOrderStatus) => !capabilities || capabilities.includes(
    status === 'CONFIRMED' ? 'salesOrders.confirm' : status === 'CANCELLED' ? 'salesOrders.cancel' : 'salesOrders.post',
  );
  const [route, setRoute] = useState<'LIST' | 'FORM' | 'DETAIL' | 'IMPORT'>('LIST');
  const [details, setDetails] = useState<SalesOrderDetail>();
  const [form, setForm] = useState<SalesOrderInput>(emptyOrder);
  const locationContext = useTransactionLocations('allowSales');
  const locationValid = locationContext.writable && locationContext.locations.some(l => l.id === form.stockLocationId);
  const formValid = locationValid && Boolean(form.retailerCode.trim() && form.reference.trim() && form.orderDate && form.lines.length && form.lines.every(l => l.productCode.trim() && l.uom.trim() && Number.isFinite(l.quantity) && l.quantity > 0));
  useEffect(() => {
    if (route === 'FORM' && !details && !form.stockLocationId && locationContext.defaultId) {
      setForm(previous => ({ ...previous, stockLocationId: locationContext.defaultId }));
    }
  }, [route, details, form.stockLocationId, locationContext.defaultId]);
  const [quote, setQuote] = useState<{ result: Preview; form: SalesOrderInput; inputs: SalesOrderLineInput[] }>();
  const [quotedProducts, setQuotedProducts] = useState(new Map<string, SalesOrderLine>());
  const previewSequence = useRef(0);
  const [quoteFailure,setQuoteFailure]=useState<{form:SalesOrderInput;message:string}>();
  const [quoteRetry,setQuoteRetry]=useState(0);
  const [rows, setRows] = useState<SalesOrderSummary[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<OrderTab>(initialStatus);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [salespersonFilter, setSalespersonFilter] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [sortKey, setSortKey] = useState<string>('orderDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [year,setYear]=useState(new Date().getFullYear());
  const [month,setMonth]=useState<number|null>(null);
  const [monthly,setMonthly]=useState<MonthlyTransactionRow[]>();
  const [monthlyLoading,setMonthlyLoading]=useState(false);
  const bounds=monthBounds(year,month??undefined);
  const listFilters=status==='BACKORDER'?{dateFrom,dateTo,customerCode:customerFilter,salesperson:salespersonFilter}:{dateFrom:dateFrom&&dateFrom>bounds.start?dateFrom:bounds.start,dateTo:dateTo&&dateTo<bounds.last?dateTo:bounds.last,customerCode:customerFilter,salesperson:salespersonFilter};
  function chooseMonth(n:number|null){setMonth(n);setPage(1);setDateFrom('');setDateTo('');}
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const quickFile=useRef<HTMLInputElement>(null);
  const quickLock=useRef(false);
  const [quickBusy,setQuickBusy]=useState(false);
  const [quickPreview,setQuickPreview]=useState<{source:SalesOrderInput;result:QuickSalesCsvResult}>();
  const activeOrder=useRef({form,route});
  activeOrder.current={form,route};
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancellationReason, setCancellationReason] = useState('');
  const [stockNotice,setStockNotice]=useState('');
  const [billQty,setBillQty] = useState<string[]>([]);
  const [confirmInvoiceOrder, setConfirmInvoiceOrder] = useState<SalesOrderDetail | null>(null);

  // Master data for lookups
  const [customers, setCustomers] = useState<CustomerLookupRecord[]>([]);
  const [products, setProducts] = useState<ProductLookupRecord[]>([]);
  const [stockRefresh, setStockRefresh] = useState(0);
  const stockLocationId=locationValid?form.stockLocationId:undefined;
  const searchSaleProducts=useMemo(()=>async(query:string):Promise<ProductLookupRecord[]>=>{
    if(!stockLocationId)throw new Error('Select a sales-enabled stock location first.');
    const response=await window.smartVyapar.listProducts({search:query,page:1,pageSize:60,isActive:true,sortBy:'name',sortDirection:'ASC',stockLocationId,stockPurpose:'sale'});
    if(!response.success||!response.data)throw new Error(response.error||'Product search failed.');
    return response.data.items;
  },[stockLocationId,stockRefresh]);
  const selectedCodes=JSON.stringify([...new Set(form.lines.map(l=>l.productCode).filter(Boolean))].sort());
  const stockKey=JSON.stringify([stockLocationId,selectedCodes,stockRefresh,route]);
  const [locationStock,setLocationStock]=useState<{key:string;products:ProductLookupRecord[];error:string}>({key:'',products:[],error:''});
  useEffect(()=>{if(route!=='FORM'||!stockLocationId)return;let active=true;
    void(async()=>{try{const codes=JSON.parse(selectedCodes) as string[],rows:ProductLookupRecord[]=[];
      for(let i=0;i<codes.length;i+=8){const batch=await Promise.all(codes.slice(i,i+8).map(async code=>(await searchSaleProducts(code)).find(p=>p.productCode===code)));if(!active)return;for(const product of batch)if(product)rows.push(product);}
      if(active){setLocationStock({key:stockKey,products:rows,error:''});setProducts(old=>{const map=new Map(old.map(p=>[p.id,p]));for(const product of rows){const previous=map.get(product.id);map.set(product.id,{...previous,...product,units:previous?.units??product.units});}return [...map.values()];});}
    }catch(e){if(active)setLocationStock({key:stockKey,products:[],error:e instanceof Error?e.message:'Unable to refresh stock.'});}})();
    return()=>{active=false;};
  },[stockKey,stockLocationId,selectedCodes,route,searchSaleProducts]);
  const stockById=useMemo(()=>new Map((locationStock.key===stockKey?locationStock.products:[]).map(p=>[p.id,p.locationStock])),[locationStock,stockKey]);
  const lookupProducts=useMemo(()=>products.map(p=>({...p,locationStock:stockById.get(p.id)})),[products,stockById]);
  const [selectedCustomerOutstanding, setSelectedCustomerOutstanding] = useState<number | null>(null);
  const [shopFreightConfig, setShopFreightConfig] = useState<FreightConfig>(DEFAULT_FREIGHT_CONFIG);

  useEffect(() => {
    setStatus(initialStatus);
    setMonth(null);
    setPage(1);
    setRoute('LIST');
  }, [initialStatus]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      window.smartVyapar.getCustomers?.({ pageSize: 200, isActive: true }),
      window.smartVyapar.listProducts?.({ page: 1, pageSize: 200, sortBy: 'name', sortDirection: 'ASC', isActive: true }),
      window.smartVyapar.getShop?.(),
    ])
      .then(async ([custRes, prodRes, shopRes]) => {
        if (!active) return;
        if (custRes?.success && custRes.data?.items) setCustomers(custRes.data.items);
        if (prodRes?.success && prodRes.data?.items) {
          const allProducts: ProductLookupRecord[] = [...prodRes.data.items];
          const totalPages = prodRes.data.pagination?.totalPages ?? 1;
          for (let pg = 2; pg <= totalPages && pg <= 10; pg += 1) {
            const nextRes = await window.smartVyapar.listProducts?.({
              page: pg,
              pageSize: 200,
              sortBy: 'name',
              sortDirection: 'ASC',
              isActive: true,
            });
            if (!active) return;
            if (nextRes?.success && nextRes.data?.items?.length) {
              allProducts.push(...nextRes.data.items);
            }
          }
          setProducts(previous=>{const map=new Map(allProducts.map(p=>[p.id,p]));for(const p of previous)map.set(p.id,p);return [...map.values()];});
        }
        if (shopRes?.success && shopRes.data) {
          setShopFreightConfig({
            freightEnabled: shopRes.data.freightEnabled ?? true,
            freightTaxTreatment: shopRes.data.freightTaxTreatment ?? 'INCLUDED_IN_GOODS',
            freightSacCode: shopRes.data.freightSacCode ?? '996511',
            freightUom: shopRes.data.freightUom ?? 'SER',
            freightGstRate: Number(shopRes.data.freightGstRate ?? 0),
          });
        }
      })
      .catch(() => {
        /* Master lookup preload failure will surface on user action if needed */
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(()=>{if(route!=='LIST')return;let active=true;setMonthly(undefined);setMonthlyLoading(true);call<MonthlyTransactionRow[]>({action:'monthly',year}).then(data=>{if(active)setMonthly(data);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setMonthlyLoading(false);});return()=>{active=false;};},[route,year,refresh]);
  useEffect(() => {
    if (route !== 'LIST'||(month===null && status!=='BACKORDER')) return;
    let current = true;
    setLoading(true);
    call<SalesOrderSummary[]>({ action: 'list', page, search, status,filters:listFilters })
      .then((data) => {
        if (current) setRows(data);
      })
      .catch((failure) => {
        if (current) setError(failure.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [route, page, search, status, refresh,year,month,dateFrom,dateTo,customerFilter,salespersonFilter]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.customerCode === form.retailerCode),
    [customers, form.retailerCode],
  );

  useEffect(() => {
    if (!selectedCustomer?.id || !window.smartVyapar.getCustomerOutstanding) {
      setSelectedCustomerOutstanding(selectedCustomer?.outstanding ?? null);
      return;
    }
    let active = true;
    void window.smartVyapar
      .getCustomerOutstanding(selectedCustomer.id)
      .then((res) => {
        if (active && res?.success && typeof res.data?.outstanding === 'number') {
          setSelectedCustomerOutstanding(res.data.outstanding);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedCustomer]);

  const perform = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }, []);

  function navigate(next: typeof route) {
    setCancelling(false);
    setQuickPreview(undefined);
    setError('');
    setRoute(next);
  }

  useEscapeLayer('detail', route === 'DETAIL' && !cancelling && !confirmInvoiceOrder, () => navigate('LIST'));
  useEscapeLayer('edit', route === 'FORM' || route === 'IMPORT', () => {
    if (route === 'FORM' && window.confirm('Discard unsaved sales order changes and return to list?')) {
      navigate('LIST');
    } else if (route === 'IMPORT') {
      navigate('LIST');
    }
  });

  function open(id: string) {
    void perform(async () => {
      setDetails(await call<SalesOrderDetail>({ action: 'get', id }));
      navigate('DETAIL');
    });
  }

  function edit(order?: SalesOrderDetail) {
    setDetails(order);
    const nextForm = order
      ? {
          stockLocationId: order.stockLocationId,
          retailerCode: order.retailerCode,
          reference: order.reference,
          orderDate: order.orderDate,
          deliveryDate: order.deliveryDate,
          salesperson: order.salesperson,
          paymentTerms: order.paymentTerms,
          placeOfSupply: order.placeOfSupply ?? '',
          freightAmount: order.freightAmount ?? 0,
          notes: order.notes,
          retailerDiscountPercent: order.retailerDiscountPercent ?? 0,
          lines: order.lines.length
            ? order.lines.map((l) => ({
                productCode: l.productCode,
                uom: l.uom,
                quantity: l.quantity,
                discountPercent: l.discountPercent ?? order.retailerDiscountPercent ?? 0,
                extraDiscountPercent: l.extraDiscountPercent ?? 0,
                extraDiscountAmount: l.extraDiscountAmount ?? 0,
              }))
            : [emptyLine()],
        }
      : { ...emptyOrder(), stockLocationId: locationContext.defaultId };
    setForm(nextForm);
    previewSequence.current += 1;
    setQuote(undefined);
    setQuoteFailure(undefined);
    setQuotedProducts(new Map());
    navigate('FORM');
  }

  function update(patch: Partial<SalesOrderInput>) {
    previewSequence.current += 1;
    setForm((previous) => ({ ...previous, ...patch }));
  }

  async function uploadQuickCsv(file:File){
    if(quickLock.current||busy||!locationValid||!form.retailerCode.trim())return;
    quickLock.current=true;setQuickBusy(true);setError('');
    const source=form;
    try{
      if(!/\.csv$/i.test(file.name)||file.size>2_000_000)throw new Error('Select a CSV file up to 2 MB.');
      const result=await call<QuickSalesCsvResult>({action:'quickCsv',csv:await file.text(),input:source,id:details?.id});
      if(activeOrder.current.route!=='FORM'||activeOrder.current.form!==source)return;
      setQuickPreview({source,result});
    }catch(error){if(activeOrder.current.route==='FORM'&&activeOrder.current.form===source)setError(error instanceof Error?error.message:'CSV upload failed.');}
    finally{quickLock.current=false;setQuickBusy(false);}
  }

  function applyQuickCsv(){
    if(!quickPreview||quickPreview.source!==form||quickLock.current)return;
    const valid=quickPreview.result.rows.filter(row=>row.line&&!row.error);
    if(!valid.length)return;
    try{
      const lines=appendQuickSalesLines(form.lines,valid.map(row=>row.line!),form.retailerDiscountPercent);
      setProducts(previous=>{
        const map=new Map(previous.map(product=>[product.id,product]));
        for(const row of valid)if(row.product&&!map.has(row.product.id))map.set(row.product.id,row.product);
        return [...map.values()];
      });
      update({lines});
      setStockRefresh(v=>v+1);
      setQuickPreview(undefined);
      setToast(valid.length+' CSV rows added to the editable order. Review stock and calculated totals before saving.');
    }catch(error){setError(error instanceof Error?error.message:'Could not add CSV lines.');setQuickPreview(undefined);}
  }

  function updateLine(index: number, change: Partial<SalesOrderLineInput>) {
    previewSequence.current += 1;
    setForm(previous=>({...previous,lines:previous.lines.map((line,position)=>position===index?{...line,...change}:line)}));
  }

  function addLine() {
    update({
      lines: [
        ...form.lines,
        { ...emptyLine(), discountPercent: form.retailerDiscountPercent ?? 0, extraDiscountPercent: 0, extraDiscountAmount: 0 },
      ],
    });
  }

  function removeLine(index: number) {
    update({ lines: form.lines.filter((_, position) => index !== position) });
  }

  function selectProductForLine(index: number, productCode: string, product?: ProductLookupRecord) {
    if(product)setProducts(previous=>{const map=new Map(previous.map(p=>[p.id,p]));const old=map.get(product.id);map.set(product.id,{...old,...product,units:old?.units??product.units});return [...map.values()];});
    setStockRefresh(v => v + 1);
    const defaultUom =
      product?.baseUnit?.shortName ||
      product?.units?.find((u) => u.isBaseUnit)?.shortName ||
      product?.units?.[0]?.shortName ||
      product?.unitShortName ||
      'PCS';
    const currentLine = form.lines[index];
    const discPct = currentLine?.discountPercent ?? form.retailerDiscountPercent ?? 0;
    const extraPct = currentLine?.extraDiscountPercent ?? 0;
    const extraAmt = currentLine?.extraDiscountAmount ?? 0;

    // Merge into existing identical product/UOM/discount row instead of creating duplicates
    const dupIndex = form.lines.findIndex(
      (l, idx) =>
        idx !== index &&
        l.productCode.trim().toLowerCase() === productCode.trim().toLowerCase() &&
        (l.uom || defaultUom).trim().toLowerCase() === defaultUom.trim().toLowerCase() &&
        (l.discountPercent ?? form.retailerDiscountPercent ?? 0) === discPct &&
        (l.extraDiscountPercent ?? 0) === extraPct &&
        (l.extraDiscountAmount ?? 0) === extraAmt,
    );

    if (dupIndex >= 0) {
      const mergedQty = (Number(form.lines[dupIndex].quantity) || 0) + (Number(currentLine?.quantity) || 1);
      const nextLines = form.lines
        .map((l, idx) => (idx === dupIndex ? { ...l, quantity: mergedQty, extraDiscountAmount: (l.extraDiscountAmount ?? 0) + extraAmt } : l))
        .filter((_, idx) => idx !== index || form.lines.length === 1);
      if (form.lines.length === 1) {
        nextLines[0] = { ...nextLines[0], productCode, uom: defaultUom, discountPercent: discPct };
      }
      update({ lines: nextLines });
      setToast(`Merged quantity into existing ${productCode} line.`);
      return;
    }

    updateLine(index, {
      productCode,
      uom: defaultUom,
      discountPercent: discPct,
    });
  }

  const refreshQuote = useCallback(async (source: SalesOrderInput, lines: SalesOrderLineInput[], id?: string) => {
    const sequence = ++previewSequence.current;
    setQuoteFailure(undefined);
    try {
      const result = await call<Preview>({ action: 'preview', input: { ...source, lines }, id });
      if (previewSequence.current !== sequence) return;
      setQuote({ result, form: source, inputs: lines });
      setQuotedProducts((previous) => {
        const next = new Map(previous);
        for (const line of result.lines) next.set(quoteRateKey(source, line), line);
        return next;
      });
    } catch (error) {
      if (previewSequence.current === sequence) {
        setQuoteFailure({form:source,message:error instanceof Error?error.message:'Order calculation failed.'});
        throw error;
      }
    }
  }, []);

  useEffect(() => {
    if (route !== 'FORM' || !locationValid || !form.retailerCode.trim() || !form.reference.trim() || !form.orderDate) return;
    const completeLines = form.lines.filter((line) => line.productCode.trim());
    if (!completeLines.length || completeLines.some((line) => !line.uom.trim() || !Number.isFinite(line.quantity) || !(line.quantity > 0))) return;
    const scheduledSequence = previewSequence.current;

    const timer = window.setTimeout(() => {
      if (previewSequence.current !== scheduledSequence) return;
      void refreshQuote(form, completeLines, details?.id).catch(() => {
        // The current request's validation error is displayed beside the summaries.
      });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      previewSequence.current += 1;
    };
  }, [route, form, details?.id, refreshQuote, locationValid, quoteRetry]);

  const selectedProductIds = products
    .filter((product) => route === 'FORM' && form.lines.some((line) => line.productCode === product.productCode))
    .map((product) => product.id).join(',');
  useEffect(() => {
    if (!selectedProductIds) return;
    let active = true;
    for (const id of selectedProductIds.split(',')) {
      if (products.find((product) => product.id === id)?.units) continue;
      void window.smartVyapar.getProductById(id).then((response) => {
        if (!active || !response.success || !response.data) return;
        const product = response.data;
        setProducts((previous) => previous.map((item) => item.id !== id ? item : {
          ...item,
          units: product.allowedUoms.filter((unit) => unit.isActive && unit.salesAllowed).map((unit) => ({
            unitId: unit.uomId,
            shortName: unit.uomCode,
            unitName: unit.uomName,
            isBaseUnit: unit.isBaseUOM,
            conversionFactor: unit.conversionFactor,
            decimalAllowed: unit.decimalAllowed,
            decimalPlaces: unit.decimalPlaces,
          })),
        }));
      }).catch(() => { /* List pricing and the server quote remain available. */ });
    }
    return () => { active = false; };
  }, [selectedProductIds]);

  const currentQuote = quote?.form === form ? quote : undefined;
  const currentQuoteError=quoteFailure?.form===form?quoteFailure.message:undefined;
  const comparableQuote=locationValid&&quote&&quote.form.retailerCode===form.retailerCode&&quote.form.stockLocationId===form.stockLocationId&&quote.form.orderDate===form.orderDate?quote:undefined;
  const displayQuote=currentQuote??comparableQuote;
  const staleQuote=Boolean(displayQuote&&!currentQuote);
  const calculationReady=Boolean(currentQuote&&!currentQuoteError&&formValid);
  const quoteCanRun=locationValid&&Boolean(form.retailerCode.trim()&&form.reference.trim()&&form.orderDate)&&form.lines.some(l=>l.productCode.trim())&&form.lines.filter(l=>l.productCode.trim()).every(l=>l.uom.trim()&&Number.isFinite(l.quantity)&&l.quantity>0);
  const orderLines = useMemo(() => form.lines.map((line) => {
    const product = products.find((item) => item.productCode === line.productCode);
    const key = linePriceKey(line);
    const quoted = quotedProducts.get(quoteRateKey(form, line));
    const saved = details?.lines.find((item) => linePriceKey(item) === key);
    const uom = line.uom.trim().toLowerCase();
    const selectedUnit = product?.units?.find((unit) => unit.shortName.toLowerCase() === uom);
    const factor = selectedUnit?.conversionFactor
      ?? (product?.unitShortName?.toLowerCase() === uom ? 1 : undefined);
    const sellingPrice = product?.sellingPrice ?? product?.prices?.find((price) => price.priceType === 'SELLING')?.price;
    const savedRate = details?.retailerCode === form.retailerCode && details.orderDate === form.orderDate
      ? saved?.pricePaise : undefined;
    const pricePaise = quoted?.pricePaise ?? savedRate
      ?? (sellingPrice == null ? undefined : Math.round(sellingPrice * (factor ?? 1) * 100));
    const currentLineQuote = currentQuote?.result.lines[currentQuote.inputs.indexOf(line)];
    const amounts = calculateOrderLineAmounts(line, pricePaise ?? 0, form.retailerDiscountPercent);
    const calculatedLine=currentQuote?.result.calculated.lines[currentQuote.inputs.indexOf(line)];
    const taxRate = calculatedLine?.taxRateSnapshot ?? (typeof product?.taxRate === 'number' ? product.taxRate : product?.taxRate?.rate ?? saved?.gstRate ?? 0);
    let weight: LineWeight | undefined = currentLineQuote ?? (saved?.quantity === line.quantity ? saved : undefined);
    if (!currentLineQuote && product && factor && line.quantity > 0) {
      try {
        weight = calculateLineWeight(product, convertToBaseQuantity(
          line.quantity, factor, selectedUnit?.decimalAllowed ?? true, selectedUnit?.decimalPlaces ?? 6,
        ));
      } catch {
        // The quantity control and server preview handle invalid UOM quantities.
      }
    }
    return { product, quoted, currentLineQuote, pricePaise, ...amounts, taxable:calculatedLine?.taxableAmount??amounts.taxable, taxRate, weight: weight ?? {} };
  }), [form, products, quotedProducts, currentQuote, details]);
  const totalWeight = formatTotalWeight(orderLines.map((line) => line.weight));

  function save(event: FormEvent, postInvoiceAfterSave = false) {
    event.preventDefault();
    if (!formValid) { setError('Select customer, fulfillment location, order reference, date and valid product lines.'); return; }
    if (!calculationReady) {setError('Complete the latest order calculation before saving.');return;}
    void perform(async () => {
      const saved = await call<SalesOrderDetail>({ action: 'save', id: details?.id, input: form });
      if (postInvoiceAfterSave && saved.status === 'DRAFT') {
        const invoiced = await call<SalesOrderDetail>({ action: 'advance', id: saved.id, status: 'INVOICED' });
        setDetails(invoiced);
        setToast(`Invoice ${invoiced.invoiceNumber ?? ''} posted & order locked.`);
      } else {
        setDetails(saved);
        setToast(`Draft order ${saved.reference} saved.`);
      }
      navigate('DETAIL');
    });
  }

  function exportOrders() {
    void perform(async () => {
      const records: (string | number)[][] = [['Reference', 'Retailer', 'Order Date', 'Status', 'Quoted Total', 'Invoice']];
      let p = 1;
      let batch: SalesOrderSummary[];
      do {
        batch = await call<SalesOrderSummary[]>({ action: 'list', page: p, search, status,filters:listFilters });
        records.push(
          ...batch.map((order) => [
            order.reference,
            order.retailerName,
            order.orderDate,
            order.status,
            order.totalPaise / 100,
            order.invoiceNumber ?? '',
          ]),
        );
        p++;
      } while (batch.length === 25);
      saveCsv('sales_orders.csv', records);
      setToast('Sales orders exported to CSV.');
    });
  }

  const filteredRows = useMemo(() => {
    return rows
      .filter((r) => {
        if (dateFrom && r.orderDate < dateFrom) return false;
        if (dateTo && r.orderDate > dateTo) return false;
        if (customerFilter && r.retailerCode !== customerFilter && !r.retailerName.toLowerCase().includes(customerFilter.toLowerCase())) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const mult = sortDir === 'asc' ? 1 : -1;
        if (sortKey === 'totalPaise') return (a.totalPaise - b.totalPaise) * mult;
        if (sortKey === 'reference') return a.reference.localeCompare(b.reference) * mult;
        if (sortKey === 'retailerName') return a.retailerName.localeCompare(b.retailerName) * mult;
        if (sortKey === 'status') return a.status.localeCompare(b.status) * mult;
        return a.orderDate.localeCompare(b.orderDate) * mult;
      });
  }, [rows, dateFrom, dateTo, customerFilter, sortKey, sortDir]);

  const periodRows=monthly?.filter(r=>month===null||r.month===month);
  const sum=(key:'total'|'draft'|'invoiced'|'cancelled'|'amountPaise')=>periodRows?.reduce((n,r)=>n+r[key],0);
  const kpis={total:sum('total'),draft:sum('draft'),invoiced:sum('invoiced'),cancelled:sum('cancelled')};

  const formTotals = displayQuote?.result.calculated;
  const formHsnRows = formTotals ? buildHsnGstSummary({
    lines: formTotals.lines.map(line => ({
      hsnSac: line.hsnSacCodeSnapshot || '',
      gstRate: line.taxRateSnapshot || 0,
      taxableAmount: line.taxableAmount,
      cgstAmount: line.cgstAmount,
      sgstAmount: line.sgstAmount,
      igstAmount: line.igstAmount ?? 0,
      cessAmount: line.cessAmount ?? 0,
    })),
    freight: { ...formTotals, freightAmount: formTotals.freightAmount ?? 0 },
    config: shopFreightConfig,
  }) : [];
  const quoteAmount = (amount?: number) => amount === undefined ? '—' : currency.format(amount);

  const columns: DataColumn<SalesOrderSummary>[] = [
    {
      key: 'reference',
      header: 'Order Number',
      sortValue: (r) => r.reference,
      render: (r) => (
        <button type="button" className="sv-doc-link" onClick={() => open(r.id)}>
          {r.reference}
        </button>
      ),
    },
    { key: 'orderDate', header: 'Order Date', sortValue: (r) => r.orderDate, render: (r) => r.orderDate },
    {
      key: 'retailerName',
      header: 'Customer',
      sortValue: (r) => r.retailerName,
      render: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.retailerName}</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>{r.retailerCode}</div>
        </div>
      ),
    },
    { key: 'salesperson', header: 'Salesperson', render: () => 'Assigned Rep' },
    { key: 'location', header: 'Location', render: (r) => r.stockLocationName || '—' },
    {
      key: 'totalPaise',
      header: 'Total Amount',
      align: 'right',
      sortValue: (r) => r.totalPaise,
      render: (r) => <strong>{currency.format(r.totalPaise / 100)}</strong>,
    },
    {
      key: 'status',
      header: 'Order Status',
      sortValue: (r) => r.status,
      render: (r) => (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <StatusBadge status={r.status} />
          {(r.status === 'INVOICED' || r.status === 'CANCELLED') && (
            <Lock size={13} color="#64748B" aria-label="Locked" />
          )}
        </span>
      ),
    },
    {
      key: 'invoiceNumber',
      header: 'Invoice Status',
      render: (r) =>
        r.status==='CLOSED' && !r.invoiceId ? (
          <StatusBadge status="Partially fulfilled & closed" tone="neutral"/>
        ) : r.invoiceNumber ? (
          <StatusBadge status="INVOICED" />
        ) : (
          <StatusBadge status={r.pendingLines ? r.pendingLines+' pending lines' : 'PENDING'} tone="neutral" />
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <DropdownMenu
          label={`Actions for ${r.reference}`}
          items={[
            { key: 'view', label: 'View Order', icon: <Eye size={14} />, onClick: () => open(r.id) },
            ...(canEdit ? [{
              key: 'edit',
              label: 'Edit Draft',
              icon: <Pencil size={14} />,
              disabled: r.status !== 'DRAFT',
              reason: 'Only draft orders can be edited.',
              onClick: () =>
                void perform(async () => {
                  const full = await call<SalesOrderDetail>({ action: 'get', id: r.id });
                  edit(full);
                }),
            }] : []),
            ...(actions[r.status] ?? [])
              .filter(([next]) => (!orderEntryOnly || next === 'CONFIRMED') && canAdvance(next))
              .map(([next, label]) => ({
                key: next,
                label,
                danger: next === 'CANCELLED',
                icon: next === 'CANCELLED' ? <XCircle size={14} /> : <CheckCircle2 size={14} />,
                onClick: () => {
                  if (next === 'CANCELLED' || next === 'INVOICED') {
                    open(r.id);
                    return;
                  }
                  void perform(async () => {
                    await call<SalesOrderDetail>({ action: 'advance', id: r.id, status: next });
                    setRefresh((v) => v + 1);
                    setToast(`${r.reference} updated to ${next}.`);
                  });
                },
              })),
          ]}
        />
      ),
    },
  ];

  return (
    <section aria-label="Sales Orders">
      <Toast message={toast} onDismiss={() => setToast('')} />

      {route === 'LIST' && (
        <>
          <PageHeader
            group="Sales"
            title="Sales Orders"
            description="Create, confirm, invoice, and track distributor sales orders."
            actions={
              <>
                <Button onClick={() => saveCsv('sales_import_template.csv', [[...SALES_CSV_COLUMNS]])}>
                  <Download size={15} />
                  <span>Download Template</span>
                </Button>
                <Button disabled={!canImport} onClick={() => navigate('IMPORT')}>
                  <Upload size={15} />
                  <span>Import CSV</span>
                </Button>
                {onPos && (
                  <Button onClick={onPos}>
                    <ShoppingBag size={15} />
                    <span>POS Billing</span>
                  </Button>
                )}
                {!orderEntryOnly && (!capabilities || capabilities.includes('data.export')) && (
                  <Button disabled={busy} onClick={exportOrders}>
                    <FileSpreadsheet size={15} />
                    <span>Export</span>
                  </Button>
                )}
                <Button variant="primary" disabled={busy || !canCreate} onClick={() => edit()}>
                  <Plus size={15} />
                  <span>New Order</span>
                </Button>
              </>
            }
          />

          <div className="sv-kpi-grid">
            <SummaryCard label="Linked Posted Sales" value={sum("amountPaise")===undefined?"—":currency.format(sum("amountPaise")!/100)} hint="Invoice date · excludes POS-only" />
            <SummaryCard label="Total Orders" value={kpis.total??"—"} hint="Selected period" />
            <SummaryCard label="Draft Orders" value={kpis.draft??"—"} hint="Editable before posting" />
            <SummaryCard label="Invoiced Orders" value={kpis.invoiced??"—"} hint="Invoice posted · Locked" />
            <SummaryCard label="Cancelled Orders" value={kpis.cancelled??"—"} hint="Cancelled · Locked" />
          </div>

          <div className="sv-card">
            <Tabs<OrderTab>
              active={status}
              onChange={(next) => {
                setPage(1);
                if (next==='BACKORDER') chooseMonth(null);
                setStatus(next);
              }}
              items={[
                { key: '', label: 'All' },
                { key: 'DRAFT', label: 'Draft' },
                { key: 'CONFIRMED', label: 'Confirmed' },
                { key: 'BACKORDER', label: 'Backorders' },
                { key: 'INVOICED', label: 'Invoiced' },
                { key: 'CANCELLED', label: 'Cancelled' },
              ]}
            />

            {status==='BACKORDER'?<p>Confirmed orders with outstanding quantities. Open an order to bill all or part of the balance.</p>:<MonthlyTransactionOverview year={year} month={month} onYear={y=>{setYear(y);chooseMonth(null);}} onMonth={chooseMonth} rows={monthly} status={status} refresh={()=>setRefresh(v=>v+1)} loading={monthlyLoading}/>}
            {month===null && status!=='BACKORDER'?<ErrorState message={error}/>:<>
            <FilterBar>
              <FormField label="Search order or customer">
                <Input
                  placeholder="Order ref or customer…"
                  value={search}
                  onChange={(e) => {
                    setPage(1);
                    setSearch(e.target.value);
                  }}
                />
              </FormField>
              <FormField label="From Date">
                <DatePicker value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
              </FormField>
              <FormField label="To Date">
                <DatePicker value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
              </FormField>
              <Button onClick={() => setShowAdvancedFilters((v) => !v)}>
                {showAdvancedFilters ? 'Hide Filters' : 'Advanced Filters'}
              </Button>
              <Button
                onClick={() => {
                  setSearch('');
                  setDateFrom('');
                  setDateTo('');
                  setCustomerFilter('');
                  setSalespersonFilter('');
                  setStatus('');
                  setPage(1);
                }}
              >
                Clear Filters
              </Button>
              <Button onClick={() => setRefresh((v) => v + 1)}>
                <RefreshCw size={14} />
                <span>Refresh</span>
              </Button>
            </FilterBar>

            {showAdvancedFilters && (
              <div className="sv-form-grid" style={{ marginBottom: 16, padding: 14, background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <FormField label="Customer">
                  <Select value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)}>
                    <option value="">All Customers</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.customerCode}>
                        {c.name} ({c.customerCode})
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Salesperson">
                  <Input
                    placeholder="Filter by salesperson"
                    value={salespersonFilter}
                    onChange={(e) => setSalespersonFilter(e.target.value)}
                  />
                </FormField>

              </div>
            )}

            <ErrorState message={error} onRetry={() => setRefresh((v) => v + 1)} />

            {loading ? (
              <LoadingState message="Loading sales orders…" />
            ) : (
              <DataTable
                columns={columns}
                rows={filteredRows}
                rowKey={(r) => r.id}
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={(key) => {
                  if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                  else {
                    setSortKey(key);
                    setSortDir('asc');
                  }
                }}
                empty={
                  <EmptyState
                    title="No sales orders match these filters"
                    description="Create a new sales order or import orders from a CSV file."
                    action={
                      <Button variant="primary" onClick={() => edit()}>
                        <Plus size={15} />
                        <span>New Order</span>
                      </Button>
                    }
                  />
                }
              />
            )}

            <Pagination
              page={page}
              hasNext={rows.length >= 25}
              totalItems={status!=='BACKORDER' && monthly?.find(r=>r.month===month)?monthlyCount(monthly.find(r=>r.month===month)!,status):undefined}
              onPageChange={setPage}
            />
            </>}
          </div>
        </>
      )}

      {route === 'IMPORT' && (
        <>
          <PageHeader
            group="Sales"
            title="Import Sales CSV"
            description="Upload, map, validate, and preview grouped sales orders before creating drafts."
            actions={<Button onClick={() => navigate('LIST')}>Back to Sales Orders</Button>}
          />
          <TransactionCsvWizard kind="sales" onOpen={open} />
        </>
      )}

      {route === 'FORM' && (
        <form onSubmit={(e) => save(e, false)}>
          <PageHeader
            group="Sales"
            title={details ? `Edit Draft Order · ${details.reference}` : 'New Sales Order'}
            description="Select customer and products using searchable lookups. Totals and stock are verified automatically."
            actions={<Button onClick={() => navigate('LIST')}>Back to Orders</Button>}
          />

          <ErrorState message={error} />

          <fieldset disabled={busy||quickBusy} style={{ border: 0, margin: 0, padding: 0 }}>
            <FormSection title="Customer Details" description="Search by customer name, code, or phone number.">
              <div className="sv-form-grid">
                <FormField label="Customer" required>
                  <CustomerLookup
                    customers={customers}
                    value={form.retailerCode}
                    onSelect={(code, cust) => {
                      const retDisc = cust?.defaultDiscountPercent ?? 0;
                      update({
                        retailerCode: code,
                        retailerDiscountPercent: retDisc,
                        placeOfSupply: '',
                        lines: form.lines.map((l) => ({ ...l, discountPercent: retDisc })),
                      });
                    }}
                  />
                </FormField>
                <FormField label="Retailer Discount (%)">
                  <DiscountInput
                    label="Retailer Discount (%)"
                    max={100}
                    value={form.retailerDiscountPercent ?? 0}
                    onValueChange={(value) => update({
                      retailerDiscountPercent: value,
                      lines: form.lines.map((line) => ({ ...line, discountPercent: value })),
                    })}
                  />
                </FormField>
                <FormField label="Customer Code">
                  <Input readOnly value={selectedCustomer?.customerCode ?? form.retailerCode} placeholder="Auto-populated" />
                </FormField>
                <FormField label="Mobile Number">
                  <Input readOnly value={selectedCustomer?.phone ?? '—'} />
                </FormField>
                <FormField label="GSTIN">
                  <Input readOnly value={selectedCustomer?.gstNumber ?? 'Unregistered'} />
                </FormField>
                <FormField label="Billing Address">
                  <Input
                    readOnly
                    value={
                      [selectedCustomer?.address, selectedCustomer?.city, selectedCustomer?.pincode]
                        .filter(Boolean)
                        .join(', ') || '—'
                    }
                  />
                </FormField>
                <FormField label="Shipping Address">
                  <Input
                    readOnly
                    value={
                      [selectedCustomer?.address, selectedCustomer?.city, selectedCustomer?.pincode]
                        .filter(Boolean)
                        .join(', ') || 'Same as billing'
                    }
                  />
                </FormField>
                <FormField label="Customer State">
                  <Input readOnly value={selectedCustomer?.state || '—'} />
                </FormField>
                <FormField label="Credit Limit">
                  <Input
                    readOnly
                    value={
                      selectedCustomer?.creditLimit != null
                        ? currency.format(selectedCustomer.creditLimit)
                        : 'No limit'
                    }
                  />
                </FormField>
                <FormField label="Current Outstanding">
                  <Input
                    readOnly
                    value={
                      selectedCustomerOutstanding !== null ? currency.format(selectedCustomerOutstanding) : '—'
                    }
                  />
                </FormField>
              </div>
            </FormSection>

            <FormSection title="Order Details">
              <div className="sv-form-grid">
                <FormField label="Order Reference" required>
                  <Input
                    required
                    maxLength={100}
                    value={form.reference}
                    onChange={(e) => update({ reference: e.target.value })}
                  />
                </FormField>
                <FormField label="Order Date" required>
                  <DatePicker
                    required
                    value={form.orderDate}
                    onChange={(e) => update({ orderDate: e.target.value })}
                  />
                </FormField>
                <FormField label="Delivery Date">
                  <DatePicker
                    min={form.orderDate}
                    value={form.deliveryDate ?? ''}
                    onChange={(e) => update({ deliveryDate: e.target.value })}
                  />
                </FormField>
                <FormField label="Salesperson">
                  <Input
                    placeholder="Salesperson name"
                    value={form.salesperson ?? ''}
                    onChange={(e) => update({ salesperson: e.target.value })}
                  />
                </FormField>
                <FormField label="Fulfillment Stock Location" required>
                  <Select required value={form.stockLocationId || ''} disabled={locationContext.loading || !locationContext.writable} onChange={(e) => { setQuote(undefined); setQuotedProducts(new Map()); update({ stockLocationId: e.target.value }); }}>
                    <option value="">Select fulfillment location</option>
                    {locationContext.locations.map(l => <option key={l.id} value={l.id}>{l.name} ({l.code})</option>)}
                  </Select>
                  {locationContext.error && <span role="alert">{locationContext.error}</span>}
                </FormField>
                <FormField label="Payment Terms">
                  <Input
                    placeholder="e.g. Net 15 Days"
                    value={form.paymentTerms ?? ''}
                    onChange={(e) => update({ paymentTerms: e.target.value })}
                  />
                </FormField>
                <FormField label="Place of Supply">
                  <PlaceOfSupplyLookup
                    value={form.placeOfSupply ?? ''}
                    onChange={(next) => update({ placeOfSupply: next })}
                  />
                </FormField>
                <FormField
                  label="Freight Charges (₹)"
                  hint={
                    shopFreightConfig.freightEnabled
                      ? `${shopFreightConfig.freightTaxTreatment.replaceAll('_', ' ')} (${shopFreightConfig.freightSacCode} · ${shopFreightConfig.freightUom})`
                      : 'Disabled in Invoice Settings'
                  }
                >
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={!shopFreightConfig.freightEnabled}
                    value={form.freightAmount ?? 0}
                    onChange={(e) => update({ freightAmount: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </FormField>
              </div>
              <div style={{ marginTop: 14 }}>
                <FormField label="Remarks">
                  <Textarea
                    placeholder="Delivery instructions or internal order notes…"
                    value={form.notes ?? ''}
                    onChange={(e) => update({ notes: e.target.value })}
                  />
                </FormField>
              </div>
            </FormSection>

            <FormSection
              title="Product Lines"
              description="Search products manually or upload ProductCode and Quantity. All imported lines remain editable."
              actions={
                <div className="sv-page-actions">
                  <input ref={quickFile} type="file" accept=".csv,text/csv" hidden aria-label="Upload product lines CSV" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void uploadQuickCsv(file);}}/>
                  <Button onClick={()=>saveCsv("sales_order_items.csv",[["ProductCode","Quantity"]])}><Download size={14}/> Download Template</Button>
                  <Button variant="primary" disabled={!canImport||quickBusy||!locationValid||!form.retailerCode.trim()||!(details?canEdit:canCreate)} onClick={()=>quickFile.current?.click()}><Upload size={14}/> {quickBusy?"Reading CSV…":"Upload CSV"}</Button>
                  <Button
                    onClick={() =>
                      void perform(async () => {
                        setStockRefresh(v => v + 1);
                        await refreshQuote(form, form.lines.filter(line=>line.productCode.trim()), details?.id);
                      })
                    }
                  >
                    <RefreshCw size={14} />
                    <span>Refresh Price &amp; Stock</span>
                  </Button>

                </div>
              }
            >
              {locationStock.key===stockKey&&locationStock.error && <ErrorState message={locationStock.error} />}
              <p style={{fontSize:12,color:"var(--sv-text-secondary)"}}>Orders may be saved and confirmed before stock is available. Invoice posting still requires sufficient stock in the selected warehouse; saving does not reserve inventory.</p>
              {quickPreview&&<Modal open title="Upload Product Lines" maxWidth={900} onClose={()=>setQuickPreview(undefined)}>
                <p>Valid rows are added to this order only. Existing products are preserved. Prices and quantities are validated after adding. Stock availability is checked at invoice posting.</p>
                <SummaryGrid><SummaryCard label="CSV Rows" value={quickPreview.result.rows.length}/><SummaryCard label="Ready to Add" value={quickPreview.result.rows.filter(r=>r.line&&!r.error).length}/><SummaryCard label="Invalid Rows" value={quickPreview.result.rows.filter(r=>r.error).length}/></SummaryGrid>
                <DataTable rows={quickPreview.result.rows} rowKey={r=>String(r.rowNumber)} columns={[{key:'row',header:'CSV Row',render:r=>r.rowNumber},{key:'code',header:'Product Code',render:r=>r.productCode},{key:'name',header:'Product',render:r=>r.product?.name||'—'},{key:'qty',header:'Quantity',align:'right',render:r=>r.quantity},{key:'uom',header:'UOM',render:r=>r.line?.uom||'—'},{key:'status',header:'Validation',render:r=>r.error?<span className="sv-field-error">{r.error}</span>:<StatusBadge status="VALID"/>}]}/>
                <div className="sv-page-actions">{quickPreview.result.rows.some(r=>r.error)&&<Button onClick={()=>saveCsv('sales_order_items_errors.csv',[['Row','ProductCode','Quantity','Error'],...quickPreview.result.rows.filter(r=>r.error).map(r=>[r.rowNumber,r.productCode,r.quantity,r.error||''])])}>Download Error Report</Button>}<Button onClick={()=>setQuickPreview(undefined)}>Cancel</Button><Button variant="primary" disabled={quickPreview.source!==form||!quickPreview.result.rows.some(r=>r.line&&!r.error)} onClick={applyQuickCsv}>{quickPreview.result.rows.some(r=>r.error)?'Skip Invalid & Add Valid Products':'Add Products to Order'}</Button></div>
              </Modal>}
              <DocumentLineEditor
                headers={[
                  { label: 'Product' },
                  { label: 'Available Stock', align: 'right' },
                  { label: 'UOM' },
                  { label: 'Quantity', align: 'right' },
                  { label: 'Wt', align: 'right' },
                  { label: 'Rate', align: 'right' },
                  { label: 'Retailer Disc %', align: 'right' },
                  { label: 'Extra Disc %', align: 'right' },
                  { label: 'Extra Disc ₹', align: 'right' },
                  { label: 'Taxable', align: 'right' },
                  { label: 'GST %', align: 'right' },
                  { label: 'Line Total', align: 'right' },
                  { label: 'Remove', align: 'right' },
                ]}
                footer={
                  <Button size="sm" onClick={addLine}>
                    <Plus size={14} />
                    <span>Add Another Line</span>
                  </Button>
                }
              >
                {form.lines.map((line, index) => {
                  const { product: prod, quoted: qLine, currentLineQuote, pricePaise, taxable, taxRate, weight } = orderLines[index];
                  const uomOptions = prod
                    ? Array.from(
                        new Map(
                          [
                            ...(prod.baseUnit ? [{ code: prod.baseUnit.shortName, label: `${prod.baseUnit.name} (${prod.baseUnit.shortName})` }] : []),
                            ...(prod.units ?? []).map((u) => ({ code: u.shortName, label: `${u.unitName} (${u.shortName})` })),
                            ...(line.uom ? [{ code: line.uom, label: line.uom }] : []),
                          ].map((u) => [u.code.toLowerCase(), u]),
                        ).values(),
                      )
                    : line.uom
                      ? [{ code: line.uom, label: line.uom }]
                      : [];
                  const selectedUomValue =
                    uomOptions.find((u) => u.code.toLowerCase() === (line.uom || '').toLowerCase())?.code ?? line.uom;
                  const lineTotal = currentLineQuote?.amount ?? taxable * (1 + taxRate / 100);

                  return (
                    <tr key={index}>
                      <td style={{ minWidth: 260 }}>
                        <ProductLookup
                          products={lookupProducts}
                          searchProducts={searchSaleProducts}
                          disabled={!locationValid}
                          purpose="sale"
                          value={line.productCode}
                          fallbackLabel={qLine?.productName || details?.lines.find((dl) => dl.productCode === line.productCode)?.productName}
                          onSelect={(code, p) => selectProductForLine(index, code, p)}
                        />
                        {prod?.hsnSacCode && (
                          <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 3 }}>HSN: {prod.hsnSacCode}</div>
                        )}
                      </td>
                      <td className="sv-num">
                        {(() => { const qty = prod ? stockById.get(prod.id) : undefined; return <span style={{ color: qty == null ? '#64748b' : qty > 0 ? '#15803d' : '#b91c1c', fontWeight: 600 }}>{qty == null ? '—' : qty.toLocaleString('en-IN') + ' ' + (prod?.baseUnit?.shortName ?? prod?.unitShortName ?? '')}</span>; })()}
                      </td>
                      <td style={{ minWidth: 120 }}>
                        <Select
                          aria-label={`UOM ${index + 1}`}
                          required
                          value={selectedUomValue}
                          onChange={(e) => updateLine(index, { uom: e.target.value })}
                        >
                          <option value="">Select UOM</option>
                          {uomOptions.map((u) => (
                            <option key={u.code} value={u.code}>
                              {u.label}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="sv-num" style={{ width: 96 }}>
                        <Input
                          aria-label={`Quantity ${index + 1}`}
                          required
                          type="number"
                          min="0.000001"
                          step="any"
                          style={{ width: 90, textAlign: 'right' }}
                          value={line.quantity || ''}
                          onChange={(e) => updateLine(index, { quantity: e.target.valueAsNumber })}
                        />
                      </td>
                      <td className="sv-num">{formatWeight(weight)}</td>
                      <td className="sv-num">{pricePaise == null ? '—' : currency.format(pricePaise / 100)}</td>
                      <td className="sv-num">
                        <DiscountInput label={`Retailer Discount % ${index + 1}`} max={100} width={82}
                          value={line.discountPercent ?? form.retailerDiscountPercent ?? 0}
                          onValueChange={(value) => updateLine(index, { discountPercent: value })} />
                      </td>
                      <td className="sv-num">
                        <DiscountInput label={`Extra Discount % ${index + 1}`} max={100} width={82}
                          value={line.extraDiscountPercent ?? 0}
                          onValueChange={(value) => updateLine(index, { extraDiscountPercent: value })} />
                      </td>
                      <td className="sv-num">
                        <DiscountInput label={`Extra Discount ₹ ${index + 1}`} width={92}
                          value={line.extraDiscountAmount ?? 0}
                          onValueChange={(value) => updateLine(index, { extraDiscountAmount: value })} />
                      </td>
                      <td className="sv-num">{currency.format(taxable)}</td>
                      <td className="sv-num">{taxRate}%</td>
                      <td className="sv-num"><strong>{currency.format(lineTotal)}</strong></td>
                      <td className="sv-num">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={form.lines.length === 1}
                          aria-label={`Remove line ${index + 1}`}
                          onClick={() => removeLine(index)}
                        >
                          <Trash2 size={14} color="#DC2626" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </DocumentLineEditor>
            </FormSection>

            <div role="status" className="sv-card">
              {currentQuoteError ? <><ErrorState message={currentQuoteError}/><Button size="sm" disabled={!quoteCanRun||busy} onClick={()=>{setQuoteFailure(undefined);setQuoteRetry(n=>n+1);}}>Retry Calculation</Button></> : !currentQuote ? <span>{quoteCanRun?'Recalculating order…':'Complete customer, location and valid product lines to calculate.'}</span> : !formValid ? <span>Calculated selected items only. Complete or remove empty lines before saving.</span> : <span>Order calculation up to date.</span>}
              {staleQuote&&<p className="sv-page-desc">Previous calculated amounts shown below — not the current order total. Saving and invoice conversion are disabled.</p>}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, marginBottom: 24 }}>
              <HsnGstSummaryCard
                rows={formHsnRows}
                note={staleQuote?'Previous calculation — updating or validation required.':'HSN / SAC breakdown includes configured freight treatment.'}
              />
              <DocumentTotals
                rows={[
                  ...(totalWeight ? [{ label: 'Total Weight', value: totalWeight }] : []),
                  { label: 'Subtotal', value: quoteAmount(formTotals?.subtotal) },
                  { label: 'Discount', value: quoteAmount(formTotals?.lineDiscountTotal) },
                  { label: 'Taxable Amount', value: quoteAmount(formTotals?.taxableAmount) },
                  ...((formTotals?.freightAmount ?? 0) > 0 ? [{ label: 'Freight Charges', value: quoteAmount(formTotals?.freightAmount) }] : []),
                  { label: 'Total GST', value: quoteAmount(formTotals && formTotals.cgstTotal + formTotals.sgstTotal + formTotals.igstTotal + formTotals.cessTotal) },
                  { label: 'Round Off', value: quoteAmount(formTotals?.roundOff) },
                ]}
                grandTotalValue={quoteAmount(formTotals?.grandTotal)}
              />
            </div>

            <StickyActionFooter
              left={
                <span style={{ fontSize: 13.5, color: '#475569' }}>
                  {staleQuote?'Previous Grand Total':'Grand Total'}: <strong style={{ color: '#0F172A', fontSize: 16 }}>{quoteAmount(formTotals?.grandTotal)}</strong>
                </span>
              }
              right={
                <>
                  <Button onClick={() => navigate('LIST')}>Cancel</Button>
                  <Button type="submit" disabled={busy || !calculationReady || !(details ? canEdit : canCreate)}>Save Draft</Button>
                  {!orderEntryOnly && canAdvance('INVOICED') && (
                    <Button variant="primary" disabled={busy || !calculationReady} onClick={(e) => save(e as unknown as FormEvent, true)}>
                      <CheckCircle2 size={15} />
                      <span>Convert to Invoice</span>
                    </Button>
                  )}
                </>
              }
            />
          </fieldset>
        </form>
      )}

      {route === 'DETAIL' && details && (() => {
        const savedTotalWeight = formatTotalWeight(details.lines);
        const firstEvent = details.history[0];
        const lastEvent = details.history[details.history.length - 1];
        const linked = (details.linkedInvoices ?? []).filter(i=>i.status==='POSTED');
        const partial = details.fulfillment?.state==='PARTIAL' && details.status==='CONFIRMED';
        const invoiceLink = (id:string, number:string) => onInvoices
          ? <button type="button" className="sv-link-btn" onClick={()=>onInvoices(id)}>{number}</button>
          : <strong>{number}</strong>;
        const invoiceSummary = linked.length > 1
          ? <button type="button" className="sv-link-btn" onClick={()=>document.getElementById('sv-linked-invoices')?.scrollIntoView({block:'center'})}>{linked.length} linked invoices</button>
          : linked.length === 1 ? invoiceLink(linked[0].id,linked[0].invoiceNumber)
          : details.invoiceNumber || (details.fulfillment?.state==='REVIEW'?'Review required':'Not Invoiced');
        const hasInvoiceTotals = linked.length<=1 && details.invoiceGrandTotal !== null && details.invoiceGrandTotal !== undefined;
        return (
          <PageLayout>
            <PageHeader
              group="Sales"
              title={`Sales Order ${details.reference}`}
              description={`${details.retailerName} (${details.retailerCode}) · ${formatDateDisplay(details.orderDate)}`}
              actions={
                <>
                  <BackToListButton label="Back to Orders" onClick={() => navigate('LIST')} />
                  {(!capabilities || capabilities.includes('documents.print')) && (['preview', 'download', 'print'] as const).map(mode => (
                    <Button key={mode} disabled={busy} onClick={() => void perform(async () => {
                      const response = await window.smartVyapar.outputSalesOrder(details.id, mode);
                      if (!response.success) throw new Error(response.error || 'Document action failed.');
                      if (response.data?.completed && mode === 'download') setToast('Sales Order PDF saved.');
                    })}>{mode === 'preview' ? 'Preview PDF' : mode === 'download' ? 'Download PDF' : 'Print'}</Button>
                  ))}
                  {details.invoiceId && onCreateReturn && ['INVOICED', 'DISPATCHED', 'CLOSED'].includes(details.status) && (
                    <Button onClick={() => onCreateReturn(details.invoiceId!)}>Create Sales Return</Button>
                  )}
                  {(details.status === 'INVOICED' || details.status === 'CANCELLED') && (
                    <span className="sv-badge sv-badge-neutral" title="Invoiced and cancelled orders are locked">
                      <Lock size={13} />
                      <span>Order Locked</span>
                    </span>
                  )}
                  {details.status === 'DRAFT' && canEdit && (
                    <Button disabled={busy} onClick={() => edit(details)}>
                      <Pencil size={14} />
                      <span>Edit Draft</span>
                    </Button>
                  )}
                  {actions[details.status]
                    ?.filter(([next]) => !(next==='CANCELLED' && linked.length && !partial) && (!orderEntryOnly || next === 'CONFIRMED') && canAdvance(next))
                    .map(([next, label]) => (
                      <Button
                        key={next}
                        variant={next === 'CANCELLED' ? 'danger' : 'primary'}
                        disabled={busy}
                        onClick={() => {
                          if (next === 'CANCELLED') {
                            setCancellationReason('');
                            setCancelling(true);
                            return;
                          }
                          if (next === 'INVOICED') {
                            setError('');
                            setStockNotice('');
                            setBillQty(details.lines.map((_,i)=>String(details.fulfillment?.lines[i]?.pending??0)));
                            setConfirmInvoiceOrder(details);
                            return;
                          }
                          void perform(async () => {
                            setDetails(await call<SalesOrderDetail>({ action: 'advance', id: details.id, status: next }));
                            setToast(`Order updated to ${next}.`);
                          });
                        }}
                      >
                        {next==='CANCELLED' && partial ? 'Cancel Remaining Qty' : label}
                      </Button>
                    ))}
                </>
              }
            />

            <ErrorState message={error} />

            <RecordHeader
              title={details.reference}
              subtitle={`Order Date: ${formatDateDisplay(details.orderDate)}${details.deliveryDate ? ` · Delivery: ${formatDateDisplay(details.deliveryDate)}` : ''}`}
              status={details.status}
            />

            <SummaryGrid>
              <SummaryCard label="Order Status" value={<StatusBadge status={details.status} />} />
              <SummaryCard label="Customer" value={details.retailerName} hint={details.retailerCode} />
              <SummaryCard label="Order Total" value={currency.format(details.totalPaise / 100)} />
              <SummaryCard
                label="Linked Invoice"
                value={
                  invoiceSummary
                }
              />
            </SummaryGrid>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 16 }}>
              <RecordDetailsCard
                title="Order Information"
                items={[
                  { label: 'Order Reference', value: details.reference },
                  { label: 'Order Date', value: formatDateDisplay(details.orderDate) },
                  { label: 'Delivery Date', value: formatDateDisplay(details.deliveryDate) },
                  { label: 'Branch', value: details.branchName || 'Main Branch' },
                  { label: 'Salesperson', value: details.salesperson || 'Unassigned' },
                  { label: 'Payment Terms', value: details.paymentTerms || '—' },
                  { label: 'Place of Supply', value: details.placeOfSupply || '—' },
                  { label: 'Price Book', value: details.priceBookName || 'Standard Pricing' },
                  {
                    label: 'Linked Invoice',
                    value: invoiceSummary,
                  },
                ]}
              />
              <RecordDetailsCard
                title="Customer & Address Information"
                items={[
                  { label: 'Customer Name', value: details.retailerName },
                  { label: 'Customer Code', value: details.retailerCode },
                  { label: 'Phone', value: details.customerPhone || '—' },
                  { label: 'GSTIN', value: details.customerGstNumber || '—' },
                  { label: 'Billing Address', value: details.billingAddress || '—' },
                  { label: 'Shipping Address', value: details.shippingAddress || details.billingAddress || '—' },
                  { label: 'Notes', value: details.notes || '—' },
                ]}
              />
            </div>

            {details.fulfillment && (() => {
              const facts = details.fulfillment;
              const groups = new Map<string, { ordered:number; billed:number; pending:number; returned:number; net:number; cancelled:number; unknown:boolean }>();
              for (const line of facts.lines) {
                const unit = details.lines[line.position]?.uom || 'Units';
                const group = groups.get(unit) ?? {ordered:0,billed:0,pending:0,returned:0,net:0,cancelled:0,unknown:false};
                group.ordered += line.ordered;
                group.billed += line.invoiced ?? 0;
                group.pending += line.pending ?? 0;
                group.returned += line.returned ?? 0;
                group.net += line.net ?? 0;
                group.cancelled += line.cancelled ?? 0;
                group.unknown ||= line.net==null;
                groups.set(unit,group);
              }
              const totals = Array.from(groups);
              const qty = (n:number) => n.toLocaleString('en-IN',{maximumFractionDigits:6});
              const metric = (key:'ordered'|'billed'|'pending'|'returned'|'net'|'cancelled') =>
                facts.state==='REVIEW' && key!=='ordered' ? '—' :
                totals.map(([unit,g])=><span style={{display:"block"}} key={unit}>{g.unknown && (key==='net'||key==='returned')?'Review':qty(g[key])} {unit}</span>);
              const labels = {PARTIAL_CLOSED:'Partially fulfilled & closed',FULL:'Fully invoiced',PARTIAL:'Partially invoiced',UNBILLED:'Not invoiced',REVIEW:'Review required',CANCELLED:'Cancelled'};
              return <>
              <PageSection title="Order Fulfillment" actions={<StatusBadge status={labels[facts.state]}
                tone={facts.state==='FULL'?'success':facts.state==='REVIEW'||facts.state==='PARTIAL'?'warning':'neutral'}/>}>
                <div className="sv-fulfill-metrics">
                  <div><Package/><div>Ordered<strong>{metric('ordered')}</strong></div></div>
                  <div><FileCheck/><div>Invoiced<strong>{metric('billed')}</strong></div></div>
                  <div><RefreshCw/><div>Returned<strong>{metric('returned')}</strong></div></div>
                  <div><CheckCircle2/><div>Net Fulfilled<strong>{metric('net')}</strong></div></div>
                  <div><Hourglass/><div>Pending Billing<strong>{metric('pending')}</strong></div></div>
                  {facts.state==='PARTIAL_CLOSED' && <div><XCircle/><div>Cancelled<strong>{metric('cancelled')}</strong></div></div>}
                  <div><Link2/><div>Active Invoices<strong>{facts.invoiceCount}</strong></div></div>
                </div>
                {facts.state!=='REVIEW' && facts.state!=='CANCELLED' && totals.map(([unit,g])=>{
                  if(g.unknown) return <p key={unit}>Review historical return allocations for {unit}.</p>;
                  const percent = g.ordered>0 ? Math.min(100,100*g.net/g.ordered) : 0;
                  return <div key={unit} className="sv-fulfill-progress">
                    <div><strong>{percent.toFixed(2)}% net fulfilled</strong> · {qty(g.net)} of {qty(g.ordered)} {unit}</div>
                    <progress aria-label={'Net fulfilled '+unit} max={100} value={percent}/>
                  </div>;
                })}
              {facts.state==='REVIEW'&&<p role="status" style={{color:'var(--sv-text-secondary)'}}>Historical invoice allocation or status needs reconciliation. Quantities are not inferred.</p>}
              <DataTable rows={facts.lines} rowKey={l=>String(l.position)} columns={[
                {key:'product',header:'Product',render:l=>{
                  const item=details.lines[l.position];
                  return <><strong>{item?.productName || item?.productCode}</strong>
                    <div className="sv-fulfill-meta">{item?.productCode}{item?.hsnSacCode && ' · HSN/SAC '+item.hsnSacCode}</div></>;
                }},
                {key:'uom',header:'UOM',render:l=>details.lines[l.position]?.uom||'—'},
                {key:'ordered',header:'Ordered',align:'right',render:l=>l.ordered},
                {key:'invoiced',header:'Invoiced',align:'right',render:l=>l.invoiced??'—'},
                {key:'returned',header:'Returned',align:'right',render:l=>l.returned??'—'},
                {key:'net',header:'Net Fulfilled',align:'right',render:l=>l.net??'—'},
                {key:'cancelled',header:'Cancelled',align:'right',render:l=>l.cancelled??0},
                {key:'pending',header:'Pending Billing',align:'right',render:l=>l.pending??'—'}
              ]}/>

                <p className="sv-fulfill-meta">Net fulfilled = invoiced − posted returns. Returns do not reopen billing. Cancelled invoices are excluded.</p>
              </PageSection>
              {!!details.linkedInvoices?.length && <PageSection title="Linked Invoices">
                <div className="sv-table-wrap"><table id="sv-linked-invoices" className="sv-table sv-linked-invoices">
                  <thead><tr><th>Invoice Number</th><th>Date</th><th>Qty</th><th>Invoice Amount</th><th>Status</th><th>Actions</th></tr></thead>
                  <tbody>{details.linkedInvoices.map(i=><tr key={i.id}>
                    <td>{invoiceLink(i.id,i.invoiceNumber)}</td><td>{formatDateDisplay(i.invoiceDate)}</td>
                    <td>{i.quantities || '—'}</td><td>{currency.format(i.grandTotal)}</td>
                    <td>{i.status==='POSTED' ? <span style={{background:'#dcfce7',color:'#166534',borderRadius:16,padding:'3px 9px',fontWeight:600}}>Posted</span> : <StatusBadge status={i.status} tone="neutral"/>}</td>
                    <td><div className="sv-page-actions">
                      {onInvoices && <Button disabled={busy} onClick={()=>onInvoices(i.id)}><Eye size={15}/> View Invoice</Button>}
                      {(!capabilities || capabilities.includes('documents.print')) &&
                        <Button disabled={busy} onClick={()=>void perform(async()=>{
                          const response=await window.smartVyapar.outputSalesInvoice(i.id,'preview');
                          if(!response.success) throw Error(response.error || 'Invoice preview failed.');
                        })}><FileText size={15}/> Preview PDF</Button>}
                      {i.status==='POSTED' && onCreateReturn &&
                        <Button disabled={busy} onClick={()=>onCreateReturn(i.id)}>Create Sales Return</Button>}
                    </div></td>
                  </tr>)}</tbody>
                </table></div>
              </PageSection>}
              {!!details.creditNotes?.length && <PageSection title="Linked Credit Notes">
                <div className="sv-table-wrap"><table className="sv-table">
                  <thead><tr><th>Credit Note</th><th>Invoice</th><th>Return Date</th><th>Status</th></tr></thead>
                  <tbody>{details.creditNotes.map(n=><tr key={n.number}>
                    <td>{n.number}</td><td>{n.invoiceNumber}</td><td>{formatDateDisplay(n.date)}</td>
                    <td>{n.status==='POSTED'?'Posted':'Cancelled'}</td>
                  </tr>)}</tbody>
                </table></div>
              </PageSection>}
              </>;
            })()}

            <TransactionLayout
              main={
                <PageSection title="Line Items">
                  <DataTable
                    columns={[
                      {
                        key: 'productCode',
                        header: 'Product',
                        render: (l) => (
                          <div>
                            <strong>{l.productName || l.productCode}</strong>
                            <div style={{ fontSize: 12, color: 'var(--sv-text-secondary)' }}>{l.productCode}{l.hsnSacCode?.trim() && ' · HSN/SAC: '+l.hsnSacCode.trim()}</div>
                          </div>
                        ),
                      },
                      { key: 'uom', header: 'UOM', render: (l) => l.uom },
                      { key: 'quantity', header: 'Qty', align: 'right', render: (l) => l.quantity },
                      { key: 'weight', header: 'Wt', align: 'right', render: formatWeight },
                      {
                        key: 'rate',
                        header: 'Unit Rate',
                        align: 'right',
                        render: (l) => (l.pricePaise !== undefined ? currency.format(l.pricePaise / 100) : '—'),
                      },
                      {
                        key: 'discount',
                        header: 'Discount',
                        align: 'right',
                        render: (l) => {
                          const d1 = l.discountPercent ?? 0;
                          const d2 = l.extraDiscountPercent ?? 0;
                          const flat = l.extraDiscountAmount ?? 0;
                          const parts = [
                            d1 ? `${d1}%` : '',
                            d2 ? `${d2}%` : '',
                            flat ? currency.format(flat) : '',
                          ].filter(Boolean);
                          return parts.length ? parts.join(' + ') : '—';
                        },
                      },
                      {
                        key: 'gst',
                        header: 'GST',
                        align: 'right',
                        render: (l) => (l.gstRate !== undefined ? `${l.gstRate}%` : '—'),
                      },
                      {
                        key: 'total',
                        header: 'Line Total',
                        align: 'right',
                        render: (l) => {
                          if (l.pricePaise === undefined) return '—';
                          const { taxable } = calculateOrderLineAmounts(l, l.pricePaise);
                          return <strong>{currency.format(taxable)}</strong>;
                        },
                      },
                    ]}
                    rows={details.lines}
                    rowKey={(l, i) => `${l.productCode}-${i}`}
                  />
                </PageSection>
              }
              summary={
                <FinancialSummary
                  title={hasInvoiceTotals ? 'Invoiced Financial Summary' : 'Order Summary'}
                  footer={savedTotalWeight && <div className="sv-summary-line"><span>Total Weight</span><strong>{savedTotalWeight}</strong></div>}
                  rows={
                    hasInvoiceTotals
                      ? [
                          { label: 'Subtotal', value: details.invoiceSubtotal ?? 0 },
                          { label: 'Total Discount', value: details.invoiceDiscountTotal ?? 0, muted: true },
                          { label: 'Taxable Amount', value: details.invoiceTaxableAmount ?? 0 },
                          ...((details.freightAmount ?? 0) > 0 ? [{ label: 'Freight Charges', value: details.freightAmount ?? 0 }] : []),
                          { label: 'CGST', value: details.invoiceCgstTotal ?? 0 },
                          { label: 'SGST', value: details.invoiceSgstTotal ?? 0 },
                          { label: 'IGST', value: details.invoiceIgstTotal ?? 0 },
                          { label: 'Cess', value: details.invoiceCessTotal ?? 0 },
                          { label: 'Round Off', value: details.invoiceRoundOff ?? 0, muted: true },
                          { label: 'Grand Total', value: details.invoiceGrandTotal ?? 0, highlight: true },
                        ]
                      : [
                          { label: 'Retailer Discount (%)', value: details.retailerDiscountPercent ?? 0, muted: true },
                          ...((details.freightAmount ?? 0) > 0 ? [{ label: 'Freight Charges', value: details.freightAmount ?? 0 }] : []),
                          ...((details.freightTaxAmount ?? 0) > 0 ? [{ label: 'Freight GST', value: details.freightTaxAmount ?? 0 }] : []),
                          { label: 'Round Off', value: details.roundOff ?? 0, muted: true },
                          { label: 'Quoted Order Total', value: details.totalPaise / 100, highlight: true },
                        ]
                  }
                />
              }
            />

            <HsnGstSummaryCard
              rows={buildHsnGstSummary({
                lines: details.lines.map((l) => {
                  const { taxable } = calculateOrderLineAmounts(l, l.pricePaise ?? 0);
                  const gstRate = l.gstRate ?? 0;
                  const taxAmt = (taxable * gstRate) / 100;
                  const isInterstate = Boolean(details.invoiceIgstTotal && details.invoiceIgstTotal > 0);
                  return {
                    hsnSac: l.hsnSacCode?.trim() || '—',
                    gstRate,
                    taxableAmount: taxable,
                    cgstAmount: isInterstate ? 0 : taxAmt / 2,
                    sgstAmount: isInterstate ? 0 : taxAmt / 2,
                    igstAmount: isInterstate ? taxAmt : 0,
                    cessAmount: 0,
                  };
                }),
                freight: (details.freightAmount ?? 0) > 0
                  ? {
                      freightAmount: details.freightAmount ?? 0,
                      freightTaxTreatment: details.freightTaxTreatment ?? shopFreightConfig.freightTaxTreatment,
                      freightSacCode: shopFreightConfig.freightSacCode,
                      freightGstRate: shopFreightConfig.freightGstRate,
                      isInterstate: Boolean(details.invoiceIgstTotal && details.invoiceIgstTotal > 0),
                    }
                  : undefined,
                config: shopFreightConfig,
              })}
            />

            <RecordDetailsCard
              title="System & Audit Information"
              items={[
                { label: 'Created By', value: firstEvent?.actor || 'System' },
                {
                  label: 'Created Date & Time',
                  value: formatDateTimeDisplay(firstEvent?.occurredAt || details.createdAt || null),
                },
                { label: 'Last Modified By', value: lastEvent?.actor || 'System' },
                {
                  label: 'Last Modified Date & Time',
                  value: formatDateTimeDisplay(lastEvent?.occurredAt || details.createdAt || null),
                },
              ]}
            />

            {cancelling && ['DRAFT', 'CONFIRMED'].includes(details.status) && (
              <Modal open title={partial?'Cancel Remaining Qty':'Cancel Sales Order'} maxWidth={560} onClose={()=>{if(!busy)setCancelling(false);}}>
                <ErrorState message={error}/>
                {partial && <>
                  <p>This closes all unbilled quantities. Posted invoices, stock and ledger entries stay unchanged.</p>
                  <div style={{maxHeight:'32vh',overflow:'auto'}}>
                    {details.fulfillment?.lines.filter(l=>(l.pending??0)>0).map(l=><p key={l.position}>
                      {details.lines[l.position].productCode} · <strong>{l.pending} {details.lines[l.position].uom}</strong>
                    </p>)}
                  </div>
                </>}
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void perform(async () => {
                      setDetails(
                        await call<SalesOrderDetail>({
                          action: 'advance',
                          id: details.id,
                          status: 'CANCELLED',
                          reason: cancellationReason,
                          closeBalance:partial?{active:linked.length,history:details.linkedInvoices?.length??0}:undefined,
                        }),
                      );
                      setCancelling(false);
                      setToast(partial?'Remaining quantities cancelled. Order closed.':'Sales order cancelled.');
                    });
                  }}
                >
                  <FormField label="Cancellation Reason" required>
                    <Input
                      required
                      maxLength={500}
                      placeholder="Provide reason for cancellation…"
                      value={cancellationReason}
                      onChange={(event) => setCancellationReason(event.target.value)}
                    />
                  </FormField>
                  <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                    <Button type="submit" variant="danger" disabled={busy || !cancellationReason.trim()}>
                      {partial?'Cancel Remaining Qty':'Confirm Cancellation'}
                    </Button>
                    <Button type="button" disabled={busy} onClick={() => setCancelling(false)}>Keep Order</Button>
                  </div>
                </form>
              </Modal>
            )}

            <PageSection title="Order History & Activity Timeline">
              <ActivityTimeline
                items={details.history.map((event, index) => ({
                  id: `${event.status}-${index}`,
                  action: event.reason?.startsWith('Remaining quantity cancelled: ') ? 'Remaining quantity cancelled' : event.reason?.startsWith('Invoice cancelled ') ? 'Invoice cancelled · Order reopened'
                    : event.reason?.startsWith('Partial invoice ') ? 'Partial invoice posted' : `Status changed to ${event.status}`,
                  status: event.status,
                  timestamp: event.occurredAt,
                  actor: event.actor || 'System',
                  reference: details.invoiceNumber && event.status === 'INVOICED' ? details.invoiceNumber : undefined,
                  description: event.reason || undefined,
                }))}
              />
            </PageSection>

            {confirmInvoiceOrder && (() => {
              const order = confirmInvoiceOrder;
              const draft = order.status==='DRAFT';
              const rows = order.lines.map((line,i)=>{
                const fact = order.fulfillment?.lines[i];
                const pending = fact?.pending ?? 0;
                const qty = Number(billQty[i]);
                const invalid = !billQty[i]?.trim() || !Number.isFinite(qty) || qty<0 || qty>pending;
                const left = Number((pending-qty).toFixed(6));
                return {line,pending,invalid,left,billed:fact?.invoiced??0,qty,
                  gross:invalid?0:Math.round((line.pricePaise??0)*qty)};
              });
              const selected = rows.filter(r=>!r.invalid && r.qty>0).length;
              const invalid = rows.some(r=>r.invalid);
              const gross = rows.reduce((sum,r)=>sum+r.gross,0)/100;
              const editable = !busy && !draft;
              return <Modal open title={'Convert to Invoice · '+order.reference}
                maxWidth={1060} onClose={()=>{if(!busy)setConfirmInvoiceOrder(null);}}>
              <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap',padding:'12px 16px',background:'#eff6ff',borderRadius:8,marginBottom:14}}>
                <div><strong style={{fontSize:16,color:'#153762'}}>{order.retailerName}</strong>
                  <div style={{marginTop:4,color:'#475569'}}>{order.retailerCode} · {order.stockLocationName || 'Order warehouse'}</div>
                </div>
                {!draft && <div className="sv-page-actions">
                  <Button type="button" disabled={!editable} onClick={()=>void perform(async()=>{
                    setStockNotice('');
                    const result=await call<{order:SalesOrderDetail;quantities:number[]}>({
                      action:'preview',id:order.id,input:order,fillAvailable:true
                    });
                    setDetails(result.order);
                    setConfirmInvoiceOrder(result.order);
                    setBillQty(result.quantities.map(String));
                    setStockNotice(result.quantities.some(q=>q>0)
                      ? 'Filled from available stock in order line sequence. Stock is checked again at posting.'
                      : 'No pending quantity can be billed from this warehouse.');
                  })}>Fill Available Stock</Button>
                  <Button type="button" disabled={!editable} onClick={()=>{setStockNotice('');setBillQty(rows.map(r=>String(r.pending)));}}>Fill Pending Qty</Button>
                  <Button type="button" disabled={!editable} onClick={()=>{setStockNotice('');setBillQty(rows.map(()=>'0'));}}>Clear All</Button>
                </div>}
              </div>
              {stockNotice && <p role="status">{stockNotice}</p>}
              <p>{draft?'Confirm this order first to split billing.':'Enter the quantity to invoice now. Use 0 to leave a product pending.'}</p>
              <ErrorState message={error}/>
              <form onSubmit={event=>{
                event.preventDefault();
                if (busy || invalid || !selected) return;
                void perform(async()=>{
                  const updated = await call<SalesOrderDetail>({
                    action:'advance', id:confirmInvoiceOrder.id, status:'INVOICED',
                    selection:{expectedHistoryCount:confirmInvoiceOrder.linkedInvoices?.length, expectedCount:confirmInvoiceOrder.fulfillment?.invoiceCount??0, quantities:billQty.map(Number)}
                  });
                  setDetails(updated);
                  setConfirmInvoiceOrder(null);
                  setRefresh(v=>v+1);
                  const invoices=updated.linkedInvoices??[];
                  setToast('Credit invoice '+(invoices[invoices.length-1]?.invoiceNumber??'')+' posted.');
                });
              }}>
                <div style={{maxHeight:'42vh',overflow:'auto',border:'1px solid #dbe3ee',borderRadius:8}}>
                  <table style={{borderCollapse:'collapse',width:'100%',minWidth:760,fontSize:14,fontVariantNumeric:'tabular-nums',textAlign:'right'}}>
                    <thead><tr>{['Product / UOM','Rate','Ordered','Invoiced','Pending','Invoice Qty','Remaining'].map((title,i)=>
                      <th key={title} scope="col" style={{position:'sticky',top:0,zIndex:1,background:i===5?'#dbeafe':'#f1f5f9',color:'#334155',textAlign:i?'right':'left',padding:'12px 10px',whiteSpace:'nowrap'}}>{title}</th>)}</tr></thead>
                    <tbody>{rows.map(({line,pending,billed,invalid:leftInvalid,left},i)=>
                      <tr key={i} style={{borderTop:'1px solid #e2e8f0',background:i%2?'#f8fafc':'white'}}>
                        <td style={{padding:12,textAlign:'left',minWidth:165,maxWidth:290,overflowWrap:'anywhere'}}>
                          <strong>{line.productName||line.productCode}</strong>
                          <div style={{fontSize:12,marginTop:4,color:'#52647b'}}>{line.productCode} · {line.uom}</div>
                        </td>
                        {[currency.format((line.pricePaise??0)/100),line.quantity,billed,pending].map((value,j)=>
                          <td key={j} style={{padding:10,whiteSpace:'nowrap',fontWeight:j===3?700:400}}>{value}</td>)}
                        <td style={{padding:10,width:130,background:'#eff6ff'}}>
                          <Input aria-label={'Invoice quantity '+line.productCode} aria-invalid={leftInvalid}
                            type="number" required min={0} max={pending} step="any" disabled={!pending||!editable}
                            style={{width:'100%',minWidth:85,textAlign:'right',fontWeight:700}}
                            value={billQty[i]} onFocus={e=>e.currentTarget.select()}
                            onChange={e=>{const value=e.target.value;setStockNotice('');setBillQty(prev=>prev.map((q,j)=>i===j?value:q));}}/>
                          {leftInvalid && <small role="alert" style={{color:'#b91c1c'}}>Enter 0 to {pending}</small>}
                        </td>
                        <td style={{padding:12,fontWeight:700,color:left?'#92400e':'#047857'}}>{leftInvalid?'—':left}</td>
                      </tr>)}</tbody>
                  </table>
                </div>
                <div aria-live="polite" style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:12,padding:'16px 0',borderBottom:'1px solid #e2e8f0'}}>
                  <strong>{selected} of {rows.length} lines selected · {invalid?'Check quantities':!selected?'No items selected':rows.some(r=>r.left>0)?'Partial invoice':'Full remaining balance'}</strong>
                  <div style={{textAlign:'right'}}>Gross amount <strong style={{fontSize:20,color:'#153762',marginLeft:8}}>{invalid?'—':currency.format(gross)}</strong>
                    <div style={{fontSize:12,color:'#52647b'}}>Before discounts, tax and freight</div>
                  </div>
                </div>
                <div style={{display:'flex',justifyContent:'space-between',gap:12,alignItems:'center',flexWrap:'wrap',paddingTop:14}}>
                  <span style={{color:'#475569'}}>Posting deducts stock and updates the customer ledger.</span>
                  <div className="sv-page-actions">
                    <Button type="button" disabled={busy} onClick={()=>setConfirmInvoiceOrder(null)}>Cancel</Button>
                    <Button type="submit" variant="primary" disabled={busy||invalid||!selected}>{busy?'Posting…':'Post Credit Invoice'}</Button>
                  </div>
                </div>
              </form>
            </Modal>;
            })()}
          </PageLayout>
        );
      })()}
    </section>
  );
}
