/**
 * Line-item pricing rule:
 * - defaultQuantity > 1: pricePerUnit is a bundle price for that quantity.
 *   Line cost = pricePerUnit * (selectedQuantity / defaultQuantity)
 * - defaultQuantity === 1: standard per-unit price.
 *   Line cost = pricePerUnit * selectedQuantity
 */
export function calcLineCost(
  pricePerUnit: number,
  defaultQuantity: number,
  selectedQuantity: number
): number {
  if (defaultQuantity <= 1) {
    return pricePerUnit * selectedQuantity;
  }
  return pricePerUnit * (selectedQuantity / defaultQuantity);
}
