export interface MonthlyTransactionRow {month:number;total:number;draft:number;confirmed:number;invoiced:number;cancelled:number;amountPaise:number;outstandingPaise:number}
export interface SalesListFilters {dateFrom?:string;dateTo?:string;customerCode?:string;salesperson?:string}
export function monthBounds(year:number,month?:number){
 if(!Number.isInteger(year)||year<1900||year>9998||month!==undefined&&(!Number.isInteger(month)||month<1||month>12))throw new Error('Invalid year or month.');
 const start=String(year)+'-'+String(month??1).padStart(2,'0')+'-01';
 const end=month===undefined||month===12?String(year+1)+'-01-01':String(year)+'-'+String(month+1).padStart(2,'0')+'-01';
 const last=month===undefined?'12-31':String(month).padStart(2,'0')+'-'+String(new Date(Date.UTC(year,month,0)).getUTCDate()).padStart(2,'0');
 return {start,end,last:String(year)+'-'+last};
}
export function emptyMonths():MonthlyTransactionRow[]{return Array.from({length:12},(_,i)=>({month:i+1,total:0,draft:0,confirmed:0,invoiced:0,cancelled:0,amountPaise:0,outstandingPaise:0}));}
