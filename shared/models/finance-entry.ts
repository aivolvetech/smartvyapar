export const expenseNames=['Salary','Warehouse rent','DSR commission','Transport','Other expenses'];
export const liabilities=['Owner capital','Retained earnings','Business loans','GST payable','Outstanding expenses','Other liabilities'];
export const assets=['Cash','Bank','Furniture','Vehicles','Other assets'];
export const modes=['Cash','UPI','NEFT','RTGS','Cheque','Other'];
export type FinanceKind='EXPENSE'|'INCOME'|'CATEGORY'|'OPENING'|'BALANCE';
export interface FinanceEntry {
 id:string; revision:number; branchId:string; kind:FinanceKind; category:string; day:string;
 amountPaise:number; description:string; mode:string;
}
export type FinanceCommand= FinanceEntry & {cancel?:boolean;reason?:string};
