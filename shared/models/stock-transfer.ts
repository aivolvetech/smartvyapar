
export type TransferStatus='DRAFT'|'CONFIRMED'|'DISPATCHED'|'PARTIALLY_RECEIVED'|'COMPLETED'|'CANCELLED'|'REVERSED';
export interface TransferInput {sourceLocationId:string;destinationLocationId:string;reason:string;lines:{productId:string;quantity:number}[]}
export interface TransferLine {id:string;productId:string;productCode:string;productName:string;uom:string;decimalPlaces:number;quantity:number;received:number;unitCost:number|null;dispatchTransactionId:string|null}
export interface TransferDetail {id:string;transferNumber:string;sourceLocationId:string;destinationLocationId:string;status:TransferStatus;reason:string;createdAt:string;version:number;lines:TransferLine[]}
export interface TransferActor {id:string;name:string}
