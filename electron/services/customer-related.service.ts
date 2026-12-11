import {listCustomerRelated} from '../database/repositories/customer-related.repository';
import {ShopRepository} from '../database/repositories/shop.repository';
import {CustomerRepository} from '../database/repositories/customer.repository';
import type {InventoryBranchScope} from '../database/repositories/inventory-branch-scope';
import type {CustomerRelatedKind} from '../../shared/models/customer';
export function customerRelated(customerId:string,kind:CustomerRelatedKind,scope:InventoryBranchScope,page:number){
 const shop=new ShopRepository().getShop(),customer=new CustomerRepository().findById(customerId);
 if(!shop||!customer||customer.shopId!==shop.id)throw new Error('Customer not found.');
 return listCustomerRelated(shop.id,customerId,kind,scope,page);
}
