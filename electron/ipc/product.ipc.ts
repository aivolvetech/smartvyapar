import { validateWeight } from '../../shared/models/weight';
import { handleBusinessIpc, isTrustedSender } from './security';
import { IPC_CHANNELS, IPCResponse, ProductListFilter } from '../../shared/types/ipc';
import { logError, logInfo } from '../utils/logger';

import { UnitOfMeasureService }    from '../services/unit-of-measure.service';
import { ProductCategoryService }  from '../services/product-category.service';
import { BrandService }            from '../services/brand.service';
import { TaxRateService }          from '../services/tax-rate.service';
import { PriceBookRepository } from '../database/repositories/price-book.repository';
import { branchContextService } from '../services/branch-context.service';
import { getDmsSession } from '../services/dms-session.service';
import { featureAccessAllowed } from '../services/feature-control.service';
import { inventoryWriteLocationId } from '../database/repositories/inventory-branch-scope';
import { InventoryTransactionRepository } from '../database/repositories/inventory-transaction.repository';
import { ProductService }          from '../services/product.service';

import { ProductDeleteService } from '../services/product-delete.service';
import { ShopRepository } from '../database/repositories/shop.repository';

const unitService     = new UnitOfMeasureService();
const categoryService = new ProductCategoryService();
const brandService    = new BrandService();
const taxRateService  = new TaxRateService();
const productService  = new ProductService();

export function registerProductIpc() {
  const priceBooks = new PriceBookRepository();
  const priceActor=(sender:number,action:'priceBooks.create'|'priceBooks.import'|'priceBooks.editDraft')=>{
    const user=getDmsSession(sender).user;
    if(!user||!['COMPANY_OWNER','COMPANY_ADMIN'].includes(user.roleTemplate)||!featureAccessAllowed(user,'priceBooks.view')||!featureAccessAllowed(user,action))throw new Error('Company price book administration is required.');
    return user.userId;
  };
  handleBusinessIpc(IPC_CHANNELS.PRICE_BOOK_ITEM_SAVE,(event,input)=>{
    try{priceBooks.saveItem(input,priceActor(event.sender.id,'priceBooks.editDraft'));return {success:true,data:true};}
    catch(e){return {success:false,error:e instanceof Error?e.message:'Could not save rate.'};}
  });
  handleBusinessIpc(IPC_CHANNELS.PRICE_BOOK_EXPORT,(event,id)=>{
    try{const user=getDmsSession(event.sender.id).user;if(!user||!featureAccessAllowed(user,'priceBooks.view'))throw new Error('Price book access required.');return {success:true,data:priceBooks.exportCsv(id)};}
    catch(e){return {success:false,error:e instanceof Error?e.message:'Could not export rates.'};}
  });
  handleBusinessIpc(IPC_CHANNELS.PRICE_BOOK_CREATE,(event,input)=>{
    try{return {success:true,data:priceBooks.create(input,priceActor(event.sender.id,'priceBooks.create'))};}
    catch(e){return {success:false,error:e instanceof Error?e.message:'Could not create price book.'};}
  });
  handleBusinessIpc(IPC_CHANNELS.PRICE_BOOK_IMPORT,async(event,input)=>{
    try{
      const actor=priceActor(event.sender.id,'priceBooks.import');
      const authorize=()=>{if(priceActor(event.sender.id,'priceBooks.import')!==actor)throw new Error('Session changed. Sign in again.');};
      const data=input.commit===true?priceBooks.importCsv(input.id,input.csv,true,actor):await priceBooks.previewCsv(input.csv,actor,authorize);
      return {success:true,data};
    }
    catch(e){return {success:false,error:e instanceof Error?e.message:'Could not import prices.'};}
  });
  handleBusinessIpc(IPC_CHANNELS.PRICE_BOOK_LIST, () => {
    try {
      return { success: true, data: priceBooks.list() };
    } catch (error) {
      logError('IPC priceBook:list failed', error);
      return { success: false, error: 'Could not load price books.' };
    }
  });
  handleBusinessIpc(IPC_CHANNELS.PRICE_BOOK_PRICES, (_event, id: string, search: string, page: number) => {
    try {
      return { success: true, data: priceBooks.prices(id, search, page) };
    } catch (error) {
      logError('IPC priceBook:prices failed', error);
      return { success: false, error: 'Could not load prices for this book.' };
    }
  });

  // ---- Unit of Measure ----
  handleBusinessIpc(IPC_CHANNELS.UNIT_LIST, async (event, payload?: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const units = await unitService.listUnits(payload?.activeOnly ?? false);
      return { success: true, data: units };
    } catch (err) {
      logError('IPC unit:list failed', err);
      return { success: false, error: 'Failed to load units of measure.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.UNIT_CREATE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload || typeof payload !== 'object') return { success: false, error: 'Invalid payload.' };
      logInfo('IPC Invoked: unit:create');
      const result = await unitService.createUnit(payload);
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC unit:create failed', err);
      return { success: false, error: err.message || 'Failed to create unit.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.UNIT_UPDATE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.id || typeof payload !== 'object') return { success: false, error: 'Invalid payload.' };
      const { id, ...input } = payload;
      logInfo(`IPC Invoked: unit:update ${id}`);
      const result = await unitService.updateUnit(id, input);
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC unit:update failed', err);
      return { success: false, error: err.message || 'Failed to update unit.' };
    }
  });

  // ---- Category ----
  handleBusinessIpc(IPC_CHANNELS.CATEGORY_LIST, async (event, payload?: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const cats = await categoryService.listCategories(payload?.activeOnly ?? false);
      return { success: true, data: cats };
    } catch (err) {
      logError('IPC category:list failed', err);
      return { success: false, error: 'Failed to load categories.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.CATEGORY_CREATE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload || typeof payload !== 'object') return { success: false, error: 'Invalid payload.' };
      logInfo('IPC Invoked: category:create');
      const result = await categoryService.createCategory(payload);
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC category:create failed', err);
      return { success: false, error: err.message || 'Failed to create category.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.CATEGORY_UPDATE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.id) return { success: false, error: 'Invalid payload.' };
      const { id, ...input } = payload;
      logInfo(`IPC Invoked: category:update ${id}`);
      const result = await categoryService.updateCategory(id, input);
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC category:update failed', err);
      return { success: false, error: err.message || 'Failed to update category.' };
    }
  });

  // ---- Brand ----
  handleBusinessIpc(IPC_CHANNELS.BRAND_LIST, async (event, payload?: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const brands = await brandService.listBrands(payload?.activeOnly ?? false);
      return { success: true, data: brands };
    } catch (err) {
      logError('IPC brand:list failed', err);
      return { success: false, error: 'Failed to load brands.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.BRAND_CREATE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload || typeof payload !== 'object') return { success: false, error: 'Invalid payload.' };
      logInfo('IPC Invoked: brand:create');
      const result = await brandService.createBrand(payload);
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC brand:create failed', err);
      return { success: false, error: err.message || 'Failed to create brand.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.BRAND_UPDATE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.id) return { success: false, error: 'Invalid payload.' };
      const { id, ...input } = payload;
      logInfo(`IPC Invoked: brand:update ${id}`);
      const result = await brandService.updateBrand(id, input);
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC brand:update failed', err);
      return { success: false, error: err.message || 'Failed to update brand.' };
    }
  });

  // ---- Tax Rate ----
  handleBusinessIpc(IPC_CHANNELS.TAX_RATE_LIST, async (event, payload?: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      const rates = await taxRateService.listTaxRates(payload?.activeOnly ?? false);
      return { success: true, data: rates };
    } catch (err) {
      logError('IPC taxRate:list failed', err);
      return { success: false, error: 'Failed to load tax rates.' };
    }
  });

  // ---- Product ----
  handleBusinessIpc(IPC_CHANNELS.PRODUCT_LIST, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload || typeof payload !== 'object') return { success: false, error: 'Invalid filter payload.' };
      const filter: ProductListFilter = {
        search:      typeof payload.search === 'string' ? payload.search : undefined,
        barcode:     typeof payload.barcode === 'string' ? payload.barcode : undefined,
        categoryId:  typeof payload.categoryId === 'string' ? payload.categoryId : undefined,
        brandId:     typeof payload.brandId === 'string' ? payload.brandId : undefined,
        isActive:    typeof payload.isActive === 'boolean' ? payload.isActive : undefined,
        productType: payload.productType === 'GOODS' || payload.productType === 'SERVICE' ? payload.productType : undefined,
        page:        typeof payload.page === 'number' && payload.page > 0 ? payload.page : 1,
        pageSize:    typeof payload.pageSize === 'number' && payload.pageSize > 0 && payload.pageSize <= 200 ? payload.pageSize : 50,
        sortBy:      ['name','productCode','sellingPrice','mrp','createdAt','updatedAt'].includes(payload.sortBy) ? payload.sortBy : 'name',
        sortDirection: payload.sortDirection === 'DESC' ? 'DESC' : 'ASC',
      };
      const result = await productService.listProducts(filter);
      if (payload.stockLocationId !== undefined || payload.stockPurpose !== undefined) {
        if (typeof payload.stockLocationId !== 'string' || !payload.stockLocationId.trim() ||
            !['purchase', 'sale'].includes(payload.stockPurpose)) throw new Error('Invalid stock lookup.');
        const user = getDmsSession(event.sender.id).user;
        if (!user || !featureAccessAllowed(user, payload.stockPurpose === 'purchase' ? 'purchase.view' : 'salesOrders.view')) {
          throw new Error('Transaction stock lookup access is required.');
        }
        const context = branchContextService.getContext(event.sender.id);
        if (!context || context.isAllBranches) throw new Error('Select an individual branch.');
        const scope = branchContextService.requireInventoryScope(event.sender.id);
        const locationId = inventoryWriteLocationId(context.shopId, scope,
          payload.stockPurpose === 'purchase' ? 'allowPurchaseReceipt' : 'allowSales', payload.stockLocationId);
        const inventory = new InventoryTransactionRepository(scope);
        for (const item of result.items) {
          item.locationStock = item.trackInventory
            ? (payload.stockPurpose === 'sale'
              ? inventory.currentSellableStock(context.shopId, item.id, locationId)
              : inventory.currentStock(context.shopId, item.id, locationId))
            : null;
        }
      }
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC product:list failed', err);
      return { success: false, error: err.message || 'Failed to list products.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.PRODUCT_GET_BY_ID, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (typeof payload !== 'string' || !payload) return { success: false, error: 'Product ID required.' };
      logInfo(`IPC Invoked: product:getById ${payload}`);
      const product = await productService.getProductById(payload);
      return { success: true, data: product };
    } catch (err: any) {
      logError('IPC product:getById failed', err);
      return { success: false, error: err.message || 'Failed to get product.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.PRODUCT_GET_BY_BARCODE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (typeof payload !== 'string' || !payload) return { success: false, error: 'Barcode required.' };
      const product = await productService.getProductByBarcode(payload);
      return { success: true, data: product };
    } catch (err: any) {
      logError('IPC product:getByBarcode failed', err);
      return { success: false, error: err.message || 'Failed to find product by barcode.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.PRODUCT_CREATE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload || typeof payload !== 'object') return { success: false, error: 'Invalid creation payload.' };
      if (!payload.product || !payload.defaultPrice) return { success: false, error: 'product and defaultPrice are required.' };
      validateWeight(payload.product.weight, payload.product.weightUnit);
      logInfo('IPC Invoked: product:create');
      const result = await productService.createProduct(payload);
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC product:create failed', err);
      return { success: false, error: err.message || 'Failed to create product.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.PRODUCT_UPDATE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.id || !payload?.product) return { success: false, error: 'Invalid update payload.' };
      validateWeight(payload.product.weight, payload.product.weightUnit);
      logInfo(`IPC Invoked: product:update ${payload.id}`);
      const { id, ...request } = payload;
      const result = await productService.updateProduct(id, request);
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC product:update failed', err);
      return { success: false, error: err.message || 'Failed to update product.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.PRODUCT_SET_ACTIVE, async (event, payload: any): Promise<IPCResponse<any>> => {
    if (!isTrustedSender(event)) return { success: false, error: 'Access denied.' };
    try {
      if (!payload?.id || typeof payload.isActive !== 'boolean') return { success: false, error: 'Invalid payload.' };
      logInfo(`IPC Invoked: product:setActive ${payload.id} → ${payload.isActive}`);
      const result = await productService.setProductActive(payload.id, payload.isActive);
      return { success: true, data: result };
    } catch (err: any) {
      logError('IPC product:setActive failed', err);
      return { success: false, error: err.message || 'Failed to update product status.' };
    }
  });

  handleBusinessIpc(IPC_CHANNELS.PRODUCT_DELETE, (event, ids: unknown) => {
    if (!isTrustedSender(event)) return {success:false,error:'Access denied.'};
    try {
      const shop = new ShopRepository().getShop();
      if (!shop) throw new Error('Company unavailable.');
      return {success:true,data:new ProductDeleteService().deleteProducts(getDmsSession(event.sender.id).user,shop.id,ids)};
    } catch (error) {
      logError('Product deletion failed',error);
      return {success:false,error:'Could not delete products. Check permissions and product selection.'};
    }
  });
  logInfo('Product IPC handlers registered.');
}
