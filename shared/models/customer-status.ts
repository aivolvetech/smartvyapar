/** Strict import-only status parser. Missing values preserve existing status. */
export function parseCustomerStatus(value:unknown):boolean|undefined {
 if(value===null||value===undefined||String(value).trim()==='')return undefined;
 const normalized=String(value).trim().toLowerCase();
 if(['active','true','1','yes'].includes(normalized))return true;
 if(['inactive','false','0','no'].includes(normalized))return false;
 throw new Error('Invalid customer status. Use Active/Inactive, TRUE/FALSE, 1/0 or YES/NO.');
}
