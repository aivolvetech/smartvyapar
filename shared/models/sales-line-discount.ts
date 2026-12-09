export function calculateSalesLineDiscount(
  unitPricePaise: number,
  quantity: number,
  discountType: 'PERCENT' | 'AMOUNT' | 'NONE',
  discountValue: number,
  extraDiscountAmount = 0,
) {
  const grossPaise = Math.round(quantity * unitPricePaise);
  const unitDiscountPaise = discountType === 'PERCENT' ? Math.round(unitPricePaise * discountValue / 100)
    : discountType === 'AMOUNT' ? Math.round(discountValue * 100) : 0;
  const discountPaise = extraDiscountAmount > 0
    ? Math.round(grossPaise * discountValue / 100) + Math.round(extraDiscountAmount * 100)
    : Math.round(quantity * unitDiscountPaise);
  return { grossPaise, discountPaise, unitDiscountPaise };
}
