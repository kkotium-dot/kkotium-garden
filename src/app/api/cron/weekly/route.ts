// src/app/api/cron/weekly/route.ts
// Weekly ops report — runs every Monday at 08:00 KST (23:00 UTC Sunday)
// Sends summary to #📊운영-리포트 Discord channel
// Also: Domeggook supplier price drift detection (weekly re-check)

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { calcHoneyScore } from '@/lib/honey-score';
import { productMarginInputs } from '@/lib/products/product-margin';
import { sendDiscord, buildWeeklyReportEmbed } from '@/lib/discord';
import { refreshDomeCategoryTree } from '@/lib/dome-category-cache';
import { withCronLogging } from '@/lib/cron/with-logging';
import { dumpAndUploadWeeklySnapshot } from '@/lib/backup/db-snapshot';
import { kstDateLabel } from '@/lib/date/kst';

// P1-A(2026-08-20) — 이 라우트에 maxDuration이 없어 Hobby 기본 10초가 적용되고
// 있었다(#333/#338과 같은 계열 위험). DB 스냅샷 백업을 추가하며 형제 크론들과
// 동일하게 명시적으로 60초를 확보한다.
export const maxDuration = 60;

// ── Domeggook API ──────────────────────────────────────────────────────────
const DOMEGGOOK_API = 'https://domeggook.com/ssl/api';

/** Extract Domeggook product number from URL e.g. https://domeme.domeggook.com/s/55884601 → '55884601' */
function extractProductNo(url: string): string | null {
  const m = url.match(/\/s\/(\d+)/);
  return m ? m[1] : null;
}

/** Fetch current supplier price from Domeggook OpenAPI */
async function fetchDomeggookPrice(productNo: string, apiKey: string): Promise<number | null> {
  try {
    const url = `${DOMEGGOOK_API}/?ver=4.5&mode=getItemView&aid=${apiKey}&no=${productNo}&om=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = await res.json();
    const item = data?.domeggook?.item ?? data?.item;
    if (!item) return null;
    // Price field: unitPrice or minPrice
    const price = Number(item.unitPrice ?? item.minPrice ?? 0);
    return price > 0 ? price : null;
  } catch {
    return null;
  }
}


export const dynamic = 'force-dynamic';
function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  return req.headers.get('authorization') === `Bearer ${secret}`;
}

export const GET = withCronLogging('/api/cron/weekly', async (req: NextRequest) => {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Product counts by status
    const statusCounts = await prisma.product.groupBy({
      by: ['status'],
      _count: { id: true },
    });
    const cm: Record<string, number> = {};
    for (const r of statusCounts) cm[r.status] = r._count.id;

    const totalProducts   = Object.values(cm).reduce((s, n) => s + n, 0);
    const activeProducts  = cm['ACTIVE']        ?? 0;
    const oosProducts     = cm['OUT_OF_STOCK']  ?? 0;

    // New products registered this week
    const newRegistered = await prisma.product.count({
      where: { createdAt: { gte: weekAgo } },
    });

    // Order stats this week (B-5 enhancement)
    let weekRevenue = 0;
    let weekOrderCount = 0;
    let weekCancelCount = 0;
    let weekNetProfit = 0;
    try {
      const weekOrders = await (prisma as any).order.findMany({
        where: { createdAt: { gte: weekAgo } },
        select: { totalAmount: true, status: true },
      });
      weekOrderCount  = weekOrders.filter((o: any) => !['CANCELLED','CANCEL_REQUESTED','RETURNED','RETURN_REQUESTED'].includes(o.status)).length;
      weekCancelCount = weekOrders.filter((o: any) => ['CANCELLED','RETURNED'].includes(o.status)).length;
      weekRevenue     = weekOrders
        .filter((o: any) => !['CANCELLED','CANCEL_REQUESTED','RETURNED','RETURN_REQUESTED'].includes(o.status))
        .reduce((s: number, o: any) => s + (Number(o.totalAmount) || 0), 0);
      // Estimated net profit: revenue * (1 - naver fee 5.733% - avg supply ratio 40%)
      weekNetProfit = Math.round(weekRevenue * (1 - 0.05733 - 0.4));
    } catch { /* order table may not exist yet */ }

    // Price change events this week
    const priceChanges = await prisma.productEvent.count({
      where: { type: 'PRICE_CHANGE', createdAt: { gte: weekAgo } },
    });

    // Weekly sourcing discovery/decision summary (track C-3).
    // best-effort(#82): a failure here must not block the rest of the weekly report.
    let sourcingWeekly = { discovered: 0, interested: 0, sourcingStarted: 0, skipped: 0, topKeywords: [] as string[] };
    try {
      const weekRecords = await prisma.sourcingOpportunityRecord.findMany({
        where: { date: { gte: weekAgo } },
        select: { keyword: true, operatorStatus: true, blueOceanScore: true },
      });
      // "발굴" = unique keywords (the same keyword can resurface across multiple daily scans).
      sourcingWeekly.discovered = new Set(weekRecords.map(r => r.keyword)).size;
      sourcingWeekly.interested = weekRecords.filter(r => r.operatorStatus === 'interested').length;
      sourcingWeekly.sourcingStarted = weekRecords.filter(r => r.operatorStatus === 'sourcing_started').length;
      sourcingWeekly.skipped = weekRecords.filter(r => r.operatorStatus === 'skipped').length;
      sourcingWeekly.topKeywords = [...new Map(weekRecords.map(r => [r.keyword, r])).values()]
        .sort((a, b) => b.blueOceanScore - a.blueOceanScore)
        .slice(0, 3)
        .map(r => r.keyword);
    } catch { /* sourcing table may be empty — degrade silently */ }

    // Average honey score across active products
    const activeRaw = await prisma.product.findMany({
      where: { status: 'ACTIVE', salePrice: { gt: 0 }, supplierPrice: { gt: 0 } },
      select: {
        salePrice: true, supplierPrice: true, naverCategoryCode: true,
        name: true, keywords: true, tags: true, mainImage: true,
        shippingFee: true, shipping_fee_type: true, supplierShippingFee: true, freeShippingThreshold: true, instant_discount: true,
      },
    });

    let avgHoneyScore = 0;
    let lowScoreCount = 0;
    let topProduct: { name: string; score: number } | undefined;
    const avgHoneyScoreComputed = activeRaw.length > 0;

    if (activeRaw.length > 0) {
      const scores = activeRaw.map(p => ({
        name:  p.name,
        score: calcHoneyScore({
          salePrice:     p.salePrice,
          supplierPrice: p.supplierPrice,
          ...productMarginInputs(p),
          categoryId:    p.naverCategoryCode ?? '',
          productName:   p.name,
          keywords:      Array.isArray(p.keywords) ? (p.keywords as string[]) : [],
          tags:          Array.isArray(p.tags)     ? (p.tags     as string[]) : [],
          hasMainImage:  !!p.mainImage,
        }).total,
      }));
      avgHoneyScore = Math.round(scores.reduce((s, x) => s + x.score, 0) / scores.length);
      lowScoreCount = scores.filter(x => x.score < 50).length;
      topProduct = scores.sort((a, b) => b.score - a.score)[0];
    }

    // Week label
    const weekLabel = `${kstDateLabel(weekAgo, { month: 'short', day: 'numeric' })} ~ ${kstDateLabel(now, { month: 'short', day: 'numeric' })}`;

    // ── Domeggook supplier price drift detection ───────────────────────
    // Re-fetch current price from Domeggook API for all crawl_logs items
    // Detect >= 5% drift and alert via Discord
    const priceDrifts: Array<{ name: string; productNo: string; oldPrice: number; newPrice: number; changeRate: number; linked: boolean }> = [];
    let priceDriftChecked = 0;
    try {
      // Get API key from store_settings
      const settingsRows = await prisma.$queryRaw<{ domeggook_api_key: string }[]>`
        SELECT domeggook_api_key FROM store_settings WHERE id = 'default' LIMIT 1
      `;
      const apiKey = settingsRows[0]?.domeggook_api_key?.trim();

      if (apiKey) {
        // Fetch crawl_logs with domeggook URLs (SOURCED or PENDING, not REGISTERED)
        const crawlTargets = await (prisma as any).crawlLog.findMany({
          where: {
            sourcingStatus: { in: ['SOURCED', 'PENDING'] },
            supplierPrice: { gt: 0 },
            url: { contains: 'domeggook.com' },
          },
          select: { id: true, url: true, name: true, supplierPrice: true, productId: true },
          take: 20, // limit per week to avoid API rate limits
        });

        priceDriftChecked = crawlTargets.length;

        for (const item of crawlTargets) {
          const productNo = extractProductNo(item.url);
          if (!productNo) continue;

          const currentPrice = await fetchDomeggookPrice(productNo, apiKey);
          if (!currentPrice) continue;

          const oldPrice = item.supplierPrice as number;
          const changeRate = (currentPrice - oldPrice) / oldPrice;

          // Alert threshold: >= 5% change (up or down)
          if (Math.abs(changeRate) >= 0.05) {
            priceDrifts.push({
              name:       (item.name as string) ?? productNo,
              productNo,
              oldPrice,
              newPrice:   currentPrice,
              changeRate: Math.round(changeRate * 1000) / 10, // e.g. 12.3%
              linked:     !!(item.productId),
            });

            // Update crawl_log price
            await (prisma as any).crawlLog.update({
              where: { id: item.id },
              data:  { supplierPrice: currentPrice },
            }).catch(() => null);

            // If linked to a registered product, record PRICE_CHANGE event
            if (item.productId) {
              await prisma.productEvent.create({
                data: {
                  productId: item.productId as string,
                  type:      'PRICE_CHANGE',
                  oldValue:  String(oldPrice),
                  newValue:  String(currentPrice),
                  note:      `Domeggook weekly check: ${changeRate > 0 ? '+' : ''}${(changeRate * 100).toFixed(1)}%`,
                },
              }).catch(() => null);
            }
          }
        }

        // Send Discord alert if any drifts found
        if (priceDrifts.length > 0) {
          const driftLines = priceDrifts.map(d =>
            `${d.changeRate > 0 ? '\u2191' : '\u2193'} **${d.name.slice(0, 20)}** ${d.oldPrice.toLocaleString()}\uC6D0 \u2192 ${d.newPrice.toLocaleString()}\uC6D0 (${d.changeRate > 0 ? '+' : ''}${d.changeRate}%)${d.linked ? ' [\uB4F1\uB85D\uC0C1\uD488]' : ''}`
          ).join('\n');
          await sendDiscord('STOCK_ALERT', '', [{
            title:       `\uACF5\uAE09\uAC00 \uBCC0\uB3D9 \uAC10\uC9C0 ${priceDrifts.length}\uAC74 \u2014 \uB9C8\uC9C4 \uC7AC\uAC80\uD1A0 \uD544\uC694`,
            description: driftLines,
            color:       0xe6a310,
          }]).catch(() => null);
        }
      }
    } catch { /* non-critical: price drift check failure should not block weekly report */ }

    const embed = buildWeeklyReportEmbed({
      weekLabel,
      totalProducts,
      activeProducts,
      oosProducts,
      newRegistered,
      avgHoneyScore,
      avgHoneyScoreComputed,
      lowScoreCount,
      topProduct,
      noAltOosCount: oosProducts,
      priceChanges,
      weekRevenue,
      weekOrderCount,
      weekCancelCount,
      weekNetProfit,
      sourcingWeekly,
    });

    const result = await sendDiscord('OPS_REPORT', '', [embed]);

    // P1-1(2026-08-20) — cron_invocation_log 90일 초과분 정리(무한 누적 방지).
    await prisma.cronInvocationLog.deleteMany({ where: { receivedAt: { lt: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000) } } }).catch(() => null);

    // Sprint 6-E: piggy-back dome category tree refresh on weekly cron.
    // Domeggook categories change slowly — weekly is plenty and avoids
    // adding a 4th cron route that would exceed Vercel Hobby plan limit.
    let categoryRefresh: { fetched: number; upserted: number; durationMs: number; error?: string } = {
      fetched: 0,
      upserted: 0,
      durationMs: 0,
    };
    try {
      const refresh = await refreshDomeCategoryTree();
      categoryRefresh = refresh;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      categoryRefresh.error = msg.slice(0, 200);
      console.warn('[cron/weekly] dome category refresh failed:', msg.slice(0, 200));
    }

    // P1-A(2026-08-20) — 주간 DB 스냅샷 백업(Product·Order·InventorySnapshot·
    // seller_overrides → Supabase Storage). 순수 읽기+업로드(additive)라 실패해도
    // 주간 리포트 발송을 막지 않는다. 상세: src/lib/backup/db-snapshot.ts,
    // 복구 절차: docs/runbook/DB_RESTORE.md.
    let dbSnapshot: Awaited<ReturnType<typeof dumpAndUploadWeeklySnapshot>> = { ok: false, error: 'not run' };
    try {
      dbSnapshot = await dumpAndUploadWeeklySnapshot();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      dbSnapshot = { ok: false, error: msg.slice(0, 200) };
      console.warn('[cron/weekly] db snapshot backup failed:', msg.slice(0, 200));
    }

    return NextResponse.json({
      ok:        result.ok,
      timestamp: new Date().toISOString(),
      dbSnapshot,
      weekLabel,
      stats: { totalProducts, activeProducts, oosProducts, newRegistered, avgHoneyScore, priceChanges, weekRevenue, weekOrderCount, weekCancelCount, weekNetProfit, sourcing: sourcingWeekly },
      priceDrift: { checked: priceDriftChecked, drifts: priceDrifts.length, items: priceDrifts },
      categoryRefresh,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[cron/weekly] error:', msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
});
