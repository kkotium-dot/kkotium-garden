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

// ============================================================================
// NAVER SYNC (D-NAVER-2, 2026-12-09)
// Shape verified against a LIVE GET /v2/products/origin-products/{no}
// response (product 13695332066, 2026-12-09):
//   originProduct.customerBenefit = {
//     immediateDiscountPolicy: { discountMethod: { value: 20, unitType: 'PERCENT' } },
//     reviewPointPolicy: { textReviewPoint, photoVideoReviewPoint,
//       afterUseTextReviewPoint, afterUsePhotoVideoReviewPoint, storeMemberReviewPoint },
//     freeInterestPolicy: { value: 3 },
//   }
// Note discountMethod is an OBJECT, not an array.
// Rule (operator-approved): what the seller typed in seed planting is what
// Naver gets. Fields the form does not edit (storeMemberReviewPoint, purchase
// points, gifts, multi-purchase discount, discount dates) are carried over from
// the live Naver value so an app update never wipes them.
// ============================================================================

export type NaverCustomerBenefit = Record<string, unknown>;

function obj(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

/** Discount method may be an object (verified live) or, defensively, a 1-item array. */
function firstMethod(v: unknown): Record<string, unknown> | undefined {
  if (Array.isArray(v)) return obj(v[0]);
  return obj(v);
}

/** Naver live customerBenefit -> app blob (used by import and backfill). Pure. */
export function fromNaverCustomerBenefit(cb: unknown): CustomerBenefit {
  const c = obj(cb) ?? {};
  const method = firstMethod(obj(c.immediateDiscountPolicy)?.discountMethod);
  const review = obj(c.reviewPointPolicy) ?? {};
  const interest = obj(c.freeInterestPolicy);
  return normalizeCustomerBenefit({
    discountValue: typeof method?.value === 'number' ? method.value : null,
    discountUnit: method?.unitType === 'WON' ? 'WON' : 'PERCENT',
    textReviewPoint: review.textReviewPoint ?? 0,
    photoReviewPoint: review.photoVideoReviewPoint ?? 0,
    installmentMonths: interest?.value ?? 0,
    reviewVisible: 'Y',
  });
}

/**
 * App blob -> Naver customerBenefit, merged over the live Naver value.
 * `current` is the live originProduct.customerBenefit (undefined for a new
 * product). Pure.
 */
export function toNaverCustomerBenefit(b: CustomerBenefit, current?: unknown): NaverCustomerBenefit {
  const cur = obj(current) ?? {};
  const out: NaverCustomerBenefit = { ...cur };

  // Instant discount — app value wins; none in the app means none on Naver.
  if (b.discountValue !== null && b.discountValue > 0) {
    const curPolicy = obj(cur.immediateDiscountPolicy) ?? {};
    const curMethod = firstMethod(curPolicy.discountMethod) ?? {};
    const method = { ...curMethod, value: b.discountValue, unitType: b.discountUnit };
    const policy: Record<string, unknown> = { ...curPolicy, discountMethod: method };
    // Keep mobile in step with PC (same rule the Excel export uses).
    if (curPolicy.mobileDiscountMethod) {
      policy.mobileDiscountMethod = { ...(firstMethod(curPolicy.mobileDiscountMethod) ?? {}), value: b.discountValue, unitType: b.discountUnit };
    }
    out.immediateDiscountPolicy = policy;
  } else {
    delete out.immediateDiscountPolicy;
  }

  // Review points — text/photo from the app; "after one month" mirror them
  // (Excel export rule); storeMemberReviewPoint kept from Naver (default 100,
  // same as the Excel notification-consent review point column).
  const curReview = obj(cur.reviewPointPolicy) ?? {};
  out.reviewPointPolicy = {
    ...curReview,
    textReviewPoint: b.textReviewPoint,
    photoVideoReviewPoint: b.photoReviewPoint,
    afterUseTextReviewPoint: b.textReviewPoint,
    afterUsePhotoVideoReviewPoint: b.photoReviewPoint,
    storeMemberReviewPoint: typeof curReview.storeMemberReviewPoint === 'number' ? curReview.storeMemberReviewPoint : 100,
  };

  // Interest-free installment — app value wins; 0 means none.
  if (b.installmentMonths > 0) {
    out.freeInterestPolicy = { ...(obj(cur.freeInterestPolicy) ?? {}), value: b.installmentMonths };
  } else {
    delete out.freeInterestPolicy;
  }
  return out;
}

/**
 * Instant discount in won for the margin column (Product.instant_discount),
 * derived from the benefit blob so the two can never drift. Pure.
 */
export function benefitDiscountWon(b: CustomerBenefit, salePrice: number): number | null {
  if (b.discountValue === null || b.discountValue <= 0 || !(salePrice > 0)) return null;
  return b.discountUnit === 'PERCENT'
    ? Math.floor((salePrice * Math.min(b.discountValue, 100)) / 100)
    : Math.min(b.discountValue, salePrice);
}
