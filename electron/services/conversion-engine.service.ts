export class ConversionEngineService {
  /**
   * Converts transaction quantity to product base quantity using conversion factor
   * and respects decimal constraints.
   */
  public convertToBaseQuantity(
    transactionQuantity: number,
    conversionFactor: number,
    decimalAllowed: boolean,
    decimalPlaces = 3
  ): number {
    if (transactionQuantity === undefined || transactionQuantity === null) {
      throw new Error('Transaction quantity is required.');
    }
    if (!conversionFactor || conversionFactor <= 0) {
      throw new Error('Conversion factor must be greater than zero.');
    }

    // 1. Validate decimal quantity rule
    if (!decimalAllowed) {
      // Check if it has a fractional part
      if (Math.abs(transactionQuantity - Math.round(transactionQuantity)) > 1e-9) {
        throw new Error('FRACTIONAL_QUANTITY_NOT_ALLOWED');
      }
    }

    // 2. Perform decimal-safe arithmetic multiplication
    const baseQuantity = transactionQuantity * conversionFactor;
    
    // Round to avoid IEEE 754 floating-point errors, up to decimalPlaces + 3 (for safety)
    const decimals = decimalAllowed ? Math.max(0, Math.min(6, decimalPlaces)) : 0;
    const factor = Math.pow(10, decimals);
    return Math.round((baseQuantity + Number.EPSILON) * factor) / factor;
  }
}
