
export type TransferStatus='DRAFT'|'CONFIRMED'|'DISPATCHED'|'PARTIALLY_RECEIVED'|'COMPLETED'|'CANCELLED'|'REVERSED';
export interface TransferInput {sourceLocationId:string;destinationLocationId:string;reason:string;lines:{productId:string;quantity:number}[]}
export interface TransferLine {id:string;productId:string;productCode:string;productName:string;uom:string;decimalPlaces:number;quantity:number;received:number;settled:number;pending:number;unitCost:number|null;dispatchTransactionId:string|null}
export interface TransferDetail {id:string;transferNumber:string;sourceLocationId:string;destinationLocationId:string;status:TransferStatus;reason:string;createdAt:string;version:number;lines:TransferLine[];events:TransferEvent[];discrepancies:TransferDiscrepancy[]}
export interface TransferActor {id:string;name:string}

export interface TransferLocation {id:string;branchId:string;branchName:string;name:string;code:string}
export interface TransferListRow {id:string;transferNumber:string;sourceName:string;destinationName:string;sourceBranch:string;destinationBranch:string;status:TransferStatus;createdAt:string;lineCount:number;version:number}
export interface TransferPage {items:TransferListRow[];total:number;page:number}
export interface TransferProduct {id:string;productCode:string;name:string;uom:string;decimalPlaces:number;available:number}
export interface TransferEvent {id:string;action:string;actorName:string;occurredAt:string;reason:string|null}
export interface TransferCsvResult {rows:{rowNumber:number;productCode:string;quantity:string;product?:TransferProduct;error?:string}[]}
export type TransferRequest={action:'locations'}|{action:'list';page:number;search?:string;status?:TransferStatus}|{action:'products';sourceLocationId:string;search:string}|{action:'get';id:string}|{action:'create';input:TransferInput}|{action:'edit';id:string;version:number;input:TransferInput}|{action:'csv';sourceLocationId:string;csv:string}|{action:'stock';sourceLocationId:string;productIds:string[]}|{action:'confirm'|'dispatch';id:string;version:number}|{action:'receive';id:string;version:number;items:{lineId:string;quantity:number}[]}|{action:'cancel'|'reverse';id:string;version:number;reason:string}|{action:'discrepancy';id:string;version:number;lineId:string;quantity:number;kind:'SHORTAGE'|'DAMAGE';reason:string}|{action:'settle';id:string;version:number;eventId:string;decision:'APPROVE'|'REJECT';reason:string;damageLocationId?:string}|{action:'damageLocations';id:string}|{action:'report';page:number;search:string;mode:'TRANSIT'|'HISTORY'|'DISCREPANCY'|'REVERSAL'};
export type TransferResponse=TransferLocation[]|TransferPage|TransferProduct[]|TransferDetail|TransferCsvResult|TransferReport;

export interface TransferReport {total:number;page:number;items:{id:string;transferNumber:string;status:TransferStatus;sourceBranch:string;destinationBranch:string;sourceName:string;destinationName:string;productCode:string;uom:string;quantity:number;received:number;settled:number;inTransit:number;discrepancyCount:number}[]}

export interface TransferDiscrepancy {id:string;lineId:string;kind:'SHORTAGE'|'DAMAGE';quantity:number;reason:string;status:'PENDING'|'APPROVED'|'REJECTED';decisionReason:string|null;damageLocationId:string|null}
