// src/lib/products/product-margin.ts
// S (2026-12-12): the ONE rule for the stored Product.margin (%), used by
// create (POST /api/products), every edit path (PUT /api/products,
// PUT + PATCH /api/products/[id]) and the poller's supplier-price fill.
// AB (2026-12-12): the fee is the seller-grade rate (getStoredMarginRates() in
// seller-grade.server.ts -> StoreSettings.sellerGrade). Omitted -> '영세' default.
// No supplier price (imported listings store 0) -> 0, never an invented margin (A-2, #334).
//
// MARGIN-FIX (2026-12-12): who pays the shipping decides the seller's shipping
// cost. Before this, the product's shippingFee was always subtracted as a
// seller cost, even though every product is shipping_fee_type 'paid' (the buyer
// pays the 3,000) — cheap items showed margins like -334%.
//   buyer pays ('paid', and conditional-free counted as a single order):
//     net = supplierShippingFee - shippingFee (received) + shippingFee x order-mgmt fee
//   seller pays ('free'): net = supplierShippingFee (full cost)
// Fee basis, measured on 50 live orders (getOrderDetails, read only, 2026-12-12):
// paymentCommission (order mgmt) and the sales-linked commission are both charged
// on productOrder.totalPaymentAmount, which excludes deliveryFeeAmount. The fee
// Naver takes on the shipping fee itself is not in that response; the rule
// charges the grade's order-management rate on it (Npay fee on the whole buyer
// payment) and no sales fee.
// Calculators that keep their own extra costs (return risk, packaging, ads) take
// their shipping input from sellerShippingCost() so the shipping rule is shared.
import { NAVER_DEFAULT_FEE_RATE, getOrderMgmtFeeRateByGrade } from '@/lib/naver-fee-rates-2026';

/** Buyer-charged shipping fee when nothing better is known (Product.shippingFee default). */
export const DEFAULT_BUYER_SHIPPING_FEE = 3000;

export type ShippingPayer = 'buyer' | 'seller';

export interface MarginShipping {
  /** Product.shipping_fee_type or the form's 배송비 유형: paid/유료/PAID, free/무료/FREE, conditional/조건부 무료/CONDITIONAL_FREE. */
  shippingFeeType?: string | null;
  /** Shipping fee the buyer is charged (Product.shippingFee). */
  shippingFee?: number | null;
  /** What the supplier charges the seller to ship (Product.supplierShippingFee). Missing -> shippingFee. */
  supplierShippingFee?: number | null;
}

/**
 * Shipping fields of a stored Product row (or a list item built from one), with
 * the column defaults ('paid', 3000) filled in for fields the caller did not load.
 */
export function productShipping(p: {
  shipping_fee_type?: string | null;
  shippingFee?: number | null;
  supplierShippingFee?: number | null;
}): MarginShipping {
  const fee = p.shippingFee == null ? DEFAULT_BUYER_SHIPPING_FEE : Number(p.shippingFee) || 0;
  return {
    shippingFeeType: p.shipping_fee_type || 'paid',
    shippingFee: fee,
    supplierShippingFee: p.supplierShippingFee == null ? DEFAULT_BUYER_SHIPPING_FEE : Number(p.supplierShippingFee) || 0,
  };
}

/**
 * Shipping of a sourcing candidate (no product row yet): the store lists every
 * product with the buyer paying (shipping_fee_type 'paid', 3,000), and the
 * supplier's crawled shipping fee is what the seller pays out. Missing -> 3,000.
 */
export function sourcingShipping(supplierShipFee?: number | null): MarginShipping {
  const sup = typeof supplierShipFee === 'number' && Number.isFinite(supplierShipFee) && supplierShipFee >= 0 ? supplierShipFee : DEFAULT_BUYER_SHIPPING_FEE;
  return { shippingFeeType: 'paid', shippingFee: DEFAULT_BUYER_SHIPPING_FEE, supplierShippingFee: sup };
}

export interface MarginRates {
  /** Total Naver fee on the product price (grade order-mgmt + sales fee, VAT incl.). */
  feeRate: number;
  /** Order-management (Npay) fee alone — what the buyer-paid shipping fee carries. */
  orderMgmtFeeRate: number;
}

export const DEFAULT_MARGIN_RATES: MarginRates = {
  feeRate: NAVER_DEFAULT_FEE_RATE,
  orderMgmtFeeRate: getOrderMgmtFeeRateByGrade(),
};

export interface ShippingCost {
  payer: ShippingPayer;
  /** Conditional free shipping, counted as a single order below the threshold (buyer pays). */
  singleOrderBasis: boolean;
  supplierShippingFee: number;
  /** Shipping fee received from the buyer (0 when the seller pays). */
  received: number;
  /** Order-management fee on the received shipping fee. */
  feeOnReceived: number;
  /** Seller's net shipping cost (negative = the seller keeps a little). */
  net: number;
}

const n0 = (v: number | null | undefined) => {
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? x : 0;
};

/** Normalize the many spellings of the shipping fee type. Unknown/empty -> null. */
export function normalizeShippingFeeType(t: string | null | undefined): 'paid' | 'free' | 'conditional' | null {
  const s = String(t ?? '').trim().toLowerCase().replace(/[\s_-]/g, '');
  if (!s) return null;
  if (s === 'free' || s === '무료' || s === '0' || s === '4') return 'free';
  if (s.includes('conditional') || s.includes('조건부') || s === '2' || s === '3') return 'conditional';
  if (s === 'paid' || s === '유료' || s === '1') return 'paid';
  return null;
}

const FORM_LABEL = { paid: '유료', free: '무료', conditional: '조건부 무료' } as const;

/**
 * SEED-FORM-SHIPPING (2026-12-13): stored Product.shipping_fee_type -> the 씨앗심기
 * form's 배송비유형 value (SHIPPING_FEE_TYPES code). Unknown/empty -> null, so the
 * caller keeps its default instead of guessing.
 */
export function shippingFeeTypeFormLabel(t: string | null | undefined): '유료' | '무료' | '조건부 무료' | null {
  const k = normalizeShippingFeeType(t);
  return k ? FORM_LABEL[k] : null;
}

/**
 * The seller's net shipping cost for one order — the single shipping rule.
 * Type unknown -> the seller pays in full (conservative, the old behaviour);
 * Product rows always carry a type (default 'paid').
 */
export function sellerShippingCost(s: MarginShipping, orderMgmtFeeRate: number = DEFAULT_MARGIN_RATES.orderMgmtFeeRate): ShippingCost {
  const type = normalizeShippingFeeType(s.shippingFeeType);
  const fee = n0(s.shippingFee);
  const supplier = s.supplierShippingFee == null ? fee : n0(s.supplierShippingFee);
  if (type === 'paid' || type === 'conditional') {
    const feeOnReceived = Math.round(fee * orderMgmtFeeRate);
    return {
      payer: 'buyer',
      singleOrderBasis: type === 'conditional',
      supplierShippingFee: supplier,
      received: fee,
      feeOnReceived,
      net: supplier - fee + feeOnReceived,
    };
  }
  return { payer: 'seller', singleOrderBasis: false, supplierShippingFee: supplier, received: 0, feeOnReceived: 0, net: supplier };
}

/** One-line label for calculator breakdowns, e.g. '배송비: 구매자 부담 · 순 −58원'. */
export function shippingCostLabel(c: ShippingCost): string {
  const amt = `${c.net > 0 ? '−' : c.net < 0 ? '+' : ''}${Math.abs(c.net).toLocaleString('ko-KR')}원`;
  const who = c.payer === 'buyer' ? '구매자 부담' : '판매자 부담';
  return `배송비: ${who}${c.singleOrderBasis ? '(단건 기준)' : ''} · 순 ${amt}`;
}

export interface ProductMargin {
  fee: number;
  shipping: ShippingCost;
  profit: number;
  /** Unrounded margin %. */
  margin: number;
}

/** Profit and margin % of one sale under the single rule. */
export function productMargin(
  supplierPrice: number | null | undefined,
  salePrice: number | null | undefined,
  shipping: MarginShipping,
  rates: MarginRates = DEFAULT_MARGIN_RATES,
): ProductMargin {
  const sp = n0(supplierPrice);
  const sale = n0(salePrice);
  const ship = sellerShippingCost(shipping, rates.orderMgmtFeeRate);
  const fee = sale * rates.feeRate;
  const profit = sale - sp - ship.net - fee;
  return { fee, shipping: ship, profit, margin: sale > 0 ? (profit / sale) * 100 : 0 };
}

/** Stored Product.margin (%), rounded. 0 when either price is missing. */
export function storedMarginPct(
  supplierPrice: number | null | undefined,
  salePrice: number | null | undefined,
  shipping: MarginShipping,
  rates: MarginRates = DEFAULT_MARGIN_RATES,
): number {
  if (n0(supplierPrice) <= 0 || n0(salePrice) <= 0) return 0;
  return Math.round(productMargin(supplierPrice, salePrice, shipping, rates).margin);
}

/**
 * Lowest sale price (rounded up to 100원) whose margin under the single rule
 * reaches targetPct. 0 when unreachable or no supplier price.
 */
export function priceForTargetMargin(
  supplierPrice: number | null | undefined,
  shipping: MarginShipping,
  targetPct: number,
  rates: MarginRates = DEFAULT_MARGIN_RATES,
): number {
  const sp = n0(supplierPrice);
  if (sp <= 0) return 0;
  const denom = 1 - rates.feeRate - targetPct / 100;
  if (denom <= 0) return 0;
  const ship = sellerShippingCost(shipping, rates.orderMgmtFeeRate).net;
  let price = Math.max(100, Math.ceil(((sp + ship) / denom) / 100) * 100);
  // Float edge: step up until the rounded-down margin really clears the target.
  while (productMargin(sp, price, shipping, rates).margin < targetPct) price += 100;
  return price;
}
