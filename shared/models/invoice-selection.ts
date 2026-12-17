import type { InvoiceSelection, SalesOrderDetail } from './sales-order';
import { allocatePartialPaise } from './partial-order-allocation';

export function planOrderInvoice(order: SalesOrderDetail, selection?: InvoiceSelection) {
  const facts = order.fulfillment;
  if (!facts || !['UNBILLED','PARTIAL'].includes(facts.state) || facts.lines.length !== order.lines.length)
    throw Error('Review order fulfillment before billing.');
  if (selection !== undefined && (!selection || selection.expectedCount !== facts.invoiceCount ||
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
    const extraDiscountAmount = allocatePartialPaise(Math.round((line.extraDiscountAmount ?? 0)*100),
      line.quantity, fact.invoiced, quantity)/100;
    return [{...line, quantity, extraDiscountAmount}];
  });
  if (!lines.length) throw Error('Select at least one quantity.');
  if (!complete && order.status !== 'CONFIRMED') throw Error('Confirm the order before partial billing.');
  return {positions, complete, lines, freightAmount: facts.invoiceCount ? 0 : order.freightAmount};
}
