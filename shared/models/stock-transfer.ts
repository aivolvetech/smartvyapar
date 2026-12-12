
export type TransferStatus='DRAFT'|'CONFIRMED'|'DISPATCHED'|'PARTIALLY_RECEIVED'|'COMPLETED'|'CANCELLED'|'REVERSED';
export interface TransferInput {sourceLocationId:string;destinationLocationId:string;reason:string;lines:{productId:string;quantity:number}[]}
export interface TransferLine {id:string;productId:string;productCode:string;productName:string;uom:string;decimalPlaces:number;quantity:number;received:number;unitCost:number|null;dispatchTransactionId:string|null}
export interface TransferDetail {id:string;transferNumber:string;sourceLocationId:string;destinationLocationId:string;status:TransferStatus;reason:string;createdAt:string;version:number;lines:TransferLine[]}
export interface TransferActor {id:string;name:string}

export interface TransferLocation {id:string;branchId:string;name:string;code:string}
export interface TransferListRow {id:string;transferNumber:string;sourceName:string;destinationName:string;status:TransferStatus;createdAt:string;lineCount:number;version:number}
export interface TransferPage {items:TransferListRow[];total:number;page:number}
export interface TransferProduct {id:string;productCode:string;name:string;uom:string;decimalPlaces:number;available:number}
export type TransferRequest={action:'locations'}|{action:'list';page:number;search?:string;status?:TransferStatus}|{action:'products';sourceLocationId:string;search:string}|{action:'get';id:string}|{action:'create';input:TransferInput};
export type TransferResponse=TransferLocation[]|TransferPage|TransferProduct[]|TransferDetail;
