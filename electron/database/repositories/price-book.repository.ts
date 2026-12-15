import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { ProductPriceRepository } from './product-price.repository';
import type { NewPriceBookInput, PriceBookImportResult } from '../../../shared/models/price-book';
import { getDatabaseConnection } from '../database-connection';
import { PriceBook, PriceBookPricePage } from '../../../shared/models/price-book';
import { mapRowToPriceBook } from './row-mappers/price-book.mapper';
import { RepositoryError } from './repository-errors';

export const DEFAULT_PRICE_BOOK_ID = 'pricebook-default';

export class PriceBookRepository {
  public create(input:NewPriceBookInput,actor:string):PriceBook {
    const name=typeof input?.name==='string'?input.name.trim():'';
    const code=typeof input?.code==='string'?input.code.trim().toUpperCase():'';
    if(!name||name.length>120||!code||code.length>60)throw new Error('Enter a valid price book name and code.');
    const from=validDate(input.effectiveFrom),to=validDate(input.effectiveTo);
    if(from&&to&&from>to)throw new Error('Invalid effective period.');
    const db=getDatabaseConnection();
    return db.transaction(()=>{
      if(db.prepare('SELECT 1 FROM PriceBook WHERE upper(code)=?').get(code))throw new Error('Price book code already exists.');
      const id=crypto.randomUUID(),now=new Date().toISOString();
      db.prepare('INSERT INTO PriceBook(id,name,code,description,isDefault,isActive,effectiveFrom,effectiveTo,createdAt,updatedAt) VALUES(?,?,?,?,0,1,?,?,?,?)').run(id,name,code,input.description?.trim()||null,from,to,now,now);
      auditPriceBook(actor,'PRICE_BOOK_CREATED',id,{code});
      return this.findById(id)!;
    })();
  }
  public importCsv(id:string,csv:string,commit:boolean,actor:string):PriceBookImportResult {
    if(typeof csv!=='string'||!csv.trim()||csv.length>5_000_000)throw new Error('Choose a CSV file up to 5 MB.');
    const db=getDatabaseConnection(),prices=new ProductPriceRepository();
    return db.transaction(()=>{
      const book=this.findById(id);
      if(!book?.isActive||book.isDefault)throw new Error('Select an active non-default price book. Standard rates are protected.');
      const workbook=XLSX.read(csv,{type:'string',raw:true});
      const rows=XLSX.utils.sheet_to_json<string[]>(workbook.Sheets[workbook.SheetNames[0]],{header:1,raw:true,defval:'',blankrows:false});
      const headers=rows.shift()?.map(x=>String(x).trim().toLowerCase().replace(/[^a-z]/g,''))??[];
      if(!['productcode','sellingprice','mrp','effectivefrom'].every(h=>headers.includes(h)))throw new Error('Required CSV columns: Product Code, Selling Price, MRP, Effective From.');
      if(!rows.length||rows.length>20000)throw new Error('Import 1 to 20,000 rows.');
      const parsed:Parameters<ProductPriceRepository['create']>[0][]=[];
      const seen=new Set<string>();
      const result=rows.map((row,i)=>{
        const val=(key:string)=>String(row[headers.indexOf(key)]??'').trim();
        const productCode=val('productcode');let sellingPrice:number|null=null;
        try{
          const p=db.prepare('SELECT p.id,p.primaryUnitId,u.shortName FROM Product p JOIN UnitOfMeasure u ON u.id=p.primaryUnitId WHERE p.normalizedProductCode=? AND p.isActive=1').get(productCode.toLowerCase().replace(/\s+/g,' ')) as {id:string;primaryUnitId:string;shortName:string}|undefined;
          if(!p)throw new Error('Unknown or inactive product code.');
          if(seen.has(p.id))throw new Error('Duplicate product in file.');
          seen.add(p.id);
          if(val('uom')&&val('uom').toLowerCase()!==p.shortName.toLowerCase())throw new Error('Use the product base UOM.');
          const price=(key:string,optional=false)=>{const v=val(key);if(!v&&optional)return null;if(!v||!/^\d+(\.\d{1,2})?$/.test(v)||!Number.isFinite(Number(v)))throw new Error('Invalid '+key+'.');return Number(v);};
          sellingPrice=price('sellingprice');const mrp=price('mrp')!,wholesalePrice=price('wholesaleprice',true);
          const effectiveFrom=validDate(val('effectivefrom')),effectiveTo=validDate(val('effectiveto'));
          if(!effectiveFrom||(effectiveTo&&effectiveTo<effectiveFrom)||(book.effectiveFrom&&effectiveFrom<book.effectiveFrom)||(book.effectiveTo&&(!effectiveTo||effectiveTo>book.effectiveTo)))throw new Error('Invalid effective period.');
          if(prices.hasOverlap(p.id,id,effectiveFrom,effectiveTo,undefined,p.primaryUnitId))throw new Error('Overlapping active price.');
          const standard=prices.findActivePrice(p.id,DEFAULT_PRICE_BOOK_ID,effectiveFrom);
          if(!standard)throw new Error('No standard purchase cost at effective date.');
          parsed.push({productId:p.id,priceBookId:id,uomId:p.primaryUnitId,purchasePrice:standard.purchasePrice,sellingPrice:sellingPrice!,mrp,wholesalePrice:wholesalePrice??undefined,effectiveFrom,effectiveTo:effectiveTo??undefined});
          return {row:i+2,productCode,sellingPrice};
        }catch(e){return {row:i+2,productCode,sellingPrice,error:e instanceof Error?e.message:String(e)};}
      });
      const valid=result.every(r=>!('error' in r));
      if(commit&&valid){for(const row of parsed)prices.create(row);auditPriceBook(actor,'PRICE_BOOK_ITEMS_IMPORTED',id,{count:parsed.length});}
      return {rows:result,valid,imported:commit&&valid?parsed.length:0};
    }).immediate();
  }
  public saveItem(input:import('../../../shared/models/price-book').PriceBookItemInput,actor:string):void {
    const db=getDatabaseConnection();
    db.transaction(()=>{
      const book=this.findById(input.bookId);
      if(!book?.isActive||book.isDefault)throw new Error('Select an active non-default book.');
      const from=validDate(input.effectiveFrom),to=validDate(input.effectiveTo);
      if(!from||(to&&to<from)||(book.effectiveFrom&&from<book.effectiveFrom)||(book.effectiveTo&&(!to||to>book.effectiveTo)))throw new Error('Invalid effective period.');
      for(const value of [input.sellingPrice,input.mrp,...(input.wholesalePrice===undefined?[]:[input.wholesalePrice])]){
        if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1e9||Math.abs(value*100-Math.round(value*100))>1e-5)throw new Error('Enter valid non-negative prices with at most two decimals.');
      }
      const product=db.prepare('SELECT id,primaryUnitId FROM Product WHERE normalizedProductCode=? AND isActive=1').get(input.productCode.trim().toLowerCase().replace(/\s+/g,' ')) as {id:string;primaryUnitId:string}|undefined;
      if(!product)throw new Error('Unknown or inactive product code.');
      const prices=new ProductPriceRepository();
      if(input.replaceId){
        const old=db.prepare('SELECT * FROM ProductPrice WHERE id=? AND priceBookId=? AND productId=? AND isActive=1').get(input.replaceId,book.id,product.id) as {effectiveFrom:string;effectiveTo:string|null;uomId:string|null}|undefined;
        if(!old||(old.uomId&&old.uomId!==product.primaryUnitId)||from<=old.effectiveFrom||(old.effectiveTo&&from>old.effectiveTo)||to!==old.effectiveTo)throw new Error('Replacement must start after the original rate, within its existing period, and retain its end date.');
        const today=new Date();const localToday=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
        if(from<localToday)throw new Error('Replacement cannot be backdated.');
        const previousEnd=new Date(Date.parse(from)-86400000).toISOString().slice(0,10);
        prices.update(input.replaceId,{effectiveTo:previousEnd});
      }
      if(prices.hasOverlap(product.id,book.id,from,to,undefined,product.primaryUnitId))throw new Error('Overlapping active price.');
      const standard=prices.findActivePrice(product.id,DEFAULT_PRICE_BOOK_ID,from);
      if(!standard)throw new Error('No standard purchase cost at effective date.');
      const saved=prices.create({productId:product.id,priceBookId:book.id,uomId:product.primaryUnitId,purchasePrice:standard.purchasePrice,sellingPrice:input.sellingPrice,mrp:input.mrp,wholesalePrice:input.wholesalePrice,effectiveFrom:from,effectiveTo:to??undefined});
      auditPriceBook(actor,input.replaceId?'PRICE_BOOK_RATE_REPLACED':'PRICE_BOOK_ITEM_ADDED',book.id,{priceId:saved.id,previousId:input.replaceId,productId:product.id,from});
    }).immediate();
  }
  public exportCsv(id:string):string {
    if(!this.findById(id))throw new Error('Unknown price book.');
    const rows=getDatabaseConnection().prepare(`SELECT p.productCode,u.shortName unit,pp.sellingPrice,pp.wholesalePrice,pp.mrp,pp.effectiveFrom,pp.effectiveTo,pp.isActive FROM ProductPrice pp JOIN Product p ON p.id=pp.productId JOIN UnitOfMeasure u ON u.id=COALESCE(pp.uomId,p.primaryUnitId) WHERE pp.priceBookId=? ORDER BY p.productCode,pp.effectiveFrom`).all(id) as Record<string,unknown>[];
    const clean=(v:unknown)=>typeof v==='string'&&/^[\s]*[=+\-@]|^[\t\r\n]/.test(v)?"'"+v:v;
    return XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet([['Product Code','UOM','Selling Price','Wholesale Price','MRP','Effective From','Effective To','Active'],...rows.map(r=>Object.values(r).map(clean))]));
  }
  public list(): PriceBook[] {
    return getDatabaseConnection().prepare('SELECT * FROM PriceBook ORDER BY isDefault DESC, isActive DESC, name COLLATE NOCASE')
      .all().map(mapRowToPriceBook);
  }

  public prices(id: string, search: string, page: number): PriceBookPricePage {
    if (typeof id !== 'string' || typeof search !== 'string' || !Number.isInteger(page) || page < 1 || page > 1_000_000) {
      throw new Error('Invalid price book filter.');
    }
    const pageSize = 25;
    const today = new Date().toISOString().slice(0, 10);
    const items = getDatabaseConnection().prepare(`
      SELECT pp.id, p.name AS productName, p.productCode, u.shortName AS unit,
        pp.sellingPrice, pp.wholesalePrice, pp.mrp, pp.effectiveFrom, pp.effectiveTo,
        CASE WHEN pp.isActive = 0 OR p.isActive = 0 THEN 'INACTIVE'
          WHEN pp.effectiveFrom > @today THEN 'SCHEDULED'
          WHEN pp.effectiveTo < @today THEN 'EXPIRED' ELSE 'ACTIVE' END AS status
      FROM ProductPrice pp JOIN Product p ON p.id = pp.productId
      JOIN UnitOfMeasure u ON u.id = COALESCE(pp.uomId, p.primaryUnitId)
      WHERE pp.priceBookId = @id AND (p.name LIKE @search ESCAPE '!' OR p.productCode LIKE @search ESCAPE '!')
      ORDER BY p.name COLLATE NOCASE, p.productCode, u.shortName, pp.effectiveFrom DESC, pp.id
      LIMIT @limit OFFSET @offset`).all({
      id, today, search: '%' + search.trim().replace(/[!%_]/g, '!$&') + '%',
      limit: pageSize + 1, offset: (page - 1) * pageSize,
    }) as PriceBookPricePage['items'];
    return { items: items.slice(0, pageSize), hasNext: items.length > pageSize };
  }

  public getDefault(): PriceBook {
    try {
      const db = getDatabaseConnection();
      const row = db.prepare('SELECT * FROM PriceBook WHERE isDefault = 1 AND isActive = 1 LIMIT 1').get();
      if (!row) throw new RepositoryError('Default PriceBook not found. Database may need seeding.');
      return mapRowToPriceBook(row);
    } catch (err: any) {
      throw new RepositoryError(`Failed to get default price book: ${err.message}`);
    }
  }

  public findById(id: string): PriceBook | null {
    try {
      const db = getDatabaseConnection();
      const row = db.prepare('SELECT * FROM PriceBook WHERE id = ?').get(id);
      return row ? mapRowToPriceBook(row) : null;
    } catch (err: any) {
      throw new RepositoryError(`Failed to find price book: ${err.message}`);
    }
  }
}

function validDate(value?:string):string|null {
  if(!value)return null;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw new Error('Use a valid YYYY-MM-DD date.');
  return value;
}
function auditPriceBook(actor:string,action:string,id:string,details:object){
  getDatabaseConnection().prepare('INSERT INTO DmsSecurityEvent(shopId,actorUserId,action,entity,details,occurredAt) SELECT id,?,?,?,?,? FROM Shop LIMIT 1').run(actor,action,id,JSON.stringify(details),new Date().toISOString());
}
