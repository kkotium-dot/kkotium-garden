// src/lib/shipping/shipping-drift.ts
// ============================================================================
// PAR-1 (2026-12-13) — shipping drift between the store, the app DB and the
// shipping recipe. Pure helpers shared by scripts/sync-shipping-from-store.ts,
// scripts/audit-shipping.ts and the daily check (cron/daily step S).
// The app never writes shipping to the store (#409). The DB follows the store:
//   FREE              -> free        (shippingFee kept: supplier fee basis)
//   PAID              -> paid        shippingFee = baseFee, threshold null
//   CONDITIONAL_FREE  -> conditional shippingFee = baseFee, threshold = freeConditionalAmount
//   UNIT/RANGE_QUANTITY_PAID -> paid shippingFee = baseFee, threshold null
//     (no DB column for per-quantity fees; the margin rule uses a one-item order)
// ============================================================================

import { deriveShippingFeeKind, type ShippingFeeFields } from './shipping-fee-kind';

export type DbShippingType = 'paid' | 'free' | 'conditional';

export interface StoreDelivery {
  feeType: string | null;
  kind: 'paid' | 'free' | 'conditional' | 'quantity' | 'unknown';
  baseFee: number | null;
  freeConditionalAmount: number | null;
  payType: string | null;
  bundleUsable: boolean | null;
  bundleGroupId: number | null;
  returnFee: number | null;
  exchangeFee: number | null;
  company: string | null;
}

const numOrNull = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || !Number.isFinite(n) ? null : n;
};

export function storeKind(t: string | null | undefined): StoreDelivery['kind'] {
  switch (String(t ?? '').toUpperCase()) {
    case 'PAID': return 'paid';
    case 'FREE': return 'free';
    case 'CONDITIONAL_FREE': return 'conditional';
    case 'UNIT_QUANTITY_PAID':
    case 'RANGE_QUANTITY_PAID':
    case 'QUANTITY_BASED': return 'quantity';
    default: return 'unknown';
  }
}

/** Delivery settings out of a GET origin-products response. null = none. */
export function readStoreDelivery(raw: any): StoreDelivery | null {
  const d = raw?.originProduct?.deliveryInfo;
  if (!d) return null;
  const fee = d.deliveryFee ?? {};
  const claim = d.claimDeliveryInfo ?? {};
  return {
    feeType: fee.deliveryFeeType ?? null,
    kind: storeKind(fee.deliveryFeeType),
    baseFee: numOrNull(fee.baseFee),
    freeConditionalAmount: numOrNull(fee.freeConditionalAmount),
    payType: fee.deliveryFeePayType ?? null,
    bundleUsable: typeof d.deliveryBundleGroupUsable === 'boolean' ? d.deliveryBundleGroupUsable : null,
    bundleGroupId: numOrNull(d.deliveryBundleGroupId),
    returnFee: numOrNull(claim.returnDeliveryFee),
    exchangeFee: numOrNull(claim.exchangeDeliveryFee),
    company: d.deliveryCompany ?? null,
  };
}

export interface DbShipping {
  shipping_fee_type: string | null;
  shippingFee: number | null;
  freeShippingThreshold: number | null;
}

export interface ShippingSyncChange {
  shipping_fee_type?: DbShippingType;
  shippingFee?: number;
  freeShippingThreshold?: number | null;
}

/** DB values the store implies. null = the store value cannot be mapped (left alone). */
export function dbShippingFromStore(s: StoreDelivery): { type: DbShippingType; fee: number | null; threshold: number | null } | null {
  switch (s.kind) {
    case 'free': return { type: 'free', fee: null, threshold: null };
    case 'paid':
    case 'quantity': return { type: 'paid', fee: s.baseFee, threshold: null };
    case 'conditional':
      return s.freeConditionalAmount && s.freeConditionalAmount > 0
        ? { type: 'conditional', fee: s.baseFee, threshold: s.freeConditionalAmount }
        : null;
    default: return null;
  }
}

/** Fields to change so the DB matches the store (empty = in sync). */
export function planShippingSync(db: DbShipping, store: StoreDelivery): ShippingSyncChange {
  const want = dbShippingFromStore(store);
  if (!want) return {};
  const out: ShippingSyncChange = {};
  if ((db.shipping_fee_type ?? 'paid') !== want.type) out.shipping_fee_type = want.type;
  if (want.fee != null && want.fee >= 0 && db.shippingFee !== want.fee) out.shippingFee = want.fee;
  if ((db.freeShippingThreshold ?? null) !== want.threshold) out.freeShippingThreshold = want.threshold;
  return out;
}

/** Linked recipe disagrees with the product's stored type. */
export function recipeMismatch(dbType: string | null, recipe: ShippingFeeFields | null | undefined): boolean {
  if (!recipe) return false;
  const k = deriveShippingFeeKind(recipe);
  const recipeType: DbShippingType = k === 'FREE' ? 'free' : k === 'CONDITIONAL_FREE' ? 'conditional' : 'paid';
  return recipeType !== (dbType ?? 'paid');
}

/** Stored daily-check summary (StoreSettings.shipping_drift). */
export interface ShippingDriftSummary {
  checkedAt: string;
  published: number;
  recipeDb: number;
  store: { checked: number; mismatch: number; failed: number; productIds: string[]; offset: number };
}
