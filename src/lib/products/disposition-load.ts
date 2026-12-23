// src/lib/products/disposition-load.ts
// ============================================================================
// 처분 판정 서버 로더 — SINGLE authority (작업원칙 #290, #278, #62).
//
// 처분 판정(disposition.ts)은 PURE지만 입력에 재고 스냅샷이 필요하다. 지금까지
// 그 입력을 화면(클라이언트)에서만 모아 써서, **서버 집계(대시보드 카운트)는
// 여전히 `status='OUT_OF_STOCK'`로 세고 있었다.** 그 결과 공급처가 끊긴 상품
// (앱 status는 ACTIVE로 남는다)이 대시보드 "품절 경보"에서 통째로 빠졌다 —
// #278("대기함은 상태가 아니라 판정으로 모은다")의 서버 쪽 재발.
//
// 이 파일이 서버에서 처분 판정을 만드는 단일 경로다. 대시보드·API·크론 등
// 서버 소비처는 전부 여기를 쓴다. 화면과 서버가 다른 수를 말하면 운영자는
// 어느 쪽도 믿지 않게 된다.
//
// 쿼리 비용: 상품 1회 + 스냅샷 1회. 스냅샷은 in-memory로 접어 쓰므로 N+1 없음.
// best-effort(#82) — DB 문제 시 빈 결과로 degrade하고 절대 throw하지 않는다.
// ============================================================================

import { prisma } from '@/lib/prisma';
import { isSourceGoneFromCount, outOfStockDaysSince } from './source-gone';
import { loadSnapshotSummaries } from './snapshot-summary';
import { decideDisposition, resourceReasonOf, type DispositionVerdict, type ResourceReason } from './disposition';
import { isClosedSourceCode } from './seller-code-parse';

export interface DispositionRow {
  productId: string;
  verdict: DispositionVerdict;
  /** M: why RESOURCE (resourceReasonOf, same call as the queue page). null otherwise. */
  resourceReason: ResourceReason | null;
}

/**
 * 전 상품의 처분 판정을 계산한다. 화면(useInventoryBadges + decideDisposition)과
 * **같은 입력·같은 규칙**을 쓰므로 수치가 어긋나지 않는다.
 */
export async function loadDispositionVerdicts(naverProductIds?: string[]): Promise<DispositionRow[]> {
  try {
    const products = await prisma.product.findMany({
      // ALERT: an order alert asks about a few listings only.
      ...(naverProductIds ? { where: { naverProductId: { in: naverProductIds } } } : {}),
      select: {
        id: true,
        naverProductId: true,
        naver_status_type: true,
        salesCount: true,
        lastSaleDate: true,
        supplier_product_code: true,
        sellerProductCode: true,
      },
    });
    if (products.length === 0) return [];

    const ids = products.map((p) => p.id);
    // Egress fix (2026-12-13): one summary row per product instead of the full
    // snapshot history. Same inputs as before (latest snapshot, leading
    // negative run, out-of-stock run start) — see snapshot-summary.ts.
    const summaries = await loadSnapshotSummaries(ids);

    return products.map((p) => {
      const snap = summaries.get(p.id);
      const verdict = decideDisposition({
          salesCount: p.salesCount,
          lastSaleDate: p.lastSaleDate,
          naverProductId: p.naverProductId,
          naverStatusType: p.naver_status_type,
          sourceGone: isSourceGoneFromCount(snap?.consecutiveNegatives),
          qty: snap?.qty,
          supplierStatus: snap?.status,
          daysOutOfStock: outOfStockDaysSince(snap?.outOfStockSince),
          // K: no tracked code left, and the seller code names a closed supplier.
          closedSource: !p.supplier_product_code && isClosedSourceCode(p.sellerProductCode),
        });
      return { productId: p.id, verdict, resourceReason: resourceReasonOf(verdict, snap?.status) };
    });
  } catch (e) {
    console.error('[disposition-load] failed:', e instanceof Error ? e.message : e);
    return []; // #82 — 집계 실패가 대시보드를 깨뜨리면 안 된다
  }
}

/**
 * ALERT: among these store listings, the ones whose supply is cut (RESOURCE,
 * the same verdict the screens show), keyed by Naver origin product number.
 */
export async function loadSupplyCutProducts(originNos: string[]): Promise<Map<string, { name: string; sku: string }>> {
  const cut = (await loadDispositionVerdicts(originNos)).filter((r) => r.verdict.action === 'RESOURCE');
  if (cut.length === 0) return new Map();
  const products = await prisma.product.findMany({
    where: { id: { in: cut.map((r) => r.productId) } },
    select: { naverProductId: true, name: true, sku: true },
  });
  return new Map(products.map((p) => [p.naverProductId as string, { name: p.name, sku: p.sku }]));
}

// ---------------------------------------------------------------------------
// Short shared cache for screens that poll (egress fix 2026-12-13).
// The header notification bell and the dashboard/sidebar stats used to rebuild
// every verdict on each poll. Verdicts change only when a stock poll or a sale
// lands (cron, hours apart), so a 5-minute reuse is invisible in practice and
// keeps Supabase egress flat no matter how many tabs are open. Cron jobs and
// reports keep calling loadDispositionVerdicts() directly (always fresh).
// The cache lives per server instance; concurrent callers share one load.
// ---------------------------------------------------------------------------
export const DISPOSITION_CACHE_TTL_MS = 5 * 60_000;

let verdictCache: { at: number; rows: DispositionRow[] } | null = null;
let verdictInflight: Promise<DispositionRow[]> | null = null;

export async function loadDispositionVerdictsCached(
  maxAgeMs: number = DISPOSITION_CACHE_TTL_MS,
): Promise<DispositionRow[]> {
  if (verdictCache && Date.now() - verdictCache.at < maxAgeMs) return verdictCache.rows;
  if (verdictInflight) return verdictInflight;
  verdictInflight = loadDispositionVerdicts()
    .then((rows) => {
      // An empty result can mean a degraded load (#82) — do not pin it.
      if (rows.length > 0) verdictCache = { at: Date.now(), rows };
      return rows;
    })
    .finally(() => {
      verdictInflight = null;
    });
  return verdictInflight;
}

/** 처분 조치가 필요한(권고가 있는) 상품 수. 대시보드 "처분 대기" 카운트. */
export async function countDispositionPending(): Promise<number> {
  const rows = await loadDispositionVerdictsCached();
  return rows.filter((r) => r.verdict.action !== 'NONE').length;
}
