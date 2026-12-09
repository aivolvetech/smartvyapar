import { convertToBaseQuantity } from '../../shared/models/base-quantity';

export class ConversionEngineService {
  public convertToBaseQuantity(
    transactionQuantity: number,
    conversionFactor: number,
    decimalAllowed: boolean,
    decimalPlaces = 3,
  ): number {
    return convertToBaseQuantity(transactionQuantity, conversionFactor, decimalAllowed, decimalPlaces);
  }
}
