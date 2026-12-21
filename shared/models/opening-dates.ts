export type OpeningRow={id:string; code:string; name:string; warehouse:string; quantity:number; occurredAt:string};
export type DateRequest={action:'list'}|{action:'correct'; day:string; reason:string; entries:{id:string;occurredAt:string}[]};
