import {changeDue,useAdvance} from '../database/repositories/retailer-settlement';
import {allocate} from '../../shared/models/distributor';
import { inventoryReadBranchIds, inventoryWriteBranchId, type InventoryBranchScope } from '../database/repositories/inventory-branch-scope';
import { randomUUID } from 'crypto';
import { getDatabaseConnection } from '../database/database-connection';
import { ShopRepository } from '../database/repositories/shop.repository';
import { SupplierLedgerRepository } from '../database/repositories/supplier-ledger.repository';
import { SupplierRepository } from '../database/repositories/supplier.repository';
import { BANK_MODES, BankingRequest, BankingWorkspace } from '../../shared/models/dms-banking';
import { CustomerLedgerRepository } from '../database/repositories/customer-ledger.repository';
import { SalesService } from './sales.service';

export interface BankingScope {
  customerIds?: readonly string[];
  accountIds?: string[];
  accountKinds?: ('CASH' | 'BANK')[];
  customerBalances?: boolean;
  supplierBalances?: boolean;
}

// Reversals inherit the customer from their original movement. All source joins
// are bound to the movement's company and branch.
const customerMovementSources = `
  LEFT JOIN BankMovement original ON original.id = m.reversalOf
    AND original.accountId = m.accountId AND original.branchId = m.branchId
  LEFT JOIN SalesPayment payment ON payment.id = COALESCE(original.paymentId, m.paymentId)
  LEFT JOIN SalesInvoice invoice ON invoice.id = payment.salesInvoiceId AND invoice.shopId = a.shopId AND invoice.branchId = m.branchId
  LEFT JOIN SalesReturn refund ON refund.id = COALESCE(original.salesReturnId, m.salesReturnId)
    AND refund.shopId = a.shopId AND refund.branchId = m.branchId
  LEFT JOIN CustomerLedgerEntry receiptSource ON receiptSource.id = COALESCE(original.customerReceiptId, m.customerReceiptId)
    AND receiptSource.shopId = a.shopId AND receiptSource.branchId = m.branchId
`;
const customerMovementFilter = `
  COALESCE(invoice.customerId, refund.customerId, receiptSource.customerId) IN (SELECT value FROM json_each(?))
`;

export class DmsBankingService {
  private readonly shops = new ShopRepository();
  private readonly sales: SalesService;
  private readonly suppliers: SupplierRepository;
  private readonly ledger: SupplierLedgerRepository;
  constructor(private readonly branchScope?: InventoryBranchScope) {
    this.sales = new SalesService(branchScope);
    this.suppliers = new SupplierRepository(branchScope);
    this.ledger = new SupplierLedgerRepository(branchScope);
  }

  run(request: BankingRequest, actor: string, scope: BankingScope = {}): BankingWorkspace {
    const shop = this.shops.getShop();
    if (!shop) throw new Error('Set up the distributor profile before recording payments.');
    const db = getDatabaseConnection();
    const branchIds = JSON.stringify(inventoryReadBranchIds(shop.id, this.branchScope));
    const writeBranch = request.action === 'list' ? null : inventoryWriteBranchId(shop.id, this.branchScope);
    const assigned = scope.accountIds === undefined ? null : JSON.stringify(scope.accountIds);
    const kinds = scope.accountKinds === undefined ? null : JSON.stringify(scope.accountKinds);
    const scopeParameters = [assigned, assigned, kinds, kinds];
    const customers = scope.customerIds === undefined ? null : JSON.stringify(scope.customerBalances === false ? [] : scope.customerIds);
    const accountScope = `
      (? IS NULL OR a.id IN (SELECT value FROM json_each(?)))
      AND (? IS NULL OR a.kind IN (SELECT value FROM json_each(?)))
    `;
    return db.transaction(() => {
      switch (request.action) {
        case 'list':
          break;
        case 'account': {
          if (assigned !== null || customers !== null || (scope.accountKinds && !scope.accountKinds.includes(request.kind))) {
            throw new Error('This account type is outside your banking access.');
          }
          const name = request.name.trim();
          if (!name || name.length > 100 || !['BANK', 'CASH'].includes(request.kind)) throw new Error('Enter a valid account name and type.');
          db.prepare('INSERT INTO BankAccount VALUES (?, ?, ?, ?)').run(randomUUID(), shop.id, name, request.kind);
          break;
        }
        case 'payment': {
          if (assigned !== null || (request.invoiceId && scope.customerBalances === false) ||
              (request.supplierId && scope.supplierBalances === false)) {
            throw new Error('Recording this payment requires access to the corresponding outstanding balances.');
          }
          if (!!request.invoiceId === !!request.supplierId) throw new Error('Choose an invoice or supplier.');
          if (customers !== null && !db.prepare(`SELECT 1 FROM SalesInvoice
            WHERE id = ? AND shopId = ? AND branchId = ? AND customerId IN (SELECT value FROM json_each(?))`)
            .get(request.invoiceId ?? null, shop.id, writeBranch, customers)) {
            throw new Error('This invoice is outside your customer access.');
          }
          if(request.applyAdvance!==undefined){
            if(!request.invoiceId||request.amount!==0||!Number.isSafeInteger(request.applyAdvance)||request.applyAdvance<=0)throw Error('Invalid advance allocation.');
            const due=this.workspace(shop.id,scope,accountScope,scopeParameters,JSON.stringify([writeBranch]),customers).invoices.find(i=>i.id===request.invoiceId);
            if(!due||!useAdvance(shop.id,writeBranch!,due.id,{actor,customerId:due.customerId,expected:request.applyAdvance}))throw Error('Advance unavailable.');
            break;
          }
          if(request.tds&&(!request.invoiceId||request.order))throw Error('Use one invoice for confirmed withholding.');
          const account = db.prepare(`SELECT a.kind FROM BankAccount a WHERE a.shopId = ? AND a.id = ? AND ${accountScope}`)
            .get(shop.id, request.accountId, ...scopeParameters) as { kind: string } | undefined;
          if (!account || !BANK_MODES.includes(request.mode) || (account.kind === 'CASH') !== (request.mode === 'CASH')) {
            throw new Error('Choose an account that matches the payment mode.');
          }
          const reference = request.reference?.trim() || null;
          if (request.mode !== 'CASH' && !reference) throw new Error('Bank transactions require a reference.');
          const date = new Date(request.date);
          const today = new Date().toISOString().slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(request.date) || !Number.isFinite(date.getTime()) ||
              date.toISOString().slice(0, 10) !== request.date || request.date > today) throw new Error('Enter a valid transaction date up to today.');
          const paise = Math.round(request.amount * 100);
          if (!Number.isSafeInteger(paise) || paise <= 0 || Math.abs(request.amount - paise / 100) > 1e-8) {
            throw new Error('Enter a positive amount to two decimal places.');
          }
          if(request.order!==undefined){
            if(!request.invoiceId||!['newest','oldest'].includes(request.order)||!reference||reference.length>70)
              throw Error('Choose an invoice and enter a unique receipt reference (up to 70 characters).');
            const dues=this.workspace(shop.id,scope,accountScope,scopeParameters,JSON.stringify([writeBranch]),customers).invoices;
            const plan=allocate(dues,request.invoiceId,request.amount,request.order);
            if(!plan.length||JSON.stringify(plan)!==JSON.stringify(request.preview))throw Error('Outstanding changed. Refresh and review allocation.');
            const extra=paise-plan.reduce((s,p)=>s+p.paise,0);
            if(extra!==0&&(!request.excess||request.excess.paise!==extra||typeof request.excess.automatic!=='boolean'||extra<0))
              throw Error('Confirm the excess advance amount.');
            for(const [idx,part] of plan.entries()){
              this.run({action:'payment',accountId:request.accountId,mode:request.mode,date:request.date,
                reference:idx===0?reference:reference+' / '+(idx+1),invoiceId:part.id,amount:part.paise/100},actor,scope);
            }
            if(extra>0){
              const id=randomUUID(),customerId=dues.find(i=>i.id===request.invoiceId)!.customerId;
              const receipt=new CustomerLedgerRepository(this.branchScope).create({shopId:shop.id,customerId,entryType:'RECEIPT',
                referenceType:'CUSTOMER_ADVANCE',referenceId:id,referenceNumber:reference,creditAmount:extra/100,
                occurredAt:request.date,notes:'Excess invoice collection'});
              db.prepare(`INSERT INTO BankMovement(id,accountId,mode,amountPaise,transactionDate,reference,customerReceiptId,recordedBy,branchId)
                VALUES(?,?,?,?,?,?,?,?,?)`).run(id,request.accountId,request.mode,extra,request.date,reference+' / ADV',receipt.id,actor,writeBranch);
              db.prepare('INSERT INTO RetailerExcess VALUES(?,?,?)').run(id,customerId,Number(request.excess!.automatic));
            }
            break;
          }
          const id = randomUUID();
          let paymentId: string | null = null;
          if (request.invoiceId) {
            paymentId = randomUUID();
            const legacyMode = request.mode === 'CASH' || request.mode === 'UPI' ? request.mode : 'BANK_TRANSFER';
            this.sales.receiveCustomerPayment(request.invoiceId, legacyMode, paise / 100, reference, undefined,
              { id: paymentId, date: request.date, modeLabel: request.mode });
          } else if (request.supplierId) {
            const supplier = this.suppliers.findById(request.supplierId);
            if (!supplier) throw new Error('Supplier was not found.');
            if (paise > Math.round(this.ledger.outstanding(supplier.id).outstanding * 100)) {
              throw new Error('Payment exceeds supplier outstanding.');
            }
            this.ledger.create({ supplierId: supplier.id, shopId: shop.id, entryType: 'PAYMENT', referenceType: 'BANK_MOVEMENT',
              referenceId: id, referenceNumber: reference, debitAmount: paise / 100, occurredAt: request.date,
              notes: `Manual ${request.mode} payment` });
          }
          db.prepare(`INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate, reference,
            paymentId, supplierId, recordedBy, branchId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
            id, request.accountId, request.mode, request.invoiceId ? paise : -paise, request.date, reference,
            paymentId, request.supplierId ?? null, actor, writeBranch,
          );
          if(request.tds&&request.invoiceId){
            const {base,paise:tax}=request.tds;
            const row=db.prepare(`SELECT c.tdsRate,i.customerId,i.invoiceNumber,i.grandTotal FROM SalesInvoice i JOIN Customer c ON c.id=i.customerId
              WHERE i.shopId=? AND i.branchId=? AND i.id=? AND i.status='POSTED' AND i.invoiceDate < date(?,'+1 day')`)
              .get(shop.id,writeBranch,request.invoiceId,request.date) as {tdsRate:number;customerId:string;invoiceNumber:string;grandTotal:number}|undefined;
            const prior=db.prepare(`SELECT COALESCE(SUM(w.basePaise),0) n FROM RetailerWithholding w WHERE invoiceId=?
              AND NOT EXISTS(SELECT 1 FROM BankMovement b WHERE b.reversalOf=w.movementId)`).get(request.invoiceId) as {n:number};
            if(!row||!Number.isSafeInteger(base)||base<=0||base+prior.n>Math.round(row.grandTotal*100)||!Number.isSafeInteger(tax)||tax<=0||
              tax!==Math.round(base*Math.round(row.tdsRate*10000)/1000000))throw Error('Check confirmed base, date and retailer TDS rate.');
            changeDue(request.invoiceId,shop.id,writeBranch!,tax);
            new CustomerLedgerRepository(this.branchScope).create({shopId:shop.id,customerId:row.customerId,entryType:'ADJUSTMENT',
              referenceType:'TDS_RECEIVABLE',referenceId:id,referenceNumber:row.invoiceNumber,creditAmount:tax/100,occurredAt:request.date,notes:'Confirmed withholding'});
            db.prepare('INSERT INTO RetailerWithholding VALUES(?,?,?,?,?)').run(id,request.invoiceId,base,row.tdsRate,tax);
          }
          if (request.supplierId) this.assertSupplierMovement(id, shop.id, request.supplierId, writeBranch!, paise / 100, false);
          break;
        }
        case 'reconcile':
        case 'reverse': {
          const movement = db.prepare(`
            SELECT m.* FROM BankMovement m JOIN BankAccount a ON a.id = m.accountId
            ${customers === null ? '' : customerMovementSources}
            WHERE a.shopId = ? AND m.id = ? AND m.branchId = ? AND ${accountScope} AND m.reversalOf IS NULL
                  AND NOT EXISTS (SELECT 1 FROM BankMovement r WHERE r.reversalOf = m.id)
                  ${customers === null ? '' : 'AND ' + customerMovementFilter}
          `).get(shop.id, request.id, writeBranch, ...scopeParameters, ...(customers === null ? [] : [customers])) as {
            id: string; accountId: string; mode: string; amountPaise: number; paymentId: string | null;
            supplierId: string | null; salesReturnId: string | null; customerReceiptId: string | null; reconciledAt: string | null; transactionDate: string;
          } | undefined;
          if (!movement) throw new Error('Payment is unavailable or already reversed.');
          const now = new Date().toISOString();
          if (request.action === 'reconcile') {
            if (movement.reconciledAt) throw new Error('Payment is already reconciled.');
            db.prepare('UPDATE BankMovement SET reconciledAt = ?, reconciledBy = ? WHERE id = ?').run(now, actor, movement.id);
            break;
          }
          if (movement.supplierId && scope.supplierBalances === false) throw new Error('Supplier balance access is required.');
          if (movement.salesReturnId) throw new Error('Cancel the credit note in Sales Returns to reverse this refund.');
          if ((movement.paymentId || movement.customerReceiptId) && scope.customerBalances === false) {
            throw new Error('Customer balance access is required.');
          }
          const reason = typeof request.reason === 'string' ? request.reason.trim() : '';
          if (!reason || reason.length > 500) throw new Error('Enter a reversal reason of up to 500 characters.');
          const reversalId = randomUUID();
          if (movement.paymentId) {
            const source = db.prepare(`SELECT p.amount, p.status, p.paymentMode, i.customerId, c.isWalkIn
              FROM SalesPayment p JOIN SalesInvoice i ON i.id=p.salesInvoiceId
              JOIN Customer c ON c.id=i.customerId AND c.shopId=i.shopId
              WHERE p.id=? AND i.shopId=? AND i.branchId=? AND i.status='POSTED'`)
              .get(movement.paymentId,shop.id,writeBranch) as {amount:number;status:string;paymentMode:string;customerId:string;isWalkIn:number}|undefined;
            if(!source || source.status!=='CAPTURED' || source.paymentMode==='CREDIT' || source.isWalkIn ||
               movement.amountPaise<=0 || Math.round(source.amount*100)!==movement.amountPaise)
              throw new Error('The bank receipt does not match an eligible customer invoice payment. Review the original sale before reversing.');
            const receipt = db.prepare(`SELECT COUNT(*) n FROM CustomerLedgerEntry WHERE shopId=? AND branchId=? AND customerId=?
               AND referenceType='SALES_PAYMENT' AND referenceId=? AND entryType='RECEIPT'
               AND ROUND(creditAmount*100)=? AND debitAmount=0`)
              .get(shop.id,writeBranch,source.customerId,movement.paymentId,movement.amountPaise) as {n:number};
            if(receipt.n!==1)throw new Error('The original customer receipt ledger entry could not be verified. No reversal was recorded.');
            this.sales.reverseDmsReceipt(movement.paymentId, reason);
            const tax=db.prepare('SELECT invoiceId,amountPaise FROM RetailerWithholding WHERE movementId=?').get(movement.id) as {invoiceId:string;amountPaise:number}|undefined;
            if(tax){
              changeDue(tax.invoiceId,shop.id,writeBranch!,-tax.amountPaise);
              new CustomerLedgerRepository(this.branchScope).create({shopId:shop.id,customerId:source.customerId,entryType:'ADJUSTMENT',
                referenceType:'TDS_REVERSAL',referenceId:reversalId,referenceNumber:movement.id,debitAmount:tax.amountPaise/100,occurredAt:now,notes:reason});
            }
          }
          if (movement.customerReceiptId) {
            const ledger = new CustomerLedgerRepository(this.branchScope);
            const receipt = ledger.findById(movement.customerReceiptId);
            if (!receipt || receipt.shopId !== shop.id || receipt.entryType !== 'RECEIPT' || movement.amountPaise<=0 || Math.round(receipt.creditAmount*100)!==movement.amountPaise || receipt.debitAmount!==0) throw new Error('The customer receipt does not match this bank movement. No reversal was recorded.');
            ledger.create({ customerId: receipt.customerId, shopId: shop.id, entryType: 'RECEIPT_REVERSAL',
              referenceType: 'BANK_MOVEMENT', referenceId: reversalId, referenceNumber: receipt.referenceNumber,
              debitAmount: receipt.creditAmount, occurredAt: now, notes: reason });
          }
          if (movement.supplierId) {
            if(movement.amountPaise>=0)throw new Error('Invalid supplier payment direction.');
            this.assertSupplierMovement(movement.id,shop.id,movement.supplierId,writeBranch!,-movement.amountPaise/100,false);
            this.ledger.create({ supplierId: movement.supplierId, shopId: shop.id,
            entryType: 'ADJUSTMENT', referenceType: 'BANK_MOVEMENT', referenceId: reversalId,
            creditAmount: -movement.amountPaise / 100, occurredAt: now, notes: `Payment reversal: ${reason}` });
          }
          db.prepare(`INSERT INTO BankMovement (id, accountId, mode, amountPaise, transactionDate, reversalOf, recordedBy, reason, branchId)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(reversalId, movement.accountId, movement.mode,
            -movement.amountPaise, now.slice(0, 10), movement.id, actor, reason, writeBranch);
          if (movement.supplierId) this.assertSupplierMovement(reversalId, shop.id, movement.supplierId, writeBranch!, -movement.amountPaise / 100, true);
          break;
        }
        default:
          throw new Error('Unknown banking action.');
      }
      return this.workspace(shop.id, scope, accountScope, scopeParameters, branchIds, customers);
    }).immediate();
  }

  private assertSupplierMovement(id: string, shopId: string, supplierId: string, branchId: string, amount: number, reverse: boolean): void {
    const row = getDatabaseConnection().prepare(`SELECT COUNT(*) AS n FROM SupplierLedgerEntry l JOIN BankMovement m ON m.id=l.referenceId JOIN BankAccount a ON a.id=m.accountId WHERE m.id=? AND m.branchId=? AND l.branchId=m.branchId AND a.shopId=? AND l.shopId=a.shopId AND l.supplierId=? AND l.referenceType='BANK_MOVEMENT' AND l.entryType=? AND ROUND(l.creditAmount-l.debitAmount,2)=?`).get(id,branchId,shopId,supplierId,reverse?'ADJUSTMENT':'PAYMENT',reverse?amount:-amount) as {n:number};
    if(row.n!==1) throw new Error('Supplier payment ledger does not reconcile with the bank movement.');
  }

  private workspace(shopId: string, scope: BankingScope, accountScope: string, scopeParameters: (string | null)[], branchIds: string, customers: string | null): BankingWorkspace {
    const db = getDatabaseConnection();
    const visible = customers === null ? '' : `WITH visible AS (
      SELECT m.id FROM BankMovement m JOIN BankAccount a ON a.id = m.accountId
      ${customerMovementSources}
      WHERE a.shopId = ? AND m.branchId IN (SELECT value FROM json_each(?)) AND ${customerMovementFilter}
    )`;
    const visibilityParams = customers === null ? [] : [shopId, branchIds, customers];
    const movementFilter = customers === null ? '' : 'AND m.id IN (SELECT id FROM visible)';
    const accounts = db.prepare(`${visible} SELECT a.id, a.name, a.kind, COALESCE(SUM(m.amountPaise), 0) AS balancePaise
      FROM BankAccount a LEFT JOIN BankMovement m ON m.accountId = a.id AND m.branchId IN (SELECT value FROM json_each(?))
        ${movementFilter} WHERE a.shopId = ? AND ${accountScope}
      GROUP BY a.id ORDER BY a.name`).all(...visibilityParams, branchIds, shopId, ...scopeParameters) as BankingWorkspace['accounts'];
    const invoices = scope.accountIds !== undefined || scope.customerBalances === false ? [] : db.prepare(`SELECT i.id, i.customerId,i.invoiceDate,c.tdsRate,
      (SELECT SUM(e.available) FROM OpenRetailerExcess e WHERE e.branchId=i.branchId AND e.shopId=i.shopId AND e.customerId=i.customerId AND e.transactionDate<=date('now')) availableAdvance,
      i.invoiceNumber, c.name AS retailer, i.outstandingAmount
      FROM SalesInvoice i JOIN Customer c ON c.id = i.customerId
      WHERE i.shopId = ? AND i.branchId IN (SELECT value FROM json_each(?)) AND i.status = 'POSTED' AND i.outstandingAmount > 0 AND c.isWalkIn = 0
      AND (? IS NULL OR i.customerId IN (SELECT value FROM json_each(?)))
      ORDER BY i.invoiceDate DESC, i.id`).all(shopId, branchIds, customers, customers) as BankingWorkspace['invoices'];
    const suppliers = customers !== null || scope.accountIds !== undefined || scope.supplierBalances === false ? [] : db.prepare(`SELECT s.id, s.name, SUM(l.creditAmount - l.debitAmount) AS outstanding
      FROM Supplier s JOIN SupplierLedgerEntry l ON l.supplierId = s.id WHERE l.shopId = ? AND l.branchId IN (SELECT value FROM json_each(?))
      GROUP BY s.id HAVING outstanding > 0 ORDER BY s.name`).all(shopId, branchIds) as BankingWorkspace['suppliers'];
    const movements = db.prepare(`${visible} SELECT m.id, m.transactionDate, m.mode, m.amountPaise, m.reference,
      (SELECT amountPaise FROM RetailerWithholding WHERE movementId=m.id) tdsPaise,
      (SELECT available FROM OpenRetailerExcess WHERE movementId=m.id) advancePaise, m.salesReturnId,
      m.reversalOf, m.reconciledAt, m.reconciledBy, m.recordedBy, m.reason,
      r.recordedBy AS reversedBy, r.transactionDate AS reversedDate, r.reason AS reversalReason,
      COALESCE(m.reference, sr.refundReference) AS displayReference,
      a.name AS account, COALESCE(i.invoiceNumber, s.name, sr.returnNumber, c.name, 'Reversal') AS source,
      EXISTS (SELECT 1 FROM BankMovement r WHERE r.reversalOf = m.id) AS reversed
      FROM BankMovement m JOIN BankAccount a ON a.id = m.accountId
      LEFT JOIN SalesPayment p ON p.id = m.paymentId LEFT JOIN SalesInvoice i ON i.id = p.salesInvoiceId AND i.branchId=m.branchId AND i.shopId=a.shopId
      LEFT JOIN BankMovement r ON r.reversalOf=m.id AND r.accountId=m.accountId AND r.branchId=m.branchId
      LEFT JOIN Supplier s ON s.id = m.supplierId LEFT JOIN SalesReturn sr ON sr.id = m.salesReturnId AND sr.branchId=m.branchId AND sr.shopId=a.shopId
      LEFT JOIN CustomerLedgerEntry receipt ON receipt.id = m.customerReceiptId AND receipt.branchId=m.branchId AND receipt.shopId=a.shopId
      LEFT JOIN Customer c ON c.id = receipt.customerId
      WHERE a.shopId = ? AND m.branchId IN (SELECT value FROM json_each(?)) AND ${accountScope} ${movementFilter}
      ORDER BY m.transactionDate DESC, m.rowid DESC LIMIT 200`).all(...visibilityParams, shopId, branchIds, ...scopeParameters) as BankingWorkspace['movements'];
    return { accounts, invoices, suppliers, movements };
  }
}
