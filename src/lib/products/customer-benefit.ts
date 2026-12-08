// src/lib/products/customer-benefit.ts
// ============================================================================
// CUSTOMER_BENEFIT_2026-12-09 — single authority for the seed-planting
// "benefit" settings (instant discount, review points, installment months,
// review visibility). Root cause it fixes: these values existed only in the
// Excel row built on the client, had no DB column, and so vanished every time
// the operator left seed planting and came back (operator report 2026-12-09).
//
// Stored as Product.customer_benefit (jsonb). Every reader/writer goes through
// normalizeCustomerBenefit so a partial or legacy blob can never crash a load.
//
// Scope note: the Naver Commerce API register payload does NOT send these yet
// (customerBenefit is not built in product-builder.ts). That is a separate,
// write-path change that needs the official field schema verified first.
// ============================================================================

export type DiscountUnit = 'PERCENT' | 'WON';

export interface CustomerBenefit {
  /** Instant discount amount; null = no discount. */
  discountValue: number | null;
  discountUnit: DiscountUnit;
  textReviewPoint: number;
  photoReviewPoint: number;
  installmentMonths: number;
  /** Naver "구매평 노출여부": Y / N. */
  reviewVisible: 'Y' | 'N';
}

/** Defaults mirror the seed-planting form's initial state. */
export const DEFAULT_CUSTOMER_BENEFIT: CustomerBenefit = {
  discountValue: null,
  discountUnit: 'PERCENT',
  textReviewPoint: 100,
  photoReviewPoint: 500,
  installmentMonths: 0,
  reviewVisible: 'Y',
};

function int(v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim());
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Parse any stored/legacy shape into a complete CustomerBenefit. Pure. */
export function normalizeCustomerBenefit(raw: unknown): CustomerBenefit {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CUSTOMER_BENEFIT };
  const o = raw as Record<string, unknown>;
  const unitRaw = String(o.discountUnit ?? '').toUpperCase();
  // The form uses '%' / the Korean won sign; storage uses PERCENT / WON.
  const discountUnit: DiscountUnit =
    unitRaw === 'WON' || unitRaw === '원' ? 'WON' : 'PERCENT';
  const dv = o.discountValue === null || o.discountValue === undefined || o.discountValue === ''
    ? null
    : int(o.discountValue, 0, 0, discountUnit === 'PERCENT' ? 99 : 100_000_000);
  return {
    discountValue: dv && dv > 0 ? dv : null,
    discountUnit,
    textReviewPoint: int(o.textReviewPoint, DEFAULT_CUSTOMER_BENEFIT.textReviewPoint),
    photoReviewPoint: int(o.photoReviewPoint, DEFAULT_CUSTOMER_BENEFIT.photoReviewPoint),
    installmentMonths: int(o.installmentMonths, 0, 0, 24),
    reviewVisible: String(o.reviewVisible ?? 'Y').toUpperCase() === 'N' ? 'N' : 'Y',
  };
}

/** Form unit label <-> storage unit. The form keeps '%' or the won sign. */
export function unitToForm(u: DiscountUnit): string {
  return u === 'WON' ? '원' : '%';
}

/**
 * Excel row fields (naverExcelJS columns 60-78) derived from a benefit blob,
 * same mapping the seed-planting client used when it built the row itself.
 */
export function benefitToExcelFields(b: CustomerBenefit) {
  const has = b.discountValue !== null && b.discountValue > 0;
  const unit = unitToForm(b.discountUnit);
  return {
    discountValue: has ? (b.discountValue as number) : undefined,
    discountUnit: has ? unit : undefined,
    mobileDiscountValue: has ? String(b.discountValue) : undefined,
    mobileDiscountUnit: has ? unit : undefined,
    textReviewPoint: b.textReviewPoint,
    photoReviewPoint: b.photoReviewPoint,
    monthTextReviewPoint: b.textReviewPoint,
    monthPhotoReviewPoint: b.photoReviewPoint,
    installmentMonths: b.installmentMonths,
    reviewVisible: b.reviewVisible,
  };
}
