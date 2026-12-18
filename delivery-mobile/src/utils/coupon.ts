import type { AppliedCouponResult } from '@/types/order.types';

export interface EffectiveCouponEvaluation {
  eligible: boolean;
  discountAmount: number;
  missingAmount: number;
}

/**
 * Recalcula el descuento de un cupón aplicado cuando cambia el subtotal del carrito,
 * evitando montos congelados en memoria local tras sumar o restar unidades.
 */
export function evaluateAppliedCoupon(
  coupon: AppliedCouponResult | null,
  subtotal: number,
  riderDiscount = 0,
): EffectiveCouponEvaluation {
  if (!coupon || subtotal <= 0) {
    return { eligible: false, discountAmount: 0, missingAmount: 0 };
  }

  const minAmount = Math.max(0, Number(coupon.minOrderAmount ?? 0));
  if (minAmount > 0 && subtotal < minAmount) {
    return {
      eligible: false,
      discountAmount: 0,
      missingAmount: Math.ceil(minAmount - subtotal),
    };
  }

  let rawDiscount =
    coupon.discountType === 'PERCENTAGE'
      ? (subtotal * coupon.discountValue) / 100
      : coupon.discountValue;

  if (
    coupon.discountType === 'PERCENTAGE' &&
    typeof coupon.maxDiscountAmount === 'number' &&
    coupon.maxDiscountAmount > 0
  ) {
    rawDiscount = Math.min(rawDiscount, coupon.maxDiscountAmount);
  }

  const maxAllowed = Math.max(0, subtotal - riderDiscount);
  const discountAmount = Math.min(Math.round(rawDiscount), maxAllowed);

  return {
    eligible: discountAmount > 0,
    discountAmount,
    missingAmount: 0,
  };
}
