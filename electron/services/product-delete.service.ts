import { ProductDeleteRepository } from '../database/repositories/product-delete.repository';
import { featureAccessAllowed } from './feature-control.service';
import type { DmsSession } from '../../shared/models/dms-session';
export class ProductDeleteService {
  deleteProducts(user:DmsSession['user'],shopId:string,input:unknown){
    if(!user || user.role!=='ADMIN' || user.mustChangePassword || !featureAccessAllowed(user,'products.activate') || !featureAccessAllowed(user,'products.editDraft'))throw new Error('Company administrator and product management permissions are required.');
    if(!Array.isArray(input)||input.length<1||input.length>200||!input.every(id=>typeof id==='string'&&id.trim()===id&&id.length>0&&id.length<=128))throw new Error('Select between 1 and 200 valid products.');
    return new ProductDeleteRepository().deleteUnused(shopId,[...new Set<string>(input)]);
  }
}
