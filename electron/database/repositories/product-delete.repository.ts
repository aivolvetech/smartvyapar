import { getDatabaseConnection } from '../database-connection';
import type { ProductDeleteResult } from '../../../shared/models/product-delete';
const owned = new Set(['ProductBarcode','ProductPrice','ProductUOM']);
const quote = (name:string) => '"' + name.replace(/"/g,'""') + '"';
interface Column {name:string}
interface ForeignKey {table:string; from:string; to:string}
export class ProductDeleteRepository {
  deleteUnused(shopId:string, ids:readonly string[]): ProductDeleteResult {
    const db=getDatabaseConnection();
    // Products are company-wide masters in a single-company encrypted database.
    const shops=db.prepare('SELECT id FROM Shop LIMIT 2').all() as {id:string}[];
    if(shops.length!==1 || shops[0].id!==shopId)throw new Error('Company ownership could not be established.');
    if(Number(db.pragma('foreign_keys',{simple:true}))!==1)throw new Error('Database integrity checks are unavailable.');
    const tables=(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as {name:string}[]).map(({name})=>({name,columns:db.prepare('PRAGMA table_info('+quote(name)+')').all() as Column[],keys:db.prepare('PRAGMA foreign_key_list('+quote(name)+')').all() as ForeignKey[]}));
    const blocked:ProductDeleteResult['blocked']=[];
    let deletedCount=0;
    db.transaction(()=>{
      for(const id of ids){
        const product=db.prepare('SELECT id, productCode FROM Product WHERE id=?').get(id) as {id:string;productCode:string}|undefined;
        if(!product){blocked.push({id,productCode:'Unavailable',reason:'Product not found in this company.',canDeactivate:false});continue;}
        // Protect references to the product and its owned master children, including non-FK legacy productId columns.
        let reason:string|undefined;
        for(const t of tables){
          if(t.name==='Product'||owned.has(t.name))continue;
          const direct=new Set(t.columns.filter(c=>c.name.toLowerCase()==='productid').map(c=>c.name));
          for(const fk of t.keys)if(fk.table.toLowerCase()==='product'&&(!fk.to||fk.to==='id'))direct.add(fk.from);
          if([...direct].some(c=>!!db.prepare('SELECT 1 FROM '+quote(t.name)+' WHERE '+quote(c)+'=? LIMIT 1').get(id))){reason='Referenced by '+t.name+'. Deactivate instead.';break;}
          const childRefs=t.keys.filter(k=>owned.has(k.table)&&(!k.to||k.to==='id')).map(k=>({column:k.from,table:k.table}));
          for(const c of t.columns)if(c.name.toLowerCase()==='productuomid')childRefs.push({column:c.name,table:'ProductUOM'});
          if(childRefs.some(r=>!!db.prepare('SELECT 1 FROM '+quote(t.name)+' WHERE '+quote(r.column)+' IN (SELECT id FROM '+quote(r.table)+' WHERE productId=?) LIMIT 1').get(id))){reason='Referenced by '+t.name+'. Deactivate instead.';break;}
        }
        if(reason){blocked.push({id,productCode:product.productCode,reason,canDeactivate:true});continue;}
        // A nested transaction rolls back only this candidate if a constraint blocks deletion.
        try{
          db.transaction(()=>{
            for(const table of ['ProductBarcode','ProductPrice','ProductUOM'])db.prepare('DELETE FROM '+quote(table)+' WHERE productId=?').run(id);
            if(db.prepare('DELETE FROM Product WHERE id=?').run(id).changes!==1)throw new Error('Product not found.');
          })();
          deletedCount++;
        }catch(error){
          if(!(error instanceof Error)||!('code' in error)||!String(error.code).startsWith('SQLITE_CONSTRAINT'))throw error;
          blocked.push({id,productCode:product.productCode,reason:'Protected database reference. Deactivate instead.',canDeactivate:true});
        }
      }
    })();
    return {deletedCount,blockedCount:blocked.length,blocked};
  }
}
