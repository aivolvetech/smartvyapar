import { CustomerRepository } from '../../database/repositories/customer.repository';
import { PriceBookRepository } from '../../database/repositories/price-book.repository';
import { ShopRepository } from '../../database/repositories/shop.repository';
import { CustomerService } from '../customer.service';
import { validateCustomerFields } from './domain-rules';
import { getDatabaseConnection } from '../../database/database-connection';
import type { Customer, CreateCustomerInput } from '../../../shared/models/customer';
import { parseCustomerStatus } from '../../../shared/models/customer-status';
import { ImportTemplateService } from './import-template.service';
export const normalizeCustomerCode=(value:unknown)=>String(value??'').trim().toLowerCase();
const text=(value:unknown)=>String(value??'').trim()||undefined;
const fields=["contactPerson","phone","alternatePhone","email","gstNumber","panNumber","billingAddressLine1","billingAddressLine2","shippingAddressLine1","shippingAddressLine2","city","state","postalCode","country","notes"] as const;
export function workbookCustomerFields(row:Record<string,unknown>):Record<string,unknown>{
 const mapped=Object.fromEntries(ImportTemplateService.getColumnDefinitions('CUSTOMER').map(c=>[c.field,row[c.label.replace(/\*/g,'')]]));
 mapped.isActive=text(mapped.isActive)===undefined?row.Status:mapped.isActive;
 return mapped;
}
export function prepareCustomerImport(data:Record<string,unknown>){
 const shop=new ShopRepository().getShop();
 if(!shop)throw new Error('Company setup is required.');
 const repo=new CustomerRepository();
 const code=text(data.customerCode);
 if(!code)throw new Error('Customer Code is required.');
 const existing=repo.findByNormalizedCode(shop.id,normalizeCustomerCode(code));
 if(existing?.isWalkIn||normalizeCustomerCode(code)==='walk-in')throw new Error('System Walk-In Customer cannot be imported.');
 const name=text(data.name)??existing?.name;
 if(!name)throw new Error('Customer Name is required.');
 const type=(text(data.customerType)?.toUpperCase()??existing?.customerType??'RETAIL') as CreateCustomerInput['customerType'];
 if(type==='WALK_IN')throw new Error('Walk-In Customer cannot be imported.');
 const payload:CreateCustomerInput={customerCode:existing?.customerCode??code,name,customerType:type};
 for(const key of fields){const v=text(data[key]);if(v!==undefined)payload[key]=v;}
 for(const key of ['paymentTermsDays','creditLimit','defaultDiscountPercent'] as const){
  if(text(data[key])===undefined)continue;
  const v=Number(data[key]);
  if(!Number.isFinite(v)||v<0||(key==='paymentTermsDays'&&!Number.isInteger(v))||(key==='defaultDiscountPercent'&&v>100))throw new Error('Invalid '+key+'.');
  payload[key]=v;
 }
 const active=parseCustomerStatus(data.isActive);
 if(active!==undefined)payload.isActive=active;
 const priceCode=text(data.priceBookCode);
 if(priceCode){
 const books=new PriceBookRepository().list().filter(b=>normalizeCustomerCode(b.code)===normalizeCustomerCode(priceCode));
 if(books.length!==1||!books[0].isActive)throw new Error('Price Book Code is missing, ambiguous or inactive: '+priceCode);
 payload.priceBookId=books[0].id;
 }
 const validated=validateCustomerFields({...existing,...payload});
 if(validated.gstNumber){const match=repo.findActiveByGst(shop.id,validated.gstNumber);if(match&&match.id!==existing?.id)throw new Error('GST number is already assigned to another active customer.');}
 if(payload.gstNumber)payload.gstNumber=validated.gstNumber;
 if(payload.panNumber)payload.panNumber=validated.panNumber;
 const phone=validated.phone.replace(/[^0-9]/g,'');
 const match=phone?repo.findActiveByPhone(shop.id,phone):null;
 const warning=match&&match.id!==existing?.id?'Phone is already used by another active customer.':undefined;
 const identical=!!existing&&Object.entries(payload).every(([key,value])=>String(value??'')===String(existing[key as keyof Customer]??''));
 return {existing,payload,identical,warning};
}
export function saveCustomerImport(data:Record<string,unknown>,action:'INSERT'|'UPDATE'):string{
 return getDatabaseConnection().transaction(()=>{
 const {existing,payload}=prepareCustomerImport(data);
 if((action==='UPDATE')!==!!existing)throw new Error('Customer identity changed. Validate the import again.');
 const service=new CustomerService();
 const saved=existing?service.updateCustomer(existing.id,payload):service.createCustomer(payload);
 if(payload.isActive!==undefined&&payload.isActive!==saved.isActive)service.setCustomerActive(saved.id,payload.isActive);
 return saved.id;
 })();
}
