import { selectAvailableQuantities } from '../../shared/models/partial-order-allocation';
import { planOrderInvoice } from '../../shared/models/invoice-selection';
import type { InvoiceSelection } from '../../shared/models/sales-order';
import { calculateLineWeight } from '../../shared/models/weight';
import { calculateSalesLineDiscount } from '../../shared/models/sales-line-discount';
import { randomUUID } from 'crypto';
import {parseQuickSalesCsv} from './import/quick-sales-csv';
import type {QuickSalesCsvResult} from '../../shared/models/sales-order';
import { getDatabaseConnection } from '../database/database-connection';
import { inventoryWriteBranchId, inventoryWriteLocationId } from '../database/repositories/inventory-branch-scope';
import { InventoryTransactionRepository } from '../database/repositories/inventory-transaction.repository';
import { CustomerRepository } from '../database/repositories/customer.repository';
import { ProductRepository } from '../database/repositories/product.repository';
import { SalesOrderRepository } from '../database/repositories/sales-order.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import { UnitOfMeasureRepository } from '../database/repositories/unit-of-measure.repository';
import { SalesOrderInput, SalesOrderLine, SalesOrderStatus, SalesOrderScope } from '../../shared/models/sales-order';
import { resolvePlaceOfSupply } from '../../shared/models/indian-states';
import { POSCartLineInput } from '../../shared/types/pos';
import { ConversionEngineService } from './conversion-engine.service';
import { InventoryService } from './inventory.service';
import { SalesPriceResolutionService } from './sales-price-resolution.service';
import { SalesService } from './sales.service';

const transitions: Record<SalesOrderStatus, SalesOrderStatus[]> = {
  DRAFT: ['INVOICED', 'CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['INVOICED', 'CANCELLED'],
  INVOICED: ['DISPATCHED'],
  DISPATCHED: ['CLOSED'],
  CLOSED: [],
  CANCELLED: [],
};

const code = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
const isDate = (value: string) => {
  const date = new Date(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export class SalesOrderService {
  private readonly orders = new SalesOrderRepository();
  private readonly shop = new ShopRepository();
  private readonly customers = new CustomerRepository();
  private readonly products = new ProductRepository();
  private readonly units = new UnitOfMeasureRepository();
  private readonly pricing = new SalesPriceResolutionService();
  private readonly conversion = new ConversionEngineService();

  list(search: string, page: number, status: string, scope?: SalesOrderScope,filters?:import('../../shared/models/monthly-transactions').SalesListFilters) {
    return this.orders.list(this.shopId(), search.trim().toLowerCase(), page, status, scope,filters);
  }
  monthly(year:number,scope:SalesOrderScope){return this.orders.monthly(this.shopId(),year,scope);}

  get(id: string, scope?: SalesOrderScope) {
    return this.orders.get(this.shopId(), id, scope);
  }

  quickCsv(csv:string,input:SalesOrderInput,existingId?:string,scope:SalesOrderScope={}):QuickSalesCsvResult {
    const shopId=this.shopId();
    inventoryWriteLocationId(shopId,scope.branchScope,'allowSales',input.stockLocationId);
    if(existingId&&this.get(existingId,scope).status!=='DRAFT')throw new Error('Only draft orders can be edited.');
    const customer=this.customers.findByNormalizedCode(shopId,input.retailerCode.trim().toLowerCase());
    if(!customer?.isActive||customer.isWalkIn||(scope.customerIds!==undefined&&!scope.customerIds.includes(customer.id)))throw new Error('Select an available active retailer.');
    const discount=input.retailerDiscountPercent??customer.defaultDiscountPercent??0;
    if(!Number.isFinite(discount)||discount<0||discount>100)throw new Error('Enter a valid retailer discount.');
    return {rows:parseQuickSalesCsv(csv).map(row=>{
      if(row.error)return row;
      const product=this.products.findByNormalizedCode(code(row.productCode));
      if(!product?.isActive)return {...row,error:'Product code not found or inactive.'};
      // Match the manual order's base-UOM product selection. User can change UOM after upload.
      const unit=this.units.findById(product.primaryUnitId);
      if(!unit?.isActive)return {...row,error:'Product has no active base UOM.'};
      const quantity=Number(row.quantity);
      if(quantity!==Number(quantity.toFixed(unit.decimalAllowed?unit.decimalPlaces:0)))return {...row,error:'Quantity precision is invalid for '+unit.shortName+'.'};
      return {...row,line:{productCode:product.productCode,uom:unit.shortName,quantity,discountPercent:discount,extraDiscountPercent:0,extraDiscountAmount:0},
        product:{id:product.id,productCode:product.productCode,name:product.name,unitShortName:unit.shortName,hsnSacCode:product.hsnSacCode,sellingPrice:product.cachedSellingPrice,weight:product.weight,weightUnit:product.weightUnit}};
    })};
  }

  preview(input: SalesOrderInput, existingId?: string, pricingDate = input.orderDate, scope: SalesOrderScope = {}, requireFullStock = false) {
    return this.quote(input, existingId, pricingDate, scope, requireFullStock);
  }

  private quote(input: SalesOrderInput, existingId: string | undefined, pricingDate: string,
      scope: SalesOrderScope, requireFullStock: boolean, savedRates?: number[]) {
    const shopId = this.shopId();
    inventoryWriteBranchId(shopId, scope.branchScope);
    const existingOrder = existingId ? this.orders.get(shopId, existingId, scope) : undefined;
    const stockLocationId = inventoryWriteLocationId(
      shopId,
      scope.branchScope,
      'allowSales',
      input.stockLocationId ?? existingOrder?.stockLocationId,
    );
    const inventoryTx = new InventoryTransactionRepository(scope.branchScope);
    const customer = this.customers.findByNormalizedCode(shopId, input.retailerCode.trim().toLowerCase());
    if (!customer?.isActive || customer.isWalkIn ||
        (scope.customerIds !== undefined && !scope.customerIds.includes(customer.id))) {
      throw new Error('Retailer code must identify an available active retailer.');
    }
    const reference = input.reference.trim();
    if (!reference || reference.length > 100) throw new Error('An order reference of up to 100 characters is required.');
    if (this.orders.duplicate(shopId, customer.id, reference, existingId)) {
      throw new Error(scope.ownerUserIds ? 'Order reference is unavailable for this retailer.' : 'Order reference already exists for this retailer.');
    }
    if (!isDate(input.orderDate)) throw new Error('Enter a valid order date.');
    if (input.deliveryDate && (!isDate(input.deliveryDate) || input.deliveryDate < input.orderDate)) {
      throw new Error('Delivery date must be on or after the order date.');
    }
    let placeOfSupply: string | null = null;
    if (input.placeOfSupply && input.placeOfSupply.trim()) {
      placeOfSupply = resolvePlaceOfSupply(input.placeOfSupply);
      if (!placeOfSupply) {
        throw new Error(`Invalid Place of Supply "${input.placeOfSupply}". Choose a valid Indian state or GST code.`);
      }

    }
    if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > 500) {
      throw new Error('An order must contain 1 to 500 lines.');
    }

    const baseByProduct = new Map<string, number>();
    const cart: POSCartLineInput[] = [];
    const lines: SalesOrderLine[] = input.lines.map((line, index) => {
      try {
        const product = this.products.findByNormalizedCode(code(line.productCode));
        if (!product?.isActive) throw new Error(`Unknown or inactive product "${line.productCode}".`);
        const unit = this.units.findByNormalizedShortName(code(line.uom));
        if (!unit?.isActive) throw new Error('UOM must identify an active unit.');
        const mapping = unit.id === product.primaryUnitId ? { conversionFactor: 1 } : getDatabaseConnection()
          .prepare('SELECT conversionFactor FROM ProductUOM WHERE productId = ? AND uomId = ? AND isActive = 1 AND salesAllowed = 1')
          .get(product.id, unit.id) as { conversionFactor: number } | undefined;
        if (!mapping) throw new Error('This product cannot be sold in the selected UOM.');
        const { quantity } = line;
        if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1e9 ||
            quantity !== Number(quantity.toFixed(unit.decimalAllowed ? unit.decimalPlaces : 0))) {
          throw new Error('Quantity is outside the range or precision permitted for this UOM.');
        }
        const base = this.conversion.convertToBaseQuantity(quantity, mapping.conversionFactor, unit.decimalAllowed, unit.decimalPlaces);
        if (base <= 0) throw new Error('Quantity rounds to zero in the base unit.');
        const required = (baseByProduct.get(product.id) ?? 0) + base;
        baseByProduct.set(product.id, required);
        const available = product.trackInventory
          ? inventoryTx.currentSellableStock(shopId, product.id, stockLocationId)
          : 0;
        if (requireFullStock && product.trackInventory && required - available > 1e-6) throw new Error(`Insufficient stock. Available base quantity: ${available}.`);
        const pricePaise = savedRates ? savedRates[index] : Math.round(this.pricing.resolvePrice({
          shopId, customerId: customer.id, productId: product.id, uomId: unit.id, draftDate: pricingDate
        }).sellingPrice * 100);
        if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) throw Error('Invalid saved order rate.');
        if (line.uploadedRate !== undefined && (!Number.isFinite(line.uploadedRate) || line.uploadedRate < 0 ||
            Math.abs(line.uploadedRate - pricePaise / 100) > 1e-8)) throw new Error('Selling rate differs from the configured price.');
        const rawDiscPct = line.discountPercent ?? input.retailerDiscountPercent ?? customer.defaultDiscountPercent ?? 0;
        const rawExtraPct = line.extraDiscountPercent ?? 0;
        const rawExtraAmount = line.extraDiscountAmount ?? 0;
        if (!Number.isFinite(rawExtraAmount) || rawExtraAmount < 0 ||
            !Number.isFinite(rawDiscPct) || !Number.isFinite(rawExtraPct) || rawDiscPct < 0 || rawExtraPct < 0) {
          throw new Error('Enter valid non-negative discounts.');
        }
        const discPct = Math.min(100, rawDiscPct);
        const extraDiscPct = Math.min(100, rawExtraPct);
        const effectiveDiscPct = Math.min(100, discPct + extraDiscPct);
        const extraDiscAmount = Math.round(rawExtraAmount * 100) / 100;
        const discountType = effectiveDiscPct > 0 || extraDiscAmount > 0 ? 'PERCENT' : 'NONE';
        const { grossPaise, discountPaise } = calculateSalesLineDiscount(
          pricePaise, quantity, discountType, effectiveDiscPct, extraDiscAmount,
        );
        if (discountPaise > grossPaise) {
          throw new Error('Total line discount cannot exceed line amount.');
        }
        cart.push({
          productId: product.id,
          unitId: unit.id,
          quantity,
          provisionalUnitPrice: pricePaise / 100,
          provisionalDiscountType: discountType,
          provisionalDiscountValue: effectiveDiscPct,
        });
        return {
          ...line,
          ...calculateLineWeight(product, base),
          productId: product.id,
          productName: product.name,
          unitId: unit.id,
          pricePaise,
          available,
          amount: 0,
          discountPercent: discPct,
          extraDiscountPercent: extraDiscPct,
          extraDiscountAmount: extraDiscAmount,
        };
      } catch (error) {
        throw new Error(`Line ${index + 1}: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    const freightAmount = Math.round(Math.max(0, Number(input.freightAmount ?? 0)) * 100) / 100;
    const calculated = new SalesService(scope.branchScope).calculatePOSCartInMem(shopId, customer.id, cart, 'NONE', 0, freightAmount, lines, placeOfSupply);
    lines.forEach((line, i) => { line.amount = calculated.lines[i].lineTotal; });
    const totalPaise = Math.round(calculated.grandTotal * 100);
    if (!Number.isSafeInteger(totalPaise) || totalPaise < 0) throw new Error('Order total is outside the supported range.');
    // Retailer credit limits are informational only; never block sales orders by credit exposure.
    return {
      shopId,
      stockLocationId,
      customer,
      reference,
      placeOfSupply,
      freightAmount: calculated.freightAmount ?? 0,
      freightTaxTreatment: calculated.freightTaxTreatment ?? null,
      freightSacCode: calculated.freightSacCode ?? null,
      freightUom: calculated.freightUom ?? null,
      freightGstRate: calculated.freightGstRate ?? 0,
      freightCgstAmount: calculated.freightCgstAmount ?? 0,
      freightSgstAmount: calculated.freightSgstAmount ?? 0,
      freightIgstAmount: calculated.freightIgstAmount ?? 0,
      freightTaxAmount: calculated.freightTaxAmount ?? 0,
      roundOff: calculated.roundOff ?? 0,
      calculated,
      totalPaise,
      lines,
      cart,
    };
  }

  save(input: SalesOrderInput, id?: string, actorUserId?: string, actor?: string, scope: SalesOrderScope = {}) {
    return getDatabaseConnection().transaction(() => {
      if (id && this.get(id, scope).status !== 'DRAFT') throw new Error('Only draft orders can be edited.');
      const preview = this.preview(input, id, input.orderDate, scope);
      const orderId = id ?? randomUUID();
      this.orders.save(orderId, preview.shopId, preview.customer.id,
        {
          ...input,
          stockLocationId: preview.stockLocationId,
          reference: preview.reference,
          placeOfSupply: preview.placeOfSupply,
          freightAmount: preview.freightAmount,
          freightTaxTreatment: preview.freightTaxTreatment,
          freightTaxAmount: preview.freightTaxAmount,
          roundOff: preview.roundOff,
        },
        preview.totalPaise, preview.lines, !!id, actorUserId, actor, inventoryWriteBranchId(preview.shopId, scope.branchScope));
      return this.get(orderId, scope);
    }).immediate();
  }

  availableToBill(id:string,scope:SalesOrderScope) {
    const order=this.get(id,scope);
    const shopId=this.shopId();
    const location=inventoryWriteLocationId(shopId,scope.branchScope,'allowSales',order.stockLocationId);
    const inventory=new InventoryTransactionRepository(scope.branchScope);
    if(order.status!=='CONFIRMED' || !order.fulfillment || !['PARTIAL','UNBILLED'].includes(order.fulfillment.state))
      throw Error('Refresh the confirmed order before selecting stock.');
    const stock=new Map<string,number>();
    const lines=order.fulfillment.lines.map(({position,pending})=>{
      const line=order.lines[position];
      const product=this.products.findByNormalizedCode(code(line.productCode));
      const unit=this.units.findByNormalizedShortName(code(line.uom));
      if(!product?.isActive || !unit?.isActive || pending===null) throw Error('Check the order product and unit.');
      const mapping=unit.id===product.primaryUnitId ? {conversionFactor:1} : getDatabaseConnection()
        .prepare('SELECT conversionFactor FROM ProductUOM WHERE productId=? AND uomId=? AND isActive=1 AND salesAllowed=1')
        .get(product.id,unit.id) as {conversionFactor:number}|undefined;
      if(!mapping) throw Error('Sales unit mapping unavailable for '+line.productCode);
      if(product.trackInventory && !stock.has(product.id))
        stock.set(product.id,inventory.currentSellableStock(shopId,product.id,location));
      return {position,productId:product.id,pending,factor:mapping.conversionFactor,
        decimalPlaces:unit.decimalAllowed?unit.decimalPlaces:0,availableBase:stock.get(product.id)??null};
    });
    return {order,quantities:selectAvailableQuantities(lines).map(l=>l.quantity)};
  }

  advance(id: string, status: SalesOrderStatus, actor = 'Desktop', reason?: string, actorUserId?: string, scope: SalesOrderScope = {}, selection?: InvoiceSelection, closeBalance?:{active:number;history:number}) {
    return getDatabaseConnection().transaction(() => {
      inventoryWriteBranchId(this.shopId(), scope.branchScope);
      const order = this.get(id, scope);
      if (!transitions[order.status].includes(status)) throw new Error('Invalid order status transition.');
      const cancellationReason = status === 'CANCELLED' && typeof reason === 'string' ? reason.trim() : '';
      if (status === 'CANCELLED' && (!cancellationReason || cancellationReason.length > 500)) {
        throw new Error('Enter a cancellation reason of up to 500 characters.');
      }
      if (closeBalance !== undefined) {
        if (!closeBalance || status!=='CANCELLED' || order.status!=='CONFIRMED' || order.invoiceId ||
            order.fulfillment?.state!=='PARTIAL' || order.fulfillment.invoiceCount!==closeBalance.active ||
            order.linkedInvoices?.length!==closeBalance.history)
          throw Error('Order changed. Refresh before cancelling the balance.');
        this.orders.advance(id,'CLOSED',null,actor,'Remaining quantity cancelled: '+cancellationReason,actorUserId);
        const closed=this.get(id,scope);
        if (closed.fulfillment?.state!=='PARTIAL_CLOSED') throw Error('Unable to reconcile cancelled quantities.');
        return closed;
      }
      if (order.fulfillment?.state==='REVIEW' || (status==='CANCELLED' && order.linkedInvoices?.some(i=>i.status==='POSTED')))
        throw Error('Reconcile linked invoices before changing this order.');
      let invoiceId = order.invoiceId;
      const sales = new SalesService(scope.branchScope);
      if (status === 'CONFIRMED') this.preview(order, id, order.orderDate, scope);
      if (status === 'INVOICED') {
        const date = new Date().toISOString().slice(0, 10);
        const plan = planOrderInvoice(order, selection);
        const preview = this.quote({...order, lines:plan.lines, freightAmount:plan.freightAmount}, id, date,
          scope, true, plan.lines.map(l=>l.pricePaise ?? NaN));
        const lineIds: string[] = [];
        const draft = sales.createDraftForPOS(preview.shopId, preview.customer.id, undefined, preview.stockLocationId);
        const due = new Date(date);
        due.setUTCDate(due.getUTCDate() + preview.customer.paymentTermsDays);
        const updated = sales.saveDraftFromPOS(draft.id, {
          customerId: preview.customer.id, invoiceDate: date, dueDate: due.toISOString().slice(0, 10),
          invoiceDiscountType: 'NONE', invoiceDiscountValue: 0, placeOfSupply: preview.placeOfSupply,
          freightAmount: preview.freightAmount,
          notes: `Order ${order.reference}${order.notes ? '\n' + order.notes : ''}`, lines: preview.cart,
        }, preview.lines.map((line, index) => ({
          extraDiscountAmount: line.extraDiscountAmount,
          weight: plan.lines[index].weight,
          weightUnit: plan.lines[index].weightUnit,
        })), lineIds);
        const payments = updated.cart.grandTotal > 0 ? [{ paymentMode: 'CREDIT', amount: updated.cart.grandTotal }] : [];
        if (lineIds.length !== plan.lines.length) throw Error('Invoice lines changed.');
        const positions = new Map(lineIds.map((key,i)=>[key,plan.positions[i]] as const));
        const posted = sales.postSale(draft.id, payments, updated.version, undefined, {id, positions}).invoice;
        const db = getDatabaseConnection();
        if (plan.complete) {
          // The existing invoiceId trigger creates the final link.
          this.orders.advance(id, 'INVOICED', posted.id, actor, null, actorUserId);
        } else {
          db.prepare("INSERT INTO SalesOrderInvoiceLink(orderId,invoiceId,source) VALUES (?,?,'FULFILLMENT')").run(id,posted.id);
          db.prepare("UPDATE SalesOrder SET modifiedByUserId=COALESCE(?,modifiedByUserId) WHERE id=?").run(actorUserId??null,id);
          db.prepare("INSERT INTO SalesOrderEvent(orderId,status,actor,reason) VALUES (?,'CONFIRMED',?,?)")
            .run(id,actor,'Partial invoice '+posted.invoiceNumber);
        }
        const allocate = db.prepare(`INSERT INTO SalesOrderInvoiceAllocation
          (orderId,orderLinePosition,invoiceId,invoiceLineId,quantity) VALUES (?,?,?,?,?)`);
        plan.lines.forEach((l,i)=>allocate.run(id,plan.positions[i],posted.id,lineIds[i],l.quantity));
        const result = this.get(id,scope);
        if (result.fulfillment?.state !== (plan.complete?'FULL':'PARTIAL')) throw Error('Fulfillment mismatch.');
        return result;
      }
      if (status === 'DISPATCHED' && (!invoiceId || sales.getDraft(invoiceId).invoice.status !== 'POSTED')) {
        throw new Error('Dispatch requires a posted invoice.');
      }
      this.orders.advance(id, status, invoiceId, actor, cancellationReason || null, actorUserId);
      return this.get(id, scope);
    }).immediate();
  }

  private shopId(): string {
    const shop = this.shop.getShop();
    if (!shop) throw new Error('Set up the distributor profile before creating orders.');
    return shop.id;
  }
}
