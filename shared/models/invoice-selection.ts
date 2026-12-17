import type { InvoiceSelection, SalesOrderDetail } from './sales-order';
import { allocatePartialPaise } from './partial-order-allocation';

export function planOrderInvoice(order: SalesOrderDetail, selection?: InvoiceSelection) {
  const facts = order.fulfillment;
  if (!facts || !['UNBILLED','PARTIAL'].includes(facts.state) || facts.lines.length !== order.lines.length)
    throw Error('Review order fulfillment before billing.');
  if (selection !== undefined && (!selection || selection.expectedCount !== facts.invoiceCount ||
      (selection.expectedHistoryCount ?? selection.expectedCount) !== (order.linkedInvoices?.length ?? facts.invoiceCount) ||
      !Array.isArray(selection.quantities) || selection.quantities.length !== order.lines.length))
    throw Error('Order changed. Reopen the order before billing.');
  const positions: number[] = [];
  let complete = true;
  const lines = order.lines.flatMap((line, index) => {
    const fact = facts.lines[index];
    const quantity = selection === undefined ? fact.pending : selection.quantities[index];
    if (fact.position !== index || fact.pending === null || fact.invoiced === null ||
        typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity < 0 || quantity > fact.pending)
      throw Error('Enter quantities within the pending balance.');
    if (quantity !== fact.pending) complete = false;
    if (!quantity) return [];
    positions.push(index);
    // A cancelled middle split can leave a rounding penny on a surviving invoice.
    const total = Math.round((line.extraDiscountAmount ?? 0)*100);
    const used = order.billedDiscountPaise?.[index] ?? 0;
    const share = allocatePartialPaise(total,line.quantity,fact.invoiced,quantity);
    const remaining = total-used;
    if (remaining<0) throw Error('Review the existing invoice discounts.');
    const extraDiscountAmount = (quantity===fact.pending ? remaining : Math.min(remaining,share))/100;
    // Saved weight is the total for the original line in its original unit.
    const weight = line.weight == null || quantity === line.quantity
      ? line.weight
      : line.weight * (quantity / line.quantity);
    return [{...line, quantity, extraDiscountAmount, weight}];
  });
  if (!lines.length) throw Error('Select at least one quantity.');
  if (!complete && order.status !== 'CONFIRMED') throw Error('Confirm the order before partial billing.');
  return {positions, complete, lines, freightAmount: order.linkedInvoices?.some(i=>i.status==='POSTED' && (i.freightAmount??0)>0)
    ? 0 : order.freightAmount};
}
