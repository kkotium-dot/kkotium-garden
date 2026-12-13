// src/lib/shipping/shipping-fee-kind.ts
// ============================================================================
// SHIPPING_FEE_KIND_2026-12-09 — single authority for "what kind of shipping
// fee does this template mean". Root cause it replaces: FOUR incompatible
// numeric code tables for ShippingTemplate.shippingType were in use at once:
//   - 배송 레시피 page / seed-planting / sync-delivery : 1,2=유료 3=조건부 4=무료
//   - seed-planting template modal                   : 1=유료 2=조건부 3=무료
//   - Naver register builder (product-builder.ts)    : 0=무료 1=유료 2=조건부
//   - 정원 창고 list label                            : 2=무료 3=조건부
// so the same row was read differently per screen (e.g. a 조건부 무료 template
// saved on the 배송 레시피 page was PUBLISHED to Naver as 유료).
//
// Rule: the fee kind is derived from the money fields, which every screen
// writes consistently, instead of from the ambiguous code:
//   shippingFee === 0          -> FREE
//   freeThreshold > 0          -> CONDITIONAL_FREE
//   otherwise                  -> PAID
// The stored code is only a fallback when the money fields are missing.
// New writes always store the canonical code (1 / 3 / 4) below.
// ============================================================================

export type ShippingFeeKind = 'FREE' | 'CONDITIONAL_FREE' | 'PAID';

/** Canonical stored code (배송 레시피 page table). */
export const SHIPPING_TYPE_CODE: Record<ShippingFeeKind, number> = {
  PAID: 1,
  CONDITIONAL_FREE: 3,
  FREE: 4,
};

/** Product.shipping_fee_type value for each kind. */
export const SHIPPING_FEE_TYPE_OF_KIND: Record<ShippingFeeKind, 'paid' | 'conditional' | 'free'> = {
  PAID: 'paid',
  CONDITIONAL_FREE: 'conditional',
  FREE: 'free',
};

/**
 * PAR-2: the ONE conversion from a recipe code (shipping_templates.shipping_type,
 * canonical table: 1,2 = 유료 · 3 = 조건부 · 4 = 무료) to Product.shipping_fee_type.
 * Unknown code -> null.
 */
export function shippingFeeTypeFromCode(code: number | string | null | undefined): 'paid' | 'conditional' | 'free' | null {
  const n = Number(code);
  if (n === 1 || n === 2) return 'paid';
  if (n === 3) return 'conditional';
  if (n === 4) return 'free';
  return null;
}

/** Product.shipping_fee_type of a recipe (money fields first, code as fallback). */
export function shippingFeeTypeOfTemplate(t: ShippingFeeFields | null | undefined): 'paid' | 'conditional' | 'free' {
  return SHIPPING_FEE_TYPE_OF_KIND[deriveShippingFeeKind(t)];
}

/** Seller-facing label. */
export const SHIPPING_FEE_KIND_LABEL: Record<ShippingFeeKind, string> = {
  PAID: '유료',
  CONDITIONAL_FREE: '조건부 무료',
  FREE: '무료',
};

export interface ShippingFeeFields {
  shippingType?: number | string | null;
  shippingFee?: number | string | null;
  freeThreshold?: number | string | null;
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Derive the fee kind from a template-like object. Pure. */
export function deriveShippingFeeKind(t: ShippingFeeFields | null | undefined): ShippingFeeKind {
  if (!t) return 'PAID';
  const fee = num(t.shippingFee);
  const threshold = num(t.freeThreshold);
  if (fee === 0) return 'FREE';
  if (threshold !== null && threshold > 0) return 'CONDITIONAL_FREE';
  if (fee !== null && fee > 0) return 'PAID';
  // Money fields missing — fall back to the canonical code table.
  const code = num(t.shippingType);
  if (code === 4) return 'FREE';
  if (code === 3) return 'CONDITIONAL_FREE';
  return 'PAID';
}

/** Label for any template-like object. */
export function shippingFeeKindLabel(t: ShippingFeeFields | null | undefined): string {
  return SHIPPING_FEE_KIND_LABEL[deriveShippingFeeKind(t)];
}

/** Code the Naver register builder expects (product-builder.ts: 0/1/2). */
export function toBuilderShippingType(t: ShippingFeeFields | null | undefined): number {
  const kind = deriveShippingFeeKind(t);
  return kind === 'FREE' ? 0 : kind === 'CONDITIONAL_FREE' ? 2 : 1;
}

/**
 * Normalize a template write: canonical code + free threshold only when the
 * kind is CONDITIONAL_FREE (a stale threshold left on a 유료 template would
 * otherwise be read back as 조건부 무료).
 */
export function normalizeShippingWrite(kind: ShippingFeeKind, fee: number, threshold: number | null): {
  shippingType: number;
  shippingFee: number;
  freeThreshold: number | null;
} {
  return {
    shippingType: SHIPPING_TYPE_CODE[kind],
    shippingFee: kind === 'FREE' ? 0 : fee,
    freeThreshold: kind === 'CONDITIONAL_FREE' && threshold && threshold > 0 ? threshold : null,
  };
}

/** Map a raw select value from any legacy form to a kind (code-table aware). */
export function kindFromLegacySelect(value: string, table: 'modal' | 'recipe'): ShippingFeeKind {
  const n = Number(value);
  if (table === 'modal') return n === 3 ? 'FREE' : n === 2 ? 'CONDITIONAL_FREE' : 'PAID';
  return n === 4 ? 'FREE' : n === 3 ? 'CONDITIONAL_FREE' : 'PAID';
}
