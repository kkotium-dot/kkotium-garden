// /api/products/inventory-badges
// ============================================================================
// Sprint 6-A UI: Returns latest inventory snapshot + open alert + trustworthiness
// for every product that has supplier_product_code set (DMM mapping).
//
// Used by the garden warehouse (/products) for inline stock badges.
// Self-contained: one bulk query per table, in-memory grouping (no N+1).
// ============================================================================

import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { chainRankOf } from '@/lib/products/supplier-chain';
import { isClosedSourceCode } from '@/lib/products/seller-code-parse';
import {
  countLeadingNegatives,
  countLeadingOutOfStockDays,
  isSourceGoneFromCount,
} from '@/lib/products/source-gone';
import { parseStoredOptionStock } from '@/lib/option-stock-sync';
import type { OptionStockSummary } from '@/lib/sources/option-stock';

export const dynamic = 'force-dynamic';

export interface InventoryBadgeData {
  productId: string;
  productNo: string;
  qty: number;
  status: string;
  minq: number;
  isTrustworthy: boolean;
  polledAt: string;
  alertLevel: 'yellow' | 'orange' | 'red' | null;
  alertThreshold: number | null;
  // 공급처 단절(소싱처 소멸) 신호. qty=-1(조회 실패 센티널·#260)이 최근 연속
  // SOURCE_GONE_MIN회 이상 지속되면 일시적 폴링 실패가 아니라 공급사가 도매꾹에서
  // 상품을 내린 것으로 판정한다(#270 실측 근거: 파서 정상화 후 살아있는 상품은
  // 다음 폴에서 실재고로 복구되지만, 하차된 상품은 -1이 무한 지속). 전상품 범용(#55).
  sourceGone: boolean;
  // 연속 품절 지속일(#273). 최신 스냅샷이 품절이 아니면 null. 처분 권고에서
  // "일시 품절(품절 처리)" vs "장기 품절(판매중지)"을 가르는 입력이다.
  daysOutOfStock: number | null;
  // J (#411): 1-based rank of the tracked code in the seller-code priority
  // chain (null = no chain / 1-entry chain). >1 = a backup supplier code.
  chainRank: number | null;
  // J: supply price of the tracked code (latest poll) vs the product's stored
  // supplierPrice — the badge shows a margin note when they differ.
  trackedSupplyPrice: number | null;
  appSupplierPrice: number | null;
  // K: published listing whose seller code names only a closed supplier
  // (TRHB2B / DOMEPARTNER). Such products have no supplier code to poll, so
  // the entry is synthetic: no snapshot, sourceGone = true.
  closedSource?: boolean;
  // T (2026-12-12): per-option supplier stock from the daily option-stock-sync
  // (last 7 days, failed reads excluded). null = not read yet / no options.
  optionStock?: OptionBadgeStock | null;
}

export interface OptionBadgeStock extends OptionStockSummary {
  checkedAt: string;
}

// Option reads older than this are not shown (the daily cron rotates; a
// stale read could claim a sold-out option that is back).
const OPTION_STOCK_MAX_AGE_MS = 7 * 86_400_000;

export async function GET() {
  // 1. Products with supplier_product_code (= DMM productNo mapped)
  const products = await prisma.product.findMany({
    where: { supplier_product_code: { not: null } },
    select: { id: true, supplier_product_code: true, supplier_platform_code: true, supplier_code_chain: true, supplierPrice: true },
  });

  const productIds = products.map((p) => p.id);
  const productNos = products
    .map((p) => p.supplier_product_code)
    .filter((n): n is string => !!n);

  if (productIds.length === 0) {
    return NextResponse.json({ data: {} satisfies Record<string, InventoryBadgeData> });
  }

  // 2. Latest snapshot per product (single bulk query, in-memory dedup by productId)
  const snapshots = await prisma.inventorySnapshot.findMany({
    where: { productId: { in: productIds } },
    orderBy: { polledAt: 'desc' },
    select: {
      productId: true,
      productNo: true,
      qty: true,
      status: true,
      minq: true,
      polledAt: true,
      supplierPrice: true,
    },
  });
  const snapshotByProduct = new Map<string, (typeof snapshots)[number]>();
  for (const s of snapshots) {
    if (!snapshotByProduct.has(s.productId)) snapshotByProduct.set(s.productId, s);
  }

  // 공급처 단절 판정은 source-gone.ts가 단일 권위(#271/#62) — 임계값·계산을
  // 여기서 재구현하지 않는다. snapshots는 이미 polledAt desc 정렬.
  const consecutiveNeg1 = countLeadingNegatives(snapshots);
  // 품절 지속일도 같은 스냅샷 배열에서 in-memory 집계 — 추가 쿼리 0.
  const oosDays = countLeadingOutOfStockDays(snapshots);

  // 2-b. T — latest successful option read per product (optionStock is written
  // onto an existing snapshot, usually not the newest one). Bounded by age.
  const optionRows = await prisma.inventorySnapshot.findMany({
    where: {
      productId: { in: productIds },
      polledAt: { gte: new Date(Date.now() - OPTION_STOCK_MAX_AGE_MS - 86_400_000) },
      optionStock: { not: Prisma.DbNull },
    },
    orderBy: { polledAt: 'desc' },
    select: { productId: true, productNo: true, optionStock: true },
  });
  const optionByProduct = new Map<string, { code: string; stock: OptionBadgeStock }>();
  for (const r of optionRows) {
    if (optionByProduct.has(r.productId)) continue;
    const o = parseStoredOptionStock(r.optionStock);
    if (!o || o.error || o.productNo !== r.productNo) continue;
    if (Date.now() - Date.parse(o.checkedAt) > OPTION_STOCK_MAX_AGE_MS) continue;
    const { total, soldOut, soldOutNames, allSoldOut, checkedAt } = o;
    optionByProduct.set(r.productId, { code: o.productNo, stock: { total, soldOut, soldOutNames, allSoldOut, checkedAt } });
  }

  // 3. Open alerts (resolvedAt IS NULL) per product
  const openAlerts = await prisma.lowStockAlert.findMany({
    where: { productId: { in: productIds }, resolvedAt: null },
    orderBy: { triggeredAt: 'desc' },
    select: { productId: true, level: true, threshold: true },
  });
  const alertByProduct = new Map<string, (typeof openAlerts)[number]>();
  for (const a of openAlerts) {
    if (!alertByProduct.has(a.productId)) alertByProduct.set(a.productId, a);
  }

  // 4. Trustworthiness from supplier_stock_profiles (keyed by productNo)
  const profiles = await prisma.supplierStockProfile.findMany({
    where: { productNo: { in: productNos } },
    select: { productNo: true, isTrustworthy: true },
  });
  const trustByProductNo = new Map<string, boolean>();
  for (const p of profiles) trustByProductNo.set(p.productNo, p.isTrustworthy);

  // 5. Compose response (only include products that have a snapshot)
  const data: Record<string, InventoryBadgeData> = {};
  for (const product of products) {
    const snap = snapshotByProduct.get(product.id);
    if (!snap) continue;

    const alert = alertByProduct.get(product.id);
    const level = (alert?.level as 'yellow' | 'orange' | 'red' | undefined) ?? null;

    data[product.id] = {
      productId: product.id,
      productNo: snap.productNo,
      qty: snap.qty,
      status: snap.status ?? 'unknown',
      minq: snap.minq,
      isTrustworthy: trustByProductNo.get(snap.productNo) ?? true,
      polledAt: snap.polledAt.toISOString(),
      alertLevel: level === 'yellow' || level === 'orange' || level === 'red' ? level : null,
      alertThreshold: alert?.threshold ?? null,
      sourceGone: isSourceGoneFromCount(consecutiveNeg1.get(product.id)),
      daysOutOfStock: oosDays.get(product.id) ?? null,
      chainRank: chainRankOf(product.supplier_code_chain, product.supplier_platform_code, product.supplier_product_code),
      trackedSupplyPrice: snap.supplierPrice ?? null,
      appSupplierPrice: product.supplierPrice > 0 ? product.supplierPrice : null,
      // Only when the read is for the code tracked now (chain switch resets it).
      optionStock: (() => {
        const o = optionByProduct.get(product.id);
        return o && o.code === snap.productNo ? o.stock : null;
      })(),
    };
  }

  // 6. K — closed-supplier listings (no code to poll -> no snapshot above).
  const closedCandidates = await prisma.product.findMany({
    where: { supplier_product_code: null, naverProductId: { not: null }, sellerProductCode: { not: null } },
    select: { id: true, sellerProductCode: true, updatedAt: true },
  });
  for (const c of closedCandidates) {
    if (data[c.id] || !isClosedSourceCode(c.sellerProductCode)) continue;
    data[c.id] = {
      productId: c.id,
      productNo: c.sellerProductCode as string,
      qty: -1,
      status: 'closed_source',
      minq: 1,
      isTrustworthy: true,
      polledAt: c.updatedAt.toISOString(),
      alertLevel: null,
      alertThreshold: null,
      sourceGone: true,
      daysOutOfStock: null,
      chainRank: null,
      trackedSupplyPrice: null,
      appSupplierPrice: null,
      closedSource: true,
    };
  }

  return NextResponse.json({ data });
}
