export function convertToBaseQuantity(
  transactionQuantity: number,
  conversionFactor: number,
  decimalAllowed: boolean,
  decimalPlaces = 3,
): number {
  if (transactionQuantity === undefined || transactionQuantity === null) {
    throw new Error('Transaction quantity is required.');
  }
  if (!conversionFactor || conversionFactor <= 0) {
    throw new Error('Conversion factor must be greater than zero.');
  }
  if (!decimalAllowed && Math.abs(transactionQuantity - Math.round(transactionQuantity)) > 1e-9) {
    throw new Error('FRACTIONAL_QUANTITY_NOT_ALLOWED');
  }

  const decimals = decimalAllowed ? Math.max(0, Math.min(6, decimalPlaces)) : 0;
  const factor = 10 ** decimals;
  return Math.round((transactionQuantity * conversionFactor + Number.EPSILON) * factor) / factor;
}
