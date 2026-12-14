// src/lib/shipping/bundle-burden.server.ts
// SHIP-MARGIN-3 (2026-12-14) — this KST month's bundle shipping extra burden
// against StoreSettings.bundle_burden_budget. Read only. The budget is read
// with a raw query so a database without the column (migration not run yet)
// still answers with the default budget.
import { prisma } from '@/lib/prisma';
import {
  BurdenOrderRow, DEFAULT_BUNDLE_BURDEN_BUDGET, computeBundleBurden, kstMonthRange,
} from './bundle-burden';

export interface MonthBurden {
  month: string;
  budget: number;
  budgetFromDefault: boolean;
  threshold: number;
  checkouts: number;
  multiSupplier: number;
  freeCount: number;
  received: number;
  paid: number;
  extra: number;
  overBudget: boolean;
  unmatched: number;
}

export async function loadMonthBurden(now = new Date()): Promise<MonthBurden> {
  const { start, end, label } = kstMonthRange(now);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT * FROM store_settings WHERE id = 'default' LIMIT 1`,
  );
  const s = rows[0] ?? {};
  const rawBudget = s.bundle_burden_budget;
  const budget = rawBudget == null ? DEFAULT_BUNDLE_BURDEN_BUDGET : Number(rawBudget);
  const threshold = Number(s.free_shipping_threshold ?? 30000) || 30000;

  const orders: BurdenOrderRow[] = await prisma.order.findMany({
    where: {
      OR: [
        { paymentDate: { gte: start, lt: end } },
        { paymentDate: null, createdAt: { gte: start, lt: end } },
      ],
    },
    select: {
      id: true, status: true, productId: true, productName: true, quantity: true,
      paymentDate: true, createdAt: true, customerName: true, customerPhone: true,
      shippingAddress: true, shippingFee: true,
    },
  });
  const nos = Array.from(new Set(orders.map((o) => o.productId).filter((v): v is string => !!v)));
  const products = nos.length
    ? await prisma.product.findMany({
        where: { naverProductId: { in: nos } },
        select: { naverProductId: true, name: true, salePrice: true, supplierShippingFee: true, supplierId: true },
      })
    : [];
  const r = computeBundleBurden(orders, products, threshold);
  return {
    month: label,
    budget,
    budgetFromDefault: rawBudget == null,
    threshold,
    checkouts: r.count,
    multiSupplier: r.multiSupplier,
    freeCount: r.freeCount,
    received: r.received,
    paid: r.paid,
    extra: r.extra,
    overBudget: r.extra > budget,
    unmatched: r.unmatched.length,
  };
}
