import { getDatabaseConnection } from '../database/database-connection';
import { POSResolvedPrice, POSPriceSource, POSWarning } from '../../shared/types/pos';

export class SalesPriceResolutionService {
  /**
   * Resolves the selling price of a product for a given customer and shop on a specific date,
   * taking into account the selected UOM and falling back to base price * conversion factor.
   */
  public resolvePrice(input: {
    shopId: string;
    productId: string;
    customerId?: string;
    draftDate?: string;
    uomId?: string | null;
  }): POSResolvedPrice {
    const db = getDatabaseConnection();
    const today = new Date().toISOString().split('T')[0];
    const draftDate = input.draftDate ? input.draftDate.trim().split('T')[0] : today;

    // Load product
    const product = db.prepare('SELECT * FROM Product WHERE id = ?').get(input.productId) as any;
    if (!product) {
      throw new Error(`Product with ID ${input.productId} not found.`);
    }
    if (!product.isActive) {
      throw new Error(`Product ${product.name} is inactive.`);
    }

    const warnings: POSWarning[] = [];

    // Resolve conversion factor and target UOM
    const targetUomId = input.uomId || product.primaryUnitId;
    let conversionFactor = 1.0;

    if (targetUomId !== product.primaryUnitId) {
      const mapping = db.prepare('SELECT conversionFactor FROM ProductUOM WHERE productId = ? AND uomId = ? AND isActive = 1').get(product.id, targetUomId) as any;
      if (!mapping) {
        throw new Error(`Selected unit of measure is not allowed or inactive for product.`);
      }
      conversionFactor = Number(mapping.conversionFactor);
    }

    // Try to resolve EXPLICIT price for the selected UOM
    const explicitPrice = this.resolvePriceForUom(db, product, input.customerId, input.shopId, draftDate, targetUomId, warnings);
    if (explicitPrice) {
      return {
        ...explicitPrice,
        priceType: 'EXPLICIT'
      };
    }

    // If target UOM is different from base, try resolving base UOM price and derive it
    if (targetUomId !== product.primaryUnitId) {
      const basePrice = this.resolvePriceForUom(db, product, input.customerId, input.shopId, draftDate, product.primaryUnitId, warnings);
      if (basePrice) {
        return {
          productId: product.id,
          priceBookId: basePrice.priceBookId,
          priceBookCode: basePrice.priceBookCode,
          priceSource: basePrice.priceSource,
          sellingPrice: basePrice.sellingPrice * conversionFactor,
          mrp: basePrice.mrp * conversionFactor,
          minimumSellingPrice: null,
          minimumSellingPriceConfigured: false,
          effectiveFrom: basePrice.effectiveFrom,
          effectiveTo: basePrice.effectiveTo,
          resolvedAt: new Date().toISOString(),
          warnings: [...basePrice.warnings, 'DERIVED_PRICE_FALLBACK' as POSWarning],
          priceType: 'DERIVED'
        };
      }
    }

    throw new Error(`No valid price found for Product ${product.name} (Code: ${product.productCode}) for UOM ${targetUomId}.`);
  }

  /**
   * Resolves the price for a specific UOM (without falling back to derived calculations)
   */
  private resolvePriceForUom(
    db: any,
    product: any,
    customerId: string | undefined,
    shopId: string,
    draftDate: string,
    uomId: string,
    warnings: POSWarning[]
  ): POSResolvedPrice | null {
    // Step 1: Customer Price Book
    if (customerId) {
      const customer = db.prepare('SELECT * FROM Customer WHERE id = ?').get(customerId) as any;
      if (customer && customer.priceBookId) {
        // Validate Price Book
        const pb = db.prepare('SELECT * FROM PriceBook WHERE id = ?').get(customer.priceBookId) as any;
        if (!pb || !pb.isActive || 
            (pb.effectiveFrom && pb.effectiveFrom > draftDate) || 
            (pb.effectiveTo && pb.effectiveTo < draftDate)) {
          if (!warnings.includes('CUSTOMER_PRICE_BOOK_INACTIVE')) warnings.push('CUSTOMER_PRICE_BOOK_INACTIVE');
        } else {
          // Resolve price in Customer Price Book
          const price = this.findPriceInBook(db, product.id, customer.priceBookId, draftDate, uomId);
          if (price) {
            return this.buildResult(product.id, customer.priceBookId, pb.code, 'CUSTOMER_PRICE_BOOK', price,
              warnings.filter(warning => warning !== 'CUSTOMER_PRICE_NOT_FOUND'));
          }
          if (!warnings.includes('CUSTOMER_PRICE_NOT_FOUND')) warnings.push('CUSTOMER_PRICE_NOT_FOUND');
        }
      }
    }

    // Step 2: Shop StorePriceBook mappings
    const mappings = db.prepare(`
      SELECT * FROM StorePriceBook
      WHERE shopId = ? AND isActive = 1
    `).all(shopId) as any[];

    // Filter by dates
    const validMappings = mappings.filter(m => {
      const fromValid = !m.effectiveFrom || m.effectiveFrom <= draftDate;
      const toValid = !m.effectiveTo || m.effectiveTo >= draftDate;
      return fromValid && toValid;
    });

    // Sort by priority ASC (lowest numeric wins)
    validMappings.sort((a, b) => (a.priority ?? 1) - (b.priority ?? 1));

    for (const map of validMappings) {
      const pb = db.prepare('SELECT * FROM PriceBook WHERE id = ?').get(map.priceBookId) as any;
      if (pb && pb.isActive && 
          (!pb.effectiveFrom || pb.effectiveFrom <= draftDate) && 
          (!pb.effectiveTo || pb.effectiveTo >= draftDate)) {
        const price = this.findPriceInBook(db, product.id, map.priceBookId, draftDate, uomId);
        if (price) {
          return this.buildResult(product.id, map.priceBookId, pb.code, 'SHOP_PRICE_BOOK', price, warnings);
        }
      }
    }

    // Step 3: Standard Price Book (Default)
    const standardPb = db.prepare('SELECT * FROM PriceBook WHERE isDefault = 1 AND isActive = 1 LIMIT 1').get() as any;
    if (standardPb && 
        (!standardPb.effectiveFrom || standardPb.effectiveFrom <= draftDate) && 
        (!standardPb.effectiveTo || standardPb.effectiveTo >= draftDate)) {
      const price = this.findPriceInBook(db, product.id, standardPb.id, draftDate, uomId);
      if (price) {
        return this.buildResult(product.id, standardPb.id, standardPb.code, 'STANDARD_PRICE_BOOK', price, warnings);
      }
    }

    // Step 4: Product Fallback (only applicable if we are searching for the base UOM)
    if (uomId === product.primaryUnitId) {
      if (product.cachedSellingPrice !== null && product.cachedSellingPrice !== undefined) {
        const sellingPrice = Number(product.cachedSellingPrice);
        if (Number.isFinite(sellingPrice) && sellingPrice >= 0) {
          const mrp = product.cachedMrp !== null && product.cachedMrp !== undefined ? Number(product.cachedMrp) : sellingPrice;
          const fallbackPrice = {
            sellingPrice,
            mrp,
            effectiveFrom: null,
            effectiveTo: null
          };
          const fallbackWarnings = [...warnings];
          if (!fallbackWarnings.includes('FALLBACK_PRICE_USED' as POSWarning)) {
            fallbackWarnings.push('FALLBACK_PRICE_USED' as POSWarning);
          }
          return this.buildResult(product.id, null, null, 'PRODUCT_FALLBACK', fallbackPrice, fallbackWarnings);
        }
      }
    }

    return null;
  }

  private findPriceInBook(db: any, productId: string, priceBookId: string, draftDate: string, uomId: string) {
    // Find prices where uomId matches, or uomId is NULL (but only if requested UOM is the base unit of the product)
    const prices = db.prepare(`
      SELECT * FROM ProductPrice
      WHERE productId = ? AND priceBookId = ? AND isActive = 1
        AND (
          uomId = ?
          OR
          (uomId IS NULL AND ? = (SELECT primaryUnitId FROM Product WHERE id = ?))
        )
    `).all(productId, priceBookId, uomId, uomId, productId) as any[];

    // Filter by dates
    const validPrices = prices.filter(p => {
      const fromValid = !p.effectiveFrom || p.effectiveFrom <= draftDate;
      const toValid = !p.effectiveTo || p.effectiveTo >= draftDate;
      const priceValid = Number.isFinite(p.sellingPrice) && p.sellingPrice >= 0 && Number.isFinite(p.mrp) && p.mrp >= 0;
      return fromValid && toValid && priceValid;
    });

    const explicit = validPrices.filter(price => price.uomId === uomId);
    const candidates = explicit.length ? explicit : validPrices;
    if (candidates.length === 0) {
      return null;
    }

    if (candidates.length >= 2) {
      throw new Error(`PRICE_CONFLICT: Multiple overlapping active prices found for Product ID ${productId} in PriceBook ${priceBookId} on ${draftDate}.`);
    }

    return candidates[0];
  }

  private buildResult(
    productId: string,
    priceBookId: string | null,
    priceBookCode: string | null,
    priceSource: POSPriceSource,
    price: { sellingPrice: number; mrp: number; effectiveFrom: string | null; effectiveTo: string | null },
    warnings: POSWarning[]
  ): POSResolvedPrice {
    const activeWarnings = [...warnings];
    if (price.sellingPrice === 0) {
      if (!activeWarnings.includes('ZERO_SELLING_PRICE' as POSWarning)) {
        activeWarnings.push('ZERO_SELLING_PRICE' as POSWarning);
      }
    }

    return {
      productId,
      priceBookId,
      priceBookCode,
      priceSource,
      sellingPrice: price.sellingPrice,
      mrp: price.mrp,
      minimumSellingPrice: null,
      minimumSellingPriceConfigured: false,
      effectiveFrom: price.effectiveFrom,
      effectiveTo: price.effectiveTo,
      resolvedAt: new Date().toISOString(),
      warnings: activeWarnings
    };
  }
}
