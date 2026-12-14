// src/lib/shipping/bundle-burden.ts
// ============================================================================
// SHIP-MARGIN-3 (2026-12-14) — bundle shipping extra burden, the single rule
// shared by scripts/sim-bundle-shipping.ts (BUNDLE-SIM) and the monthly
// budget line (dashboard + control tower badge). Pure: callers load rows.
//
// Policy replayed (SHIPPING_BUNDLE_POLICY_2026-12-13.md): every product in one
// bundle group charged the LARGEST fee, conditional free at a LIST price sum.
// Per checkout:
//   received = listSum >= threshold ? 0 : max(base fee); base fee = supplier fee
//   paid     = sum over distinct suppliers of max(supplierShippingFee)
//   extra    = paid - received
// Assumptions: Order rows are Naver product orders (parent order id not
// stored) -> one checkout = same payment time + orderer + phone + address;
// list price = Product.salePrice x quantity (option price not on Order);
// cancelled / return rows are excluded.
// ============================================================================

export const BUNDLE_EXCLUDED_STATUSES = ['CANCELLED', 'CANCEL_REQUESTED', 'RETURNED', 'RETURN_REQUESTED'];
export const DEFAULT_BUNDLE_BURDEN_BUDGET = 20000;

export interface BurdenOrderRow {
  id: string;
  status: string;
  productId: string | null;
  productName: string | null;
  quantity: number | null;
  paymentDate: Date | null;
  createdAt: Date;
  customerName: string;
  customerPhone: string;
  shippingAddress: string;
  shippingFee: number | null;
}

export interface BurdenProductRow {
  naverProductId: string | null;
  name: string;
  salePrice: number;
  supplierShippingFee: number;
  supplierId: string;
  supplierName?: string | null;
}

export interface BurdenItem {
  orderId: string;
  name: string;
  qty: number;
  listPrice: number;
  supplierId: string;
  supplierName: string;
  supplierFee: number;
  actualFee: number;
}

export interface BurdenCheckout {
  key: string;
  at: Date;
  items: BurdenItem[];
  suppliers: number;
  listSum: number;
  received: number;
  paid: number;
  extra: number;
  actual: number;
}

export interface BurdenResult {
  checkouts: BurdenCheckout[];
  count: number;
  multiSupplier: number;
  freeCount: number;
  received: number;
  paid: number;
  extra: number;
  actual: number;
  excludedRows: number;
  unmatched: string[];
}

export function computeBundleBurden(
  orders: BurdenOrderRow[],
  products: BurdenProductRow[],
  threshold: number,
  opts: { includeCancelled?: boolean } = {},
): BurdenResult {
  const byNo = new Map(products.filter((p) => p.naverProductId).map((p) => [p.naverProductId as string, p]));
  const groups = new Map<string, { at: Date; items: BurdenItem[] }>();
  let excludedRows = 0;
  const unmatched: string[] = [];
  for (const o of orders) {
    if (!opts.includeCancelled && BUNDLE_EXCLUDED_STATUSES.includes(o.status)) { excludedRows++; continue; }
    const p = o.productId ? byNo.get(o.productId) : undefined;
    if (!p) { unmatched.push(`${o.id} ${o.productName ?? ''} (${o.productId ?? 'no product no'})`); continue; }
    const at = o.paymentDate ?? o.createdAt;
    const key = [at.toISOString(), o.customerName, o.customerPhone, o.shippingAddress].join('|');
    const qty = o.quantity ?? 1;
    const g = groups.get(key) ?? { at, items: [] };
    g.items.push({
      orderId: o.id, name: p.name, qty, listPrice: p.salePrice * qty,
      supplierId: p.supplierId, supplierName: p.supplierName ?? p.supplierId,
      supplierFee: p.supplierShippingFee, actualFee: o.shippingFee ?? 0,
    });
    groups.set(key, g);
  }

  const checkouts: BurdenCheckout[] = [];
  for (const [key, g] of Array.from(groups.entries())) {
    const listSum = g.items.reduce((s, i) => s + i.listPrice, 0);
    const received = listSum >= threshold ? 0 : Math.max(...g.items.map((i) => i.supplierFee));
    const perSupplier = new Map<string, number>();
    for (const i of g.items) perSupplier.set(i.supplierId, Math.max(perSupplier.get(i.supplierId) ?? 0, i.supplierFee));
    const paid = Array.from(perSupplier.values()).reduce((s, v) => s + v, 0);
    const actual = g.items.reduce((s, i) => s + i.actualFee, 0);
    checkouts.push({ key, at: g.at, items: g.items, suppliers: perSupplier.size, listSum, received, paid, extra: paid - received, actual });
  }
  checkouts.sort((a, b) => a.at.getTime() - b.at.getTime());
  const sum = (f: (c: BurdenCheckout) => number) => checkouts.reduce((s, c) => s + f(c), 0);
  return {
    checkouts,
    count: checkouts.length,
    multiSupplier: checkouts.filter((c) => c.suppliers > 1).length,
    freeCount: checkouts.filter((c) => c.received === 0).length,
    received: sum((c) => c.received),
    paid: sum((c) => c.paid),
    extra: sum((c) => c.extra),
    actual: sum((c) => c.actual),
    excludedRows,
    unmatched,
  };
}

const KST_MS = 9 * 60 * 60 * 1000;

/** [start, end) of the KST calendar month containing `now`, as UTC instants. */
export function kstMonthRange(now: Date): { start: Date; end: Date; label: string } {
  const k = new Date(now.getTime() + KST_MS);
  const y = k.getUTCFullYear();
  const m = k.getUTCMonth();
  return {
    start: new Date(Date.UTC(y, m, 1) - KST_MS),
    end: new Date(Date.UTC(y, m + 1, 1) - KST_MS),
    label: `${y}-${String(m + 1).padStart(2, '0')}`,
  };
}
