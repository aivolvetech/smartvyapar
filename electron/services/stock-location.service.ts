import { StockLocationRepository } from '../database/repositories/stock-location.repository';
import { ShopRepository } from '../database/repositories/shop.repository';
import type {
  StockLocation,
  StockLocationCreateInput,
  StockLocationDetail,
  StockLocationFilter,
  StockLocationUpdateInput,
} from '../../shared/models/branch';

export class StockLocationService {
  private readonly repo = new StockLocationRepository();
  private readonly shopRepo = new ShopRepository();

  private requireShopId(): string {
    const shop = this.shopRepo.getShop();
    if (!shop) throw new Error('Set up the company profile before managing stock locations.');
    return shop.id;
  }

  public list(allowedLocationIds: string[] | null, filter?: StockLocationFilter): StockLocation[] {
    return this.repo.list(this.requireShopId(), allowedLocationIds, filter);
  }

  public branchForWrite(allowedLocationIds:string[]|null,id:string):string {
    if (allowedLocationIds!==null && !allowedLocationIds.includes(id))
      throw Error('This stock location is not assigned to your account.');
    return this.repo.branchForLocation(this.requireShopId(),id);
  }

  public getDetail(allowedLocationIds: string[] | null, id: string): StockLocationDetail {
    const shopId = this.requireShopId();
    if (allowedLocationIds !== null && !allowedLocationIds.includes(id)) {
      throw new Error('This stock location is not assigned to your account.');
    }
    return this.repo.getDetail(shopId, id);
  }

  public create(actorUserId: string | null, actorName: string, input: StockLocationCreateInput): StockLocation {
    return this.repo.create(this.requireShopId(), actorUserId, actorName, input);
  }

  public update(actorUserId: string | null, actorName: string, id: string, input: StockLocationUpdateInput): StockLocation {
    return this.repo.update(this.requireShopId(), actorUserId, actorName, id, input);
  }

  public setDefault(actorUserId: string | null, actorName: string, id: string): StockLocation {
    return this.repo.setDefault(this.requireShopId(), actorUserId, actorName, id);
  }

  public setActiveStatus(actorUserId: string | null, actorName: string, id: string, isActive: boolean): StockLocation {
    return this.repo.setActiveStatus(this.requireShopId(), actorUserId, actorName, id, isActive);
  }
}
